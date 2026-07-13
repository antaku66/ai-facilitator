import { randomUUID } from "node:crypto";
import { concatWavBuffers } from "@/lib/audio/wav";
import { bus } from "@/lib/events/bus";

// プロセス内インメモリ会議ストア。
// 製品挙動は「現在の1件のみ・履歴なし・会議終了/新規作成で破棄」。
// 会議データ(メタ/字幕/提案/APIログ)も音声チャンクもディスクに一切書かず、
// このメモリ上でのみ保持する(同意文言「保存せず・処理中のみ一時的に扱う」を文字どおり満たす)。
// devのHMRで作り直されないよう、SSEバス/ロックと同じく globalThis に保持する。
// プロセス再起動・クラッシュで揮発するのは設計どおり(ライブ会議はリアルタイムのため実害小)。

// ---- 行型(インメモリ保持用。DTO変換[dto.ts]はこれらを入力に取る) ----

export type MeetingRow = {
  id: string;
  title: string;
  goal: string;
  sourceLang: string;
  status: string; // created | live | finalizing | completed
  rollingSummary: string | null;
  rollingSummaryCo: string | null;
  finalReport: string | null;
  finalReportCo: string | null;
  lastAnalysisAt: Date | null;
  startedAt: Date | null;
  endedAt: Date | null;
  createdAt: Date;
};

export type AgendaRow = {
  id: string;
  meetingId: string;
  title: string;
  goal: string;
  order: number;
  plannedMinutes: number | null;
  requiredDecisions: string | null; // JSON string[]
};

export type AgendaStateRow = {
  id: string;
  agendaId: string;
  status: string;
  decisionCandidates: string; // JSON
  openQuestions: string; // JSON
  // in_progressへ遷移した時刻。議題単位の経過時間(time_warningの基準)に使う。
  // 会議全体のstartedAtと違い、議題が切り替わる/戻るたびに張り直す。
  startedAt: Date | null;
  updatedAt: Date;
};

export type AgendaWithState = AgendaRow & { state: AgendaStateRow | null };

export type SegmentRow = {
  id: string;
  meetingId: string;
  chunkId: string;
  source: string; // live | final
  speaker: string | null;
  startMs: number;
  endMs: number;
  text: string;
  textCo: string | null;
  status: string; // done | failed
  createdAt: Date;
};

export type SuggestionRow = {
  id: string;
  meetingId: string;
  agendaId: string | null;
  type: string;
  priority: string;
  text: string;
  textCo: string | null;
  reason: string | null;
  dedupeKey: string;
  evidenceTimestamps: string; // JSON number[]
  displayedAt: Date | null;
  createdAt: Date;
};

export type ApiLogRow = {
  id: string;
  meetingId: string | null;
  service: string;
  latencyMs: number;
  inputBytes: number | null;
  outputChars: number | null;
  ok: boolean;
  createdAt: Date;
};

// ---- 会議ごとに全データをまとめて保持する ----

type MeetingBundle = {
  meeting: MeetingRow;
  agendas: AgendaRow[];
  agendaStates: Map<string, AgendaStateRow>; // agendaId -> state
  segments: SegmentRow[];
  suggestions: SuggestionRow[];
  // ライブwavチャンク(seq=数値chunkId昇順で連結してfinalizeに渡す)
  audioChunks: { seq: number; buffer: Buffer }[];
  // 受信済みchunkIdの予約集合(冪等性を原子的に判定する。segment生成は非同期のため
  //  segment有無で判定すると同一chunkId同時POSTを取りこぼす)。
  receivedChunkIds: Set<number>;
  // 開発用アップロード音声(UI導線なし。最新のみ保持)
  uploadAudio: { buffer: Buffer; filename: string } | null;
};

class MeetingStore {
  private bundles = new Map<string, MeetingBundle>();
  private apiLogs: ApiLogRow[] = [];

  // ---- Meeting ----

  createMeeting(input: {
    title: string;
    goal: string;
    sourceLang: string;
    agendas: {
      title: string;
      goal: string;
      plannedMinutes: number | null;
      requiredDecisions: string[];
    }[];
  }): MeetingRow {
    // 「現在の1件のみ・履歴なし」を保つため、既存の会議は作成時に破棄する。
    // reset(新しい会議)を経ずに作成された場合でも旧データ(音声/字幕/提案/ログ/バス)を残さない。
    for (const oldId of [...this.bundles.keys()]) {
      this.deleteMeeting(oldId);
    }

    const id = randomUUID();
    const now = new Date();
    const meeting: MeetingRow = {
      id,
      title: input.title,
      goal: input.goal,
      sourceLang: input.sourceLang,
      status: "created",
      rollingSummary: null,
      rollingSummaryCo: null,
      finalReport: null,
      finalReportCo: null,
      lastAnalysisAt: null,
      startedAt: null,
      endedAt: null,
      createdAt: now,
    };
    const agendaStates = new Map<string, AgendaStateRow>();
    const agendas: AgendaRow[] = input.agendas.map((a, i) => {
      const agendaId = randomUUID();
      agendaStates.set(agendaId, {
        id: randomUUID(),
        agendaId,
        status: "not_started",
        decisionCandidates: "[]",
        openQuestions: "[]",
        startedAt: null,
        updatedAt: now,
      });
      return {
        id: agendaId,
        meetingId: id,
        title: a.title,
        goal: a.goal,
        order: i,
        plannedMinutes: a.plannedMinutes,
        requiredDecisions: JSON.stringify(a.requiredDecisions),
      };
    });
    this.bundles.set(id, {
      meeting,
      agendas,
      agendaStates,
      segments: [],
      suggestions: [],
      audioChunks: [],
      receivedChunkIds: new Set<number>(),
      uploadAudio: null,
    });
    return meeting;
  }

