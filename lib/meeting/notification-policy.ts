import type { RecommendedAction } from "@/lib/llm/schema";
import type { Priority } from "@/lib/types";

// 通知制御ポリシー(純関数):
// 1. priority lowは保存のみ、表示しない
// 2. 同じdedupeKeyが5分以内に表示済みなら除外(保存もしない)
// 3. evidenceStartMsが空のものはpriorityを1段階下げる
// 4. 表示は最大3件(high優先)
// 5. 強すぎる表現を弱める

export type PolicyDecision = {
  action: RecommendedAction;
  display: boolean;
};

const PRIORITY_ORDER: Record<Priority, number> = { high: 0, medium: 1, low: 2 };
const MAX_DISPLAY = 3;

export function filterSuggestions(
  actions: RecommendedAction[],
  recentDisplayedKeys: ReadonlySet<string>,
): PolicyDecision[] {
  const adjusted = actions
    .filter((a) => !recentDisplayedKeys.has(a.dedupeKey))
    .map((a) => ({
      ...a,
      text: soften(a.text),
      priority:
        a.evidenceStartMs.length === 0 ? demote(a.priority) : a.priority,
    }))
    .sort((a, b) => PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority]);

  let displayed = 0;
  return adjusted.map((action) => {
    const display = action.priority !== "low" && displayed < MAX_DISPLAY;
    if (display) displayed++;
    return { action, display };
  });
}

function demote(p: Priority): Priority {
  return p === "high" ? "medium" : "low";
}

// 「OAuthで決定してください」→「OAuthで進めるとよさそうです」のような表現緩和
const SOFTEN_RULES: [RegExp, string][] = [
  [/で決定してください/g, "案が優勢です。合意確認に進めそうです"],
  [/を?決定してください/g, "の合意確認に進めそうです"],
  [/してください/g, "するとよさそうです"],
  [/すべきです/g, "するのがよさそうです"],
  [/で決定です/g, "が有力です"],
  [/決定です/g, "有力です"],
];

export function soften(text: string): string {
  let out = text;
  for (const [pattern, replacement] of SOFTEN_RULES) {
    out = out.replace(pattern, replacement);
  }
  return out;
}
