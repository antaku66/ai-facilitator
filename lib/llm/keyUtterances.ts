import { z } from "zod";
import { getLLMProvider, type LLMProvider } from "./provider";
import { withApiLog } from "@/lib/api-log";
import { env } from "@/lib/env";

// 最終議事録の発言録を「必要な発言」だけに絞る抽出器。
// 発言に通し番号を付けてLLMへ渡し、議事録に残す価値のある発言のindexだけを返させる。
// 入力が長い場合は通し番号を保ったままチャンク分割して順に処理する。
// 1チャンクでも失敗したら全体をnullで返し、呼び出し元は発言録なしで議事録を生成する
// (会議の一部だけが欠けた抜粋を、完全な抜粋のような顔で載せない)。

const outputSchema = z.object({
  indices: z.array(z.coerce.number().int().nonnegative()).default([]),
});

// Summarizerの入力上限(30k字)に準拠した安全値。プロンプト分の余裕を持たせる
const MAX_CHUNK_CHARS = 24_000;

const SYSTEM_PROMPT = `あなたは会議の議事録編集者です。
番号付きの発言リストから、議事録の「主要な発言」として残すべき発言だけを選んでください。

残す発言:
- 決定・合意・結論を述べた発言、およびその直接の根拠となった発言
- アクションアイテムの依頼・引き受け(担当・期日を含むもの)
- 重要な論点の提示、反対意見、懸念、リスクの指摘
- 期日・数値・金額・固有名詞など、後から参照される具体情報を含む発言

除外する発言:
- 挨拶・相槌・雑談・言い直し・進行だけの発言

目安は全体の2割以下。迷ったら除外してください。

出力は次のJSONオブジェクトのみを返す:
{"indices": [選んだ発言の番号(整数、昇順)]}`;

export async function selectKeyUtterances(
  utterances: { speaker: string | null; text: string }[],
  meetingId: string,
): Promise<number[] | null> {
  if (utterances.length === 0) return [];
  if (env.llmProvider() === "mock") return mockSelect(utterances);

  const lines = utterances.map(
    (u, i) => `[${i}] ${u.speaker ? `${u.speaker}: ` : ""}${u.text}`,
  );

  const chunks: { start: number; end: number; text: string }[] = [];
  let start = 0;
  let buf: string[] = [];
  let size = 0;
  for (let i = 0; i < lines.length; i++) {
    if (buf.length > 0 && size + lines[i].length > MAX_CHUNK_CHARS) {
      chunks.push({ start, end: i, text: buf.join("\n") });
      start = i;
      buf = [];
      size = 0;
    }
    buf.push(lines[i]);
    size += lines[i].length + 1;
  }
  chunks.push({ start, end: lines.length, text: buf.join("\n") });

  const provider = getLLMProvider();
  const selected = new Set<number>();
  for (const chunk of chunks) {
    const indices = await selectFromChunk(provider, chunk.text, meetingId);
    if (indices === null) return null;
    for (const i of indices) {
      // チャンク範囲外のindex(LLMの捏造)は捨てる
      if (i >= chunk.start && i < chunk.end) selected.add(i);
    }
  }
  return [...selected].sort((a, b) => a - b);
}

async function selectFromChunk(
  provider: LLMProvider,
  chunkText: string,
  meetingId: string,
): Promise<number[] | null> {
  const basePrompt = `以下の発言リストから議事録に残す発言を選び、JSONで返してください。

${chunkText}`;
  for (let attempt = 0; attempt < 2; attempt++) {
    const user =
      attempt === 0
        ? basePrompt
        : `${basePrompt}\n\n注意: 前回の出力はJSONスキーマ検証に失敗しました。{"indices": [...]} のJSONオブジェクトのみを返してください。`;
    try {
      const raw = await withApiLog(
        "llm",
        meetingId,
        () => provider.completeJSON({ system: SYSTEM_PROMPT, user }),
        (r) => ({ inputBytes: user.length, outputChars: r.length }),
        user.length,
      );
      const parsed = outputSchema.safeParse(JSON.parse(raw));
      if (parsed.success) return parsed.data.indices;
    } catch {
      // パース失敗・API失敗ともリトライへ
    }
  }
  return null;
}

// キーレス検証用モック: 長い発言ほど情報量が多いとみなし、上位2割(最大30件)を選ぶ
function mockSelect(
  utterances: { speaker: string | null; text: string }[],
): number[] {
  const limit = Math.min(30, Math.max(1, Math.ceil(utterances.length * 0.2)));
  return utterances
    .map((u, i) => ({ i, len: u.text.length }))
    .sort((a, b) => b.len - a.len)
    .slice(0, limit)
    .map((x) => x.i)
    .sort((a, b) => a - b);
}
