import { bus } from "@/lib/events/bus";
import type { MeetingStateDTO } from "@/lib/types";
import { store } from "./store";
import { toAgendaDTO, toMeetingDTO, toSegmentDTO, toSuggestionDTO } from "./dto";

// 会議の全状態を取得する(初期表示・リロード復元・resync用)。
// lastEventIdを含めることで、クライアントはこれ以降の差分だけをSSEで受ければよい。
export async function getMeetingState(
  meetingId: string,
): Promise<MeetingStateDTO | null> {
  const meeting = store.getMeeting(meetingId);
  if (!meeting) return null;

  return {
    meeting: toMeetingDTO(meeting),
    agendas: store.getAgendas(meetingId).map(toAgendaDTO),
    transcripts: store.allSegments(meetingId).map(toSegmentDTO),
    suggestions: store.displayedSuggestions(meetingId).map(toSuggestionDTO),
    lastEventId: bus.lastEventId(meetingId),
  };
}