  getMeeting(id: string): MeetingRow | null {
    return this.bundles.get(id)?.meeting ?? null;
  }

  // 「現在の会議」= createdAt が最新の1件(単一ページの初期表示・リロード復帰用)
  getCurrentMeeting(): MeetingRow | null {
    let latest: MeetingRow | null = null;
    for (const b of this.bundles.values()) {
      if (!latest || b.meeting.createdAt.getTime() > latest.createdAt.getTime()) {
        latest = b.meeting;
      }
    }
    return latest;
  }

  updateMeeting(id: string, patch: Partial<MeetingRow>): MeetingRow | null {
    const b = this.bundles.get(id);
    if (!b) return null;
    Object.assign(b.meeting, patch);
    return b.meeting;
  }

  // finalizeのCAS: created|live のときだけ finalizing に遷移(二重実行防止)。
  // 単一プロセス・同期実行なのでこれで原子的。遷移できたら true。
  beginFinalize(id: string, endedAt: Date): boolean {
    const b = this.bundles.get(id);
    if (!b) return false;
    if (b.meeting.status !== "created" && b.meeting.status !== "live") {
      return false;
    }
    b.meeting.status = "finalizing";
    b.meeting.endedAt = endedAt;
    return true;
  }

  deleteMeeting(id: string): void {
    this.bundles.delete(id);
    this.apiLogs = this.apiLogs.filter((l) => l.meetingId !== id);
    // meetingId=nullのログ(認証トークン取得等)は会議単位の削除では消えず溜まり続ける。
    // 会議が1件もなくなった時点でまとめて破棄する(単一会議設計での残留防止)。
    if (this.bundles.size === 0) this.apiLogs = [];
    bus.remove(id); // SSEバスの内部状態も解放する(リーク防止)
  }

  getAgendas(id: string): AgendaWithState[] {
    const b = this.bundles.get(id);
    if (!b) return [];
    return [...b.agendas]
      .sort((x, y) => x.order - y.order)
      .map((a) => ({ ...a, state: b.agendaStates.get(a.id) ?? null }));
  }

  upsertAgendaState(
    agendaId: string,
    data: { status: string; decisionCandidates: string; openQuestions: string },
  ): void {
    for (const b of this.bundles.values()) {
      if (!b.agendas.some((a) => a.id === agendaId)) continue;
      const existing = b.agendaStates.get(agendaId);
      if (existing) {
        // in_progressになった時点を議題の開始時刻として記録する(継続中は保持)。
        // 議題に話が戻った場合も張り直す=「戻ってからの経過時間」で時間警告を判定する。
        if (data.status === "in_progress" && existing.status !== "in_progress") {
          existing.startedAt = new Date();
        }
        existing.status = data.status;
        existing.decisionCandidates = data.decisionCandidates;
        existing.openQuestions = data.openQuestions;
        existing.updatedAt = new Date();
      } else {
        b.agendaStates.set(agendaId, {
          id: randomUUID(),
          agendaId,
          ...data,
          startedAt: data.status === "in_progress" ? new Date() : null,
          updatedAt: new Date(),
        });
      }
      return;
    }
  }

  // ---- Segments ----

  addSegment(data: {
    meetingId: string;
    chunkId: string;
    source: string;
    speaker?: string | null;
    startMs: number;
    endMs: number;
    text: string;
    textCo?: string | null;
    status?: string;
  }): SegmentRow {
    const b = this.bundles.get(data.meetingId);
    const row: SegmentRow = {
      id: randomUUID(),
      meetingId: data.meetingId,
      chunkId: data.chunkId,
      source: data.source,
      speaker: data.speaker ?? null,
      startMs: data.startMs,
      endMs: data.endMs,
      text: data.text,
      textCo: data.textCo ?? null,
      status: data.status ?? "done",
      createdAt: new Date(),
    };
    b?.segments.push(row);
    return row;
  }

  updateSegmentTextCo(segmentId: string, textCo: string): void {
    for (const b of this.bundles.values()) {
      const seg = b.segments.find((s) => s.id === segmentId);
      if (seg) {
        seg.textCo = textCo;
        return;
      }
    }
  }

