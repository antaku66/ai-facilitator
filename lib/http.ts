// 外部API呼び出し用の共通fetchラッパ。
// 上流(Zoom/OpenAI)がハングするとリクエストハンドラと分析/finalizeロックが
// 無期限に拘束されるため、AbortControllerでタイムアウトを必ず付ける。

export const DEFAULT_TIMEOUT_MS = 60_000;

// サービス別タイムアウト(ms)。長め=文字起こし/要約/LLM、短め=翻訳。
// - scribeFinal: finalizeの全量再文字起こし(最大100MB/2時間)。60秒では長い会議で
//   確実に間に合わないため、finalizeルートの maxDuration=300 と釣り合う値にする
// - translate: 短文の同期翻訳。長く待つより早く失敗させて原文表示にフォールバックする
export const TIMEOUT_MS = {
  scribeFast: 60_000,
  scribeFinal: 240_000,
  summarize: 60_000,
  translate: 30_000,
  llm: 60_000,
} as const;

export class HttpTimeoutError extends Error {
  constructor(ms: number) {
    super(`リクエストがタイムアウトしました(${ms}ms)`);
    this.name = "HttpTimeoutError";
  }
}

// fetch にタイムアウトを付与する。timeoutMs 経過で中断し HttpTimeoutError を投げる。
// 呼び出し元が AbortSignal を渡していれば、それとタイムアウトのどちらでも中断する。
export async function fetchWithTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs: number = DEFAULT_TIMEOUT_MS,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  // 呼び出し元の signal も尊重する(渡されていれば連動して中断)
  const callerSignal = init.signal;
  if (callerSignal) {
    if (callerSignal.aborted) controller.abort();
    else callerSignal.addEventListener("abort", () => controller.abort(), {
      once: true,
    });
  }

  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (err) {
    // タイムアウト由来の中断は分かりやすいエラーに変換する
    if (controller.signal.aborted && !(callerSignal?.aborted ?? false)) {
      throw new HttpTimeoutError(timeoutMs);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}
