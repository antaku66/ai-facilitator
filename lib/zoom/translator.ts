import { env } from "@/lib/env";
import { withApiLog } from "@/lib/api-log";
import { fetchWithTimeout, TIMEOUT_MS } from "@/lib/http";
import { getZoomToken } from "./auth";

// Zoom Translator API (同期)
// POST https://api.zoom.us/v2/aiservices/translator/translate
// - 文字数上限は公式に明記なし。分割自体は安全なので 3,500字で貪欲パッキングする
// - 翻訳ペアは必ず英語(en-US)を片側に含む。target_languagesは常に1言語のみ
// - 本アプリの当面スコープは ja↔en(片側en)。日英以外は英語ピボットが必要(発展)

const TRANSLATE_URL = "https://api.zoom.us/v2/aiservices/translator/translate";
const MAX_CHARS = 3500;

type Lang = "ja" | "en";
const LANG_CODE: Record<Lang, string> = { ja: "ja-JP", en: "en-US" };

type TranslateResponse = {
  request_id?: string;
  result?: { translations?: Record<string, string> };
  usage?: { input_units?: number; output_units?: number; unit_type?: string };
};

// 文境界(。！？!?改行)で分割し、max文字を上限に貪欲パッキングする
export function splitForTranslation(text: string, max = MAX_CHARS): string[] {
  const sentences = text.split(/(?<=[。．!！?？\n])/);
  const parts: string[] = [];
  let cur = "";
  for (const s of sentences) {
    if (s.length > max) {
      // 1文がmaxを超える異常ケースは強制分割
      if (cur) {
        parts.push(cur);
        cur = "";
      }
      for (let i = 0; i < s.length; i += max) parts.push(s.slice(i, i + max));
      continue;
    }
    if (cur.length + s.length > max) {
      parts.push(cur);
      cur = s;
    } else {
      cur += s;
    }
  }
  if (cur) parts.push(cur);
  return parts.filter((p) => p.trim().length > 0);
}

// source→target 翻訳。長文は内部で分割して吸収し、結果を改行で連結して返す。
// ペアの片側は必ず英語(en)であること(Translator制約)。失敗時はthrowする
// (リトライ・継続判断は呼び出し元のポリシーに委ねる)。
export async function translate(opts: {
  text: string;
  source: Lang;
  target: Lang;
  referenceId: string;
  meetingId: string | null;
}): Promise<string> {
  const { text, source, target, referenceId, meetingId } = opts;
  if (!text.trim()) return "";
  if (source === target) return text;
  if (source !== "en" && target !== "en") {
    throw new Error("Translatorは片側が必ず英語である必要があります(英語ピボット未対応)");
  }
  if (env.zoomMock()) return mockTranslate(text, target);

  const targetCode = LANG_CODE[target];
  const parts = splitForTranslation(text);
  const out: string[] = [];
  for (const part of parts) {
    const result = await withApiLog(
      "translator",
      meetingId,
      async () => {
        const token = await getZoomToken();
        const res = await fetchWithTimeout(
          TRANSLATE_URL,
          {
            method: "POST",
            headers: {
              Authorization: `Bearer ${token}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              text: part,
              config: {
                source_language: LANG_CODE[source],
                target_languages: [targetCode],
              },
              reference_id: referenceId.slice(0, 255),
            }),
          },
          TIMEOUT_MS.translate,
        );
        if (!res.ok) {
          throw new Error(`Translator APIエラー: ${res.status} ${await res.text()}`);
        }
        const json = (await res.json()) as TranslateResponse;
        const translated = json.result?.translations?.[targetCode];
        if (typeof translated !== "string") {
          throw new Error(`Translator APIレスポンスに${targetCode}訳が含まれていません`);
        }
        return {
          text: translated,
          inputUnits: json.usage?.input_units,
          outputUnits: json.usage?.output_units,
        };
      },
      (r) => ({
        inputBytes: r.inputUnits ?? part.length,
        outputChars: r.outputUnits ?? r.text.length,
      }),
      part.length,
    );
    out.push(result.text);
  }
  return out.join("\n");
}

// ---- モック ----

function mockTranslate(text: string, target: Lang): string {
  const tag = target === "en" ? "EN" : "JA";
  return `[${tag}] ${text.replace(/\n/g, " / ")}`;
}