  // 全字幕(source問わず) startMs昇順(全状態取得用)
  allSegments(id: string): SegmentRow[] {
    const b = this.bundles.get(id);
    if (!b) return [];
    return [...b.segments].sort((x, y) => x.startMs - y.startMs);
  }

  liveSegmentsDone(id: string): SegmentRow[] {
    const b = this.bundles.get(id);
    if (!b) return [];
    return b.segments
      .filter((s) => s.source === "live" && s.status === "done")
      .sort((x, y) => x.startMs - y.startMs);
  }

  newLiveSegmentsDone(id: string, since: Date): SegmentRow[] {
    return this.liveSegmentsDone(id).filter(
      (s) => s.createdAt.getTime() > since.getTime(),
    );
  }

  // 直近 take 件(startMs降順で取り、昇順に整えて返す)
  recentLiveSegmentsDone(id: string, take: number): SegmentRow[] {
    const all = this.liveSegmentsDone(id);
    return all.slice(Math.max(0, all.length - take));
  }

  maxLiveEndMs(id: string): number {
    const b = this.bundles.get(id);
    if (!b) return 0;
    let max = 0;
    for (const s of b.segments) {
      if (s.source === "live" && s.endMs > max) max = s.endMs;
    }
    return max;
  }

  // ---- Suggestions ----

  addSuggestion(data: {
    meetingId: string;
    agendaId: string | null;
    type: string;
    priority: string;
    text: string;
    textCo: string | null;
    reason: string | null;
    dedupeKey: string;
    evidenceTimestamps: string;
    displayedAt: Date | null;
  }): SuggestionRow {
    const b = this.bundles.get(data.meetingId);
    const row: SuggestionRow = {
      id: randomUUID(),
      ...data,
      createdAt: new Date(),
    };
    b?.suggestions.push(row);
    return row;
  }

  displayedSuggestions(id: string): SuggestionRow[] {
    const b = this.bundles.get(id);
    if (!b) return [];
    return b.suggestions
      .filter((s) => s.displayedAt !== null)
      .sort((x, y) => x.createdAt.getTime() - y.createdAt.getTime());
  }

  recentDisplayedDedupeKeys(id: string, since: Date): string[] {
    const b = this.bundles.get(id);
    if (!b) return [];
    return b.suggestions
      .filter(
        (s) =>
          s.displayedAt !== null &&
          s.displayedAt.getTime() >= since.getTime(),
      )
      .map((s) => s.dedupeKey);
  }

  // ---- Audio(メモリ保持。ディスクに書かない) ----

  // chunkIdを原子的に予約する(単一プロセス・同期実行なのでcheck+setは不可分)。
  // 既に予約済みなら false を返す = 重複POST。true のとき呼び出し元がScribe等へ進む。
  // segment生成はScribe完了後の非同期処理のため、segment有無での判定では
  // 同一chunkIdの同時POSTを両方通してしまう(二重課金)。ここで先に予約して防ぐ。
  reserveLiveChunk(id: string, chunkId: number): boolean {
    const b = this.bundles.get(id);
    if (!b) return false;
    if (b.receivedChunkIds.has(chunkId)) return false;
    b.receivedChunkIds.add(chunkId);
    return true;
  }

  addAudioChunk(id: string, seq: number, buffer: Buffer): void {
    this.bundles.get(id)?.audioChunks.push({ seq, buffer });
  }

  setUploadAudio(id: string, buffer: Buffer, filename: string): void {
    const b = this.bundles.get(id);
    if (b) b.uploadAudio = { buffer, filename };
  }

  // finalize用の音源: ライブチャンクがあれば連結、なければアップロード音声、なければnull
  getAudio(id: string): { buffer: Buffer; filename: string } | null {
    const b = this.bundles.get(id);
    if (!b) return null;
    if (b.audioChunks.length > 0) {
      const ordered = [...b.audioChunks]
        .sort((x, y) => x.seq - y.seq)
        .map((c) => c.buffer);
      try {
        return { buffer: concatWavBuffers(ordered), filename: "full.wav" };
      } catch {
        return null;
      }
    }
    return b.uploadAudio;
  }

  // 音声はfinalize後に不要になるため解放する(「会議終了時に破棄」)
  clearAudio(id: string): void {
    const b = this.bundles.get(id);
    if (!b) return;
    b.audioChunks = [];
    b.uploadAudio = null;
  }

  // ---- ApiCallLog ----

  addApiLog(data: {
    meetingId: string | null;
    service: string;
    latencyMs: number;
    inputBytes: number | null;
    outputChars: number | null;
    ok: boolean;
  }): void {
    this.apiLogs.push({ id: randomUUID(), ...data, createdAt: new Date() });
  }

  listApiLogs(meetingId: string): ApiLogRow[] {
    return this.apiLogs.filter((l) => l.meetingId === meetingId);
  }
}

const g = globalThis as unknown as { __meetingStore?: MeetingStore };
export const store = (g.__meetingStore ??= new MeetingStore());
