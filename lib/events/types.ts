// SSEで配信する会議イベントの型定義

export type MeetingEventType =
  | "transcript_added"
  | "transcript_translated"
  | "suggestion_added"
  | "agenda_state_updated"
  | "rolling_summary_updated"
  | "meeting_status_changed"
  | "resync";

export type MeetingEvent = {
  type: MeetingEventType;
  payload: unknown;
};

// バス内部で保持する形。idは "{bootId}-{seq}"(SSEのLast-Event-IDに使う)
export type StoredEvent = {
  id: string;
  seq: number;
  event: MeetingEvent;
};
