import type { LLMProvider } from "./provider";
import type { FacilitatorInput } from "@/lib/types";
import type { FacilitatorOutput } from "./schema";

// キーレス検証用モックLLM。
// userプロンプト末尾のJSONブロック(FacilitatorInput)を読み取り、スキーマ準拠の妥当な出力を作る。

export const mockProvider: LLMProvider = {
  async completeJSON({ system, user }) {
    const input = extractInput(user);
    const lastSeg = input?.recentTranscript.at(-1);
    const lastMs = lastSeg?.startMs ?? 0;
    // 呼び出しごとに提案が変わるよう、transcript件数をdedupeKeyに混ぜる
    const n = input?.recentTranscript.length ?? 0;
    // 議題の進行を擬似的に再現する: 経過(発話件数)に応じて後ろの議題へ進める。
    // これによりモックでもアジェンダのアクティブ切替を検証できる。
    const agendaCount = input?.agendas.length ?? 1;
    const agendaIndex = Math.min(agendaCount, Math.floor(n / 6) + 1);
    // system プロンプトの出力言語ルールから音源言語を判定する(source=en なら英語出力)
    const en = /in English/.test(system);

    const output: FacilitatorOutput = en
      ? {
          currentAgenda: { agendaIndex, confidence: 0.8 },
          decisionCandidates: [
            {
              text: "Adopt OAuth as the authentication method",
              status: n >= 8 ? "tentative" : "proposed",
              confidence: 0.7,
              evidenceStartMs: [lastMs],
            },
          ],
          openQuestions: [
            {
              text: "Are there any customers that require SAML?",
              priority: "high",
              reason: "Unconfirmed info needed to finalize the auth method",
            },
          ],
          recommendedActions: [
            {
              type: "ask_question",
              priority: "high",
              text: "Ask sales whether any customers require SAML — it will help decide the auth method.",
              reason: "OAuth is leading, but the SAML requirement is still unconfirmed.",
              dedupeKey: "ask-saml-customers",
              evidenceStartMs: [lastMs],
            },
            {
              type: "decision_support",
              priority: "medium",
              text: `OAuth is the leading option. If nothing is unconfirmed, you could move to confirming consensus. (at ${n} utterances)`,
              reason: "Several remarks indicate support for OAuth.",
              dedupeKey: `decision-oauth-${Math.floor(n / 5)}`,
              evidenceStartMs: [lastMs],
            },
          ],
          driftAlert: { isDrifting: false },
        }
      : {
          currentAgenda: { agendaIndex, confidence: 0.8 },
          decisionCandidates: [
            {
              text: "認証方式はOAuthを採用する",
              status: n >= 8 ? "tentative" : "proposed",
              confidence: 0.7,
              evidenceStartMs: [lastMs],
            },
          ],
          openQuestions: [
            {
              text: "SAML必須の顧客が存在するか",
              priority: "high",
              reason: "認証方式の確定に必要な未確認情報のため",
            },
          ],
          recommendedActions: [
            {
              type: "ask_question",
              priority: "high",
              text: "SAML必須顧客の有無を営業に確認すると、認証方式を決めやすくなります。",
              reason: "OAuth案が優勢ですが、SAML要否が未確認のままです。",
              dedupeKey: "ask-saml-customers",
              evidenceStartMs: [lastMs],
            },
            {
              type: "decision_support",
              priority: "medium",
              text: `OAuth案が優勢です。未確認事項がなければ合意確認に進めそうです。(発話${n}件時点)`,
              reason: "複数の発言でOAuth支持が示されています。",
              dedupeKey: `decision-oauth-${Math.floor(n / 5)}`,
              evidenceStartMs: [lastMs],
            },
          ],
          driftAlert: { isDrifting: false },
        };
    return JSON.stringify(output);
  },
};

function extractInput(user: string): FacilitatorInput | null {
  const m = user.match(/```json\s*([\s\S]*?)```/);
  if (!m) return null;
  try {
    return JSON.parse(m[1]) as FacilitatorInput;
  } catch {
    return null;
  }
}
