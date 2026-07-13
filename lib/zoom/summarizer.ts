import { env } from "@/lib/env";
import { withApiLog } from "@/lib/api-log";
import { fetchWithTimeout, TIMEOUT_MS } from "@/lib/http";
import { getZoomToken } from "./auth";

// Zoom Summarizer API (Fast mode / 同期)
// POST https://api.zoom.us/v2/aiservices/summarizer/summarize
// - 入力はinput.textにインラインで渡す(上限96KB。日本語UTF-8≒3byte/字を考慮し3万字で切詰め)
// - taskで recap | summary | action_items | full_summary を指定、出力言語はja-JP
// - レスポンス形式がドキュメント間で揺れているため両形式にフォールバック対応する

const SUMMARIZE_URL = "https://api.zoom.us/v2/aiservices/summarizer/summarize";
const MAX_INPUT_CHARS = 30_000;

export type SummarizerTask = "recap" | "summary" | "action_items" | "full_summary";

type SummarizeResponse = {
  request_id?: string;
  task?: string;
  result?: {
    text?: string;
    recap?: string;
    summary_text?: string;
    action_items?: string | string[];
    full_summary?: string;
  };
  usage?: { input_units?: number; output_units?: number };
};

export async function summarize(
  task: SummarizerTask,
  text: string,
  referenceId: string,
  meetingId: string | null,
  language = "ja-JP", // 出力言語(BCP-47)。議事録の言語別生成に使う(v3 §3.3)
): Promise<string> {
  if (env.zoomMock()) return mockSummarize(task, text, language);

  // 上限超過時は末尾(直近の発言)を優先して残す
  const input =
    text.length > MAX_INPUT_CHARS ? text.slice(text.length - MAX_INPUT_CHARS) : text;

  return withApiLog(
    "summarizer",
    meetingId,
    async () => {
      const token = await getZoomToken();
      const res = await fetchWithTimeout(
        SUMMARIZE_URL,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            input: { text: input },
            config: { summary_type: "conversation", task, language },
            reference_id: referenceId.slice(0, 255),
          }),
        },
        TIMEOUT_MS.summarize,
      );
      if (!res.ok) {
        throw new Error(`Summarizer APIエラー: ${res.status} ${await res.text()}`);
      }
      return parseSummarizerResponse((await res.json()) as SummarizeResponse, task);
    },
    (r) => ({ inputBytes: input.length, outputChars: r.length }),
    input.length,
  );
}

function parseSummarizerResponse(json: SummarizeResponse, task: SummarizerTask): string {
  const r = json.result ?? {};
  const byTask: Record<SummarizerTask, string | string[] | undefined> = {
    recap: r.recap,
    summary: r.summary_text,
    action_items: r.action_items,
    full_summary: r.full_summary,
  };
  const value =
    byTask[task] ?? r.text ?? r.full_summary ?? r.summary_text ?? r.recap ?? r.action_items;
  if (Array.isArray(value)) return value.map((v) => `- ${v}`).join("\n");
  return value ?? "";
}

// rolling summaryの圧縮更新(前回要約+新規発言を再要約する)。
// language は出力言語(BCP-47)。音源言語で生成する(source=en なら英語要約)。
export async function updateRollingSummary(opts: {
  meetingId: string;
  prevSummary: string | null;
  newTranscript: string;
  language?: string;
}): Promise<string> {
  const lang = opts.language ?? "ja-JP";
  const en = lang.startsWith("en");
  const prevLabel = en ? "Summary so far:" : "これまでの会議要約:";
  const newLabel = en ? "New utterances:" : "新しい発言:";
  const input = [
    opts.prevSummary ? `${prevLabel}\n${opts.prevSummary}` : "",
    `${newLabel}\n${opts.newTranscript}`,
  ]
    .filter(Boolean)
    .join("\n\n");
  return summarize("summary", input, `${opts.meetingId}:rolling`, opts.meetingId, lang);
}

// ---- モック ----

function mockSummarize(task: SummarizerTask, text: string, language = "ja-JP"): string {
  const tail = text.replace(/\s+/g, " ").slice(-160);
  const en = language.startsWith("en");
  switch (task) {
    case "recap":
      return en
        ? `[mock recap] Discussed the authentication method and release date; OAuth is the leading option. (recent: …${tail})`
        : `【模擬recap】認証方式とリリース日について議論し、OAuth案が有力。(直近: …${tail})`;
    case "action_items":
      return en
        ? "- Confirm with sales whether any customers require SAML (owner: TBD)\n- Set up the staging environment (owner: Sato)\n- Announce the July 31 release date to stakeholders"
        : "- SAML必須顧客の有無を営業に確認する(担当: 未定)\n- ステージング環境を整備する(担当: 佐藤)\n- リリース日7/31を関係者に周知する";
    case "full_summary":
      return `## Recap\n${mockSummarize("recap", text, language)}\n\n## Summary\n${mockSummarize("summary", text, language)}\n\n## Action Items\n${mockSummarize("action_items", text, language)}`;
    case "summary":
    default:
      return en
        ? `[mock summary] The team is leaning toward OAuth for the beta authentication method. Open points: whether SAML is required, QA resources, and staging setup. Target release is end of July. (recent: …${tail})`
        : `【模擬要約】チームはβ版の認証方式についてOAuthを軸に検討中。SAML対応要否の確認、QAリソース、ステージング整備が論点。リリース日は7月末目標。(直近: …${tail})`;
  }
}
