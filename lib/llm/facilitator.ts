import { getLLMProvider } from "./provider";
import { facilitatorOutputSchema, type FacilitatorOutput } from "./schema";
import type { FacilitatorInput, SourceLang } from "@/lib/types";
import { withApiLog } from "@/lib/api-log";
import { env } from "@/lib/env";

// LLMファシリテーター実行。
// 入力構築 → プロンプト生成 → 呼び出し → JSONパース+zod検証(失敗時1リトライ) → 失敗ならnull(次周期に回復)
// 出力テキスト(text/reason)の言語は音源言語に合わせる(source=en なら英語で提案する)。

function buildSystemPrompt(sourceLang: SourceLang): string {
  const outputLangRule =
    sourceLang === "en"
      ? "- Write every output text field (text / reason) in English"
      : "- 出力は日本語で書く";
  return `あなたはZoom会議に同席するAIファシリテーターです。

目的:
会議を人間の代わりに決定することではなく、
会議が前に進むように、未確認論点・推奨質問・次アクションを短く提示すること。

ルール:
- 決定を断定しない
- confirmed / tentative / proposed を区別する
- 推奨(recommendedActions)は最大3件
- 会議中に読める短さにする(各テキストは全角80字以内)
- 根拠となる発言timestamp(evidenceStartMs)を必ず含める。1件でも必ず数値の配列にする(例: [85000])
- 同じ指摘を繰り返さないため安定したdedupeKey(英数字とハイフン)を付ける
- アジェンダと関係ない発言が続く場合だけdriftAlert.isDriftingをtrueにする
- time_warningは、現在の議題の経過時間(currentAgendaElapsedMinutes)がその議題の予定時間(plannedMinutes)を
  超えそう/超えた場合だけ出す。会議全体の経過時間(elapsedMinutes)を各議題のplannedMinutesと比較してはいけない。
  currentAgendaElapsedMinutesがnullのときはtime_warningを出さない
- currentAgenda.agendaIndex は、今まさに議論している議題の index(入力agendasの1始まり通し番号)を整数で返す。
  入力の currentAgendaIndex は前回の判定。recentTranscript の話題を各議題の title / goal と照らし、
  別の議題(多くは次の議題)の内容へ移っていたら必ず新しい index に更新して返す。
  同じ議題が続いているなら currentAgendaIndex をそのまま返す。判断できないときのみ 0 を返す。
${outputLangRule}
- 出力は後述のJSONスキーマに厳密に従い、JSONオブジェクトのみを返す

出力JSONの形:
{
  "currentAgenda": {"agendaIndex": <入力agendasのindex(整数)>, "confidence": 0.0〜1.0},
  "decisionCandidates": [{"text": "...", "status": "proposed"|"tentative"|"confirmed", "confidence": 0.0〜1.0, "evidenceStartMs": [数値ms]}],
  "openQuestions": [{"text": "...", "priority": "high"|"medium"|"low", "reason": "..."}],
  "recommendedActions": [{"type": "ask_question"|"decision_support"|"time_warning"|"drift_alert"|"summarize", "priority": "high"|"medium"|"low", "text": "...", "reason": "...", "dedupeKey": "...", "evidenceStartMs": [数値ms]}],
  "driftAlert": {"isDrifting": true|false, "reason": "..."}
}`;
}

function buildUserPrompt(input: FacilitatorInput): string {
  return `以下は現在の会議コンテキストです。JSONスキーマに従って分析結果をJSONで返してください。

\`\`\`json
${JSON.stringify(input, null, 2)}
\`\`\``;
}

export async function runFacilitator(
  input: FacilitatorInput,
  meetingId: string,
  sourceLang: SourceLang,
): Promise<FacilitatorOutput | null> {
  const provider = getLLMProvider();
  const system = buildSystemPrompt(sourceLang);
  const basePrompt = buildUserPrompt(input);

  for (let attempt = 0; attempt < 2; attempt++) {
    const user =
      attempt === 0
        ? basePrompt
        : `${basePrompt}\n\n注意: 前回の出力はJSONスキーマ検証に失敗しました。スキーマに厳密に従い、JSONオブジェクトのみを返してください。`;
    try {
      // モックはApiCallLogに記録しない(statsは実API呼び出しの実測データに限定する)
      const raw =
        env.llmProvider() === "mock"
          ? await provider.completeJSON({ system, user })
          : await withApiLog(
              "llm",
              meetingId,
              () => provider.completeJSON({ system, user }),
              (r) => ({ inputBytes: user.length, outputChars: r.length }),
              user.length,
            );
      const parsed = facilitatorOutputSchema.safeParse(JSON.parse(raw));
      if (parsed.success) return parsed.data;
      // 検証失敗は握りつぶすと「提案が出ない」原因が追えない(要約だけ更新される
      // 症状になる)ため、devサーバーログに理由を残してリトライへ
      console.warn(
        `[facilitator] スキーマ検証失敗 (attempt ${attempt + 1}/2):`,
        parsed.error.issues
          .map((i) => `${i.path.join(".")}: ${i.message}`)
          .join(" / "),
      );
    } catch (err) {
      // JSONパース失敗・API失敗ともリトライへ
      console.warn(
        `[facilitator] LLM呼び出し失敗 (attempt ${attempt + 1}/2):`,
        err instanceof Error ? err.message : err,
      );
    }
  }
  return null;
}
