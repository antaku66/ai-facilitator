// プロセス内の排他制御(単一プロセス前提なのでこれで十分)。
// devのHMRで消えないよう globalThis に保持する。

const g = globalThis as unknown as { __meetingLocks?: Map<string, Promise<unknown>> };
const locks = (g.__meetingLocks ??= new Map<string, Promise<unknown>>());

// keyに対してfnを排他実行する。すでに実行中ならfnを実行せずnullを返す(キューしない)。
export async function runExclusive<T>(
  key: string,
  fn: () => Promise<T>,
): Promise<T | null> {
  if (locks.has(key)) return null;
  const p = fn().finally(() => locks.delete(key));
  locks.set(key, p);
  return p as Promise<T>;
}

// keyの処理が実行中なら、その完了(成否問わず)を待つ。未実行なら即座に返る。
// finalizeが進行中の分析(analysis:{id})の書き込み完了を待ってから状態を読むために使う。
export async function waitForLock(key: string): Promise<void> {
  const p = locks.get(key);
  if (p) await p.catch(() => {});
}
