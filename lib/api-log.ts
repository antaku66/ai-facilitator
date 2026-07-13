import { store } from "@/lib/meeting/store";

export type ApiService =
  | "scribe_fast"
  | "scribe_final"
  | "summarizer"
  | "translator"
  | "llm";

// すべての外部API呼び出しをこのラッパで包み、レイテンシ・使用量・成否をApiCallLogに記録する。
// 記事の検証データ(レイテンシ実測・クレジット消費)の源泉になる。
export async function withApiLog<T>(
  service: ApiService,
  meetingId: string | null,
  fn: () => Promise<T>,
  sizes?: (result: T) => { inputBytes?: number; outputChars?: number },
  inputBytesHint?: number,
): Promise<T> {
  const started = Date.now();
  try {
    const result = await fn();
    const s = sizes?.(result) ?? {};
    safeLog({
      service,
      meetingId,
      latencyMs: Date.now() - started,
      inputBytes: s.inputBytes ?? inputBytesHint,
      outputChars: s.outputChars,
      ok: true,
    });
    return result;
  } catch (err) {
    safeLog({
      service,
      meetingId,
      latencyMs: Date.now() - started,
      inputBytes: inputBytesHint,
      ok: false,
    });
    throw err;
  }
}

function safeLog(data: {
  service: string;
  meetingId: string | null;
  latencyMs: number;
  inputBytes?: number;
  outputChars?: number;
  ok: boolean;
}): void {
  try {
    store.addApiLog({
      service: data.service,
      meetingId: data.meetingId,
      latencyMs: data.latencyMs,
      inputBytes: data.inputBytes ?? null,
      outputChars: data.outputChars ?? null,
      ok: data.ok,
    });
  } catch {
    // ログ記録失敗で本処理を止めない
  }
}
