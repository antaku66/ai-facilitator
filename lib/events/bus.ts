import { randomBytes } from "node:crypto";
import type { MeetingEvent, StoredEvent } from "./types";

// プロセス内イベントバス。
// - meetingIdごとにリングバッファを持ち、SSEのLast-Event-ID再接続時に差分replayする
// - バッファ範囲外(プロセス再起動含む)は resync=true を返し、クライアントは全状態を再取得する
// - devのHMRで作り直されないよう globalThis に保持する

const BUFFER_SIZE = 1000;

type Subscriber = (ev: StoredEvent) => void;

class MeetingEventBus {
  // プロセス起動ごとに変わるID。再起動を跨いだLast-Event-IDを無効と判定するために使う
  readonly bootId = randomBytes(4).toString("hex");

  private seqs = new Map<string, number>();
  private buffers = new Map<string, StoredEvent[]>();
  private subscribers = new Map<string, Set<Subscriber>>();

  publish(meetingId: string, event: MeetingEvent): StoredEvent {
    const seq = (this.seqs.get(meetingId) ?? 0) + 1;
    this.seqs.set(meetingId, seq);
    const stored: StoredEvent = { id: `${this.bootId}-${seq}`, seq, event };

    let buf = this.buffers.get(meetingId);
    if (!buf) {
      buf = [];
      this.buffers.set(meetingId, buf);
    }
    buf.push(stored);
    if (buf.length > BUFFER_SIZE) buf.splice(0, buf.length - BUFFER_SIZE);

    for (const fn of this.subscribers.get(meetingId) ?? []) {
      try {
        fn(stored);
      } catch {
        // 個別購読者のエラーで配信全体を止めない
      }
    }
    return stored;
  }

  // lastEventIdより後のイベントを返す。復元不能ならresync=true(クライアントは全状態再取得)
  since(
    meetingId: string,
    lastEventId: string | null,
  ): { events: StoredEvent[]; resync: boolean } {
    if (!lastEventId) return { events: [], resync: false };

    const dash = lastEventId.lastIndexOf("-");
    const bootId = lastEventId.slice(0, dash);
    const seq = Number(lastEventId.slice(dash + 1));
    if (bootId !== this.bootId || !Number.isFinite(seq)) {
      return { events: [], resync: true };
    }

    const current = this.seqs.get(meetingId) ?? 0;
    if (seq >= current) return { events: [], resync: false };

    const buf = this.buffers.get(meetingId) ?? [];
    if (buf.length === 0 || buf[0].seq > seq + 1) {
      // 欠落あり: 手元のバッファは全部送りつつ全状態再取得も促す
      return { events: buf.slice(), resync: true };
    }
    return { events: buf.filter((e) => e.seq > seq), resync: false };
  }

  // 現時点の最終イベントID(GET全状態レスポンスに含め、fetch〜SSE接続間の取りこぼしを防ぐ)
  lastEventId(meetingId: string): string | null {
    const seq = this.seqs.get(meetingId) ?? 0;
    return seq === 0 ? null : `${this.bootId}-${seq}`;
  }

  subscribe(meetingId: string, fn: Subscriber): () => void {
    let set = this.subscribers.get(meetingId);
    if (!set) {
      set = new Set();
      this.subscribers.set(meetingId, set);
    }
    set.add(fn);
    return () => {
      set.delete(fn);
    };
  }

  // 会議削除時に内部状態(seq/バッファ/購読者)を解放する。これを呼ばないと
  // 会議の作成・破棄を繰り返すたびにメモリがリークする。
  // 購読中のSSEはこれ以降イベントを受け取らない(会議自体が消えるため差分は無い)。
  remove(meetingId: string): void {
    this.seqs.delete(meetingId);
    this.buffers.delete(meetingId);
    this.subscribers.delete(meetingId);
  }
}

const g = globalThis as unknown as { __meetingBus?: MeetingEventBus };
export const bus = (g.__meetingBus ??= new MeetingEventBus());
