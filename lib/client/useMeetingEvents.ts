"use client";

import { useEffect, useRef } from "react";
import type { MeetingStateDTO } from "@/lib/types";

export type MeetingEventMessage = {
  type: string;
  payload: unknown;
};

// SSE購読フック。
// - 初期状態はサーバーから受け取り済みで、initialLastEventId以降の差分のみを受ける
// - 切断時は最新lastEventIdをクエリに付けて張り直す(サーバー側でリングバッファreplay)
// - replay不能時はresyncイベントが届き、全状態を再取得してonResyncに渡す
export function useMeetingEvents(opts: {
  meetingId: string;
  // 現在の全状態が持つ最新イベントID。会議切替時の購読開始位置に使う。
  lastEventId: string | null;
  onEvent: (ev: MeetingEventMessage) => void;
  onResync: (state: MeetingStateDTO) => void;
}) {
  const lastEventIdRef = useRef(opts.lastEventId);
  const handlersRef = useRef({ onEvent: opts.onEvent, onResync: opts.onResync });
  handlersRef.current = { onEvent: opts.onEvent, onResync: opts.onResync };

  useEffect(() => {
    // meetingIdが無い(setupで会議未作成)ときは購読しない
    if (!opts.meetingId) return;

    // 会議が変わったら、その会議の全状態が持つ lastEventId で購読開始位置を再シードする。
    // これがないと(1)クライアント作成直後は null 購読で GET〜SSE間を取りこぼし、
    // (2)新しい会議に切り替えても前会議のIDが残って差分開始位置がズレる。
    lastEventIdRef.current = opts.lastEventId;

    let es: EventSource | null = null;
    let disposed = false;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;

    const resync = async () => {
      const res = await fetch(`/api/meetings/${opts.meetingId}`, {
        cache: "no-store",
      });
      if (!res.ok) return;
      const state = (await res.json()) as MeetingStateDTO;
      lastEventIdRef.current = state.lastEventId;
      handlersRef.current.onResync(state);
    };

    const connect = () => {
      if (disposed) return;
      const qs = lastEventIdRef.current
        ? `?lastEventId=${encodeURIComponent(lastEventIdRef.current)}`
        : "";
      es = new EventSource(`/api/meetings/${opts.meetingId}/events${qs}`);

      es.onmessage = (e) => {
        if (e.lastEventId) lastEventIdRef.current = e.lastEventId;
        let msg: MeetingEventMessage;
        try {
          msg = JSON.parse(e.data) as MeetingEventMessage;
        } catch {
          return;
        }
        if (msg.type === "resync") {
          void resync();
          return;
        }
        handlersRef.current.onEvent(msg);
      };

      // EventSourceの自動再接続はURL(クエリ)を更新できないため、
      // 一度closeして最新lastEventIdで張り直す
      es.onerror = () => {
        es?.close();
        if (!disposed) {
          retryTimer = setTimeout(connect, 2000);
        }
      };
    };

    connect();
    return () => {
      disposed = true;
      if (retryTimer) clearTimeout(retryTimer);
      es?.close();
    };
  }, [opts.meetingId]);
}
