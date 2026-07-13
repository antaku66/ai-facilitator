import { z } from "zod";

// LLMファシリテーターの出力スキーマ。LLMの揺れに備えて配列はdefault([])で欠落を許容する。

const priority = z.enum(["high", "medium", "low"]);

export const facilitatorOutputSchema = z.object({
  currentAgenda: z.object({
    // 入力 agendas の 1始まり index。範囲外/欠落は 0(=不明)に寄せ、analysis側で
    // 「現在のアクティブ議題を維持」にフォールバックする(誤って議題1へ戻さない)。
    agendaIndex: z.coerce.number().int().catch(0),
    confidence: z.number().min(0).max(1).catch(0.5),
  }),
  decisionCandidates: z
    .array(
      z.object({
        text: z.string(),
        status: z.enum(["proposed", "tentative", "confirmed"]),
        confidence: z.number().min(0).max(1).catch(0.5),
        evidenceStartMs: z.array(z.number()).default([]),
      }),
    )
    .default([]),
  openQuestions: z
    .array(
      z.object({
        text: z.string(),
        priority,
        reason: z.string().default(""),
      }),
    )
    .default([]),
  recommendedActions: z
    .array(
      z.object({
        type: z.enum([
          "ask_question",
          "decision_support",
          "time_warning",
          "drift_alert",
          "summarize",
        ]),
        priority,
        text: z.string(),
        reason: z.string().default(""),
        dedupeKey: z.string(),
        evidenceStartMs: z.array(z.number()).default([]),
      }),
    )
    .default([]),
  driftAlert: z
    .object({
      isDrifting: z.boolean(),
      reason: z.string().optional(),
    })
    .default({ isDrifting: false }),
});

export type FacilitatorOutput = z.infer<typeof facilitatorOutputSchema>;
export type RecommendedAction = FacilitatorOutput["recommendedActions"][number];
