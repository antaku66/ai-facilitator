import type {
  AgendaStateRow,
  AgendaWithState,
  MeetingRow,
  SegmentRow,
  SuggestionRow,
} from "./store";
import type {
  AgendaDTO,
  AgendaStateDTO,
  MeetingDTO,
  MeetingStatus,
  Priority,
  SegmentDTO,
  SuggestionDTO,
} from "@/lib/types";

// ストア行 → クライアントDTO変換(DateはISO文字列、JSON文字列カラムはparse)

export function toSegmentDTO(row: SegmentRow): SegmentDTO {
  return {
    id: row.id,
    chunkId: row.chunkId,
    source: row.source as SegmentDTO["source"],
    speaker: row.speaker,
    startMs: row.startMs,
    endMs: row.endMs,
    text: row.text,
    textCo: row.textCo,
    status: row.status as SegmentDTO["status"],
  };
}

export function toSuggestionDTO(row: SuggestionRow): SuggestionDTO {
  return {
    id: row.id,
    agendaId: row.agendaId,
    type: row.type,
    priority: row.priority as Priority,
    text: row.text,
    textCo: row.textCo,
    reason: row.reason,
    evidenceTimestamps: parseJsonArray<number>(row.evidenceTimestamps),
    displayedAt: row.displayedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

export function toAgendaDTO(row: AgendaWithState): AgendaDTO {
  return {
    id: row.id,
    title: row.title,
    goal: row.goal,
    order: row.order,
    plannedMinutes: row.plannedMinutes,
    requiredDecisions: parseJsonArray<string>(row.requiredDecisions ?? "[]"),
    state: toAgendaStateDTO(row.state),
  };
}

export function toAgendaStateDTO(state: AgendaStateRow | null): AgendaStateDTO {
  if (!state) {
    return { status: "not_started", decisionCandidates: [], openQuestions: [] };
  }
  return {
    status: state.status as AgendaStateDTO["status"],
    decisionCandidates: parseJsonArray(state.decisionCandidates),
    openQuestions: parseJsonArray(state.openQuestions),
  };
}

export function toMeetingDTO(row: MeetingRow): MeetingDTO {
  return {
    id: row.id,
    title: row.title,
    goal: row.goal,
    sourceLang: (row.sourceLang === "en" ? "en" : "ja") as MeetingDTO["sourceLang"],
    status: row.status as MeetingStatus,
    rollingSummary: row.rollingSummary,
    rollingSummaryCo: row.rollingSummaryCo,
    finalReport: row.finalReport,
    finalReportCo: row.finalReportCo,
    startedAt: row.startedAt?.toISOString() ?? null,
    endedAt: row.endedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

function parseJsonArray<T>(json: string): T[] {
  try {
    const v = JSON.parse(json);
    return Array.isArray(v) ? (v as T[]) : [];
  } catch {
    return [];
  }
}
