import type { NextRequest } from "next/server";
import { store } from "@/lib/meeting/store";
import { bus } from "@/lib/events/bus";
import type { StoredEvent } from "@/lib/events/types";

// GET /api/meetings/:id/events (SSE)
// - 初期表示はGET全状態で取得し、SSEは差分のみ流す
// - 再接続はLast-Event-IDヘッダ、初回接続は?lastEventId=クエリで差分開始位置を受ける
// - replay不能(バッファ範囲外・プロセス再起動)ならresyncイベントで全状態再取得を促す

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  if (!store.getMeeting(id)) {
    return new Response("meeting not found", { status: 404 });
  }

  const lastEventId =
    req.headers.get("last-event-id") ??
    req.nextUrl.searchParams.get("lastEventId");
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    start(controller) {
      let closed = false;

      const cleanupFns: (() => void)[] = [];
      const cleanup = () => {
        if (closed) return;
        closed = true;
        for (const fn of cleanupFns) fn();
        try {
          controller.close();
        } catch {
          // すでにclose済み
        }
      };

      const send = (stored: StoredEvent) => {
        if (closed) return;
        try {
          controller.enqueue(
            encoder.encode(
              `id: ${stored.id}\ndata: ${JSON.stringify(stored.event)}\n\n`,
            ),
          );
        } catch {
          cleanup();
        }
      };

      const { events, resync } = bus.since(id, lastEventId);
      if (resync) {
        send({
          id: bus.lastEventId(id) ?? `${bus.bootId}-0`,
          seq: 0,
          event: { type: "resync", payload: {} },
        });
      }
      for (const ev of events) send(ev);

      const unsubscribe = bus.subscribe(id, send);
      cleanupFns.push(unsubscribe);

      const heartbeat = setInterval(() => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(": hb\n\n"));
        } catch {
          cleanup();
        }
      }, 15_000);
      cleanupFns.push(() => clearInterval(heartbeat));

      req.signal.addEventListener("abort", cleanup);
      // リスナー登録前に切断済みだとabortはもう発火しない。購読とハートビートを
      // リークさせないよう、登録後に一度だけ確認して閉じる。
      if (req.signal.aborted) cleanup();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
