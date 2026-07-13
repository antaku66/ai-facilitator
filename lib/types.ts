// ドメイン共有型(サーバー/クライアント両方から参照する)

export type Priority = "high" | "medium" | "low";

// 言語の3系統(implementation_plan_v3 §2.2)
// ① 音源(source/input): 会議で話される言語。当面 ja | en
// ② 併記(display targets): 画面に同時併記する言語。当面 English のみ
// ③ 操作UI言語(uiLang): chrome文言の言語。ja | en
export type SourceLang = "ja" | "en";
export type UiLang = "ja" | "en";

// 相手言語(併記に使う「音源でない方」)。当面 ja↔en。サーバ/クライアント共通。
// ja↔en はいずれも片側が英語なので Zoom Translator の制約を満たす。
export function coLang(source: SourceLang): SourceLang {
  return source === "ja" ? "en" : "ja";
}

// 相手言語の BCP-47 コード(Scribe/Translator/Summarizer 用)。
export function langCode(lang: SourceLang): "ja-JP" | "en-US" {
  return lang === "ja" ? "ja-JP" : "en-US";
}

export type DecisionCandidate = {
  text: string;
  textCo?: string | null; // 併記用の相手言語訳(音源でない方)
  status: "proposed" | "tentative" | "confirmed";
  confidence?: number;
  evidenceStartMs?: number[];
};

export type OpenQuestion = {
  text: string;
  textCo?: string | null; // 併記用の相手言語訳(音源でない方)
  priority: Priority;
  reason?: string;
};

// ---- LLMファシリテーター入力(recentTranscriptは常に音源言語の原文。訳は渡さない) ----

export type FacilitatorInput = {
  meetingGoal: string;
  agendas: {
    // 1始まりの通し番号。LLMは currentAgenda をこの番号で指す(UUIDを書き写させない:
    // 小型モデルはUUIDを正確に複写できず、不一致だと議題が無言で更新されなくなるため)。
    index: number;
    title: string;
    goal: string;
    plannedMinutes?: number;
    requiredDecisions: string[];
  }[];
  agendaStates: {
    index: number;
    status: string;
    decisionCandidates: unknown[];
    openQuestions: unknown[];
  }[];
  rollingSummary: string;
  recentTranscript: {
    speaker?: string;
    startMs: number;
    endMs: number;
    text: string;
  }[];
  // 会議開始からの通算経過分。議題ごとの時間判定には使わない(currentAgendaElapsedMinutesを使う)
  elapsedMinutes: number;
  // 前回の分析でアクティブと判定した議題の1始まりindex(0=まだ判定なし)。
  // LLMに「ここから話が進んだか」を明示的に判断させるためのアンカー。
  currentAgendaIndex: number;
  // アクティブ議題がin_progressになってからの経過分(アクティブなし/不明はnull)。
  // time_warningはこの値とその議題のplannedMinutesの比較でのみ出す。
  currentAgendaElapsedMinutes: number | null;
};

// ---- クライアントへ渡すDTO(Dateは全てISO文字列にシリアライズ) ----

export type SegmentDTO = {
  id: string;
  chunkId: string;
  source: "live" | "final";
  speaker: string | null;
  startMs: number;
  endMs: number;
  text: string;
  textCo: string | null;
  status: "done" | "failed";
};

export type SuggestionDTO = {
  id: string;
  agendaId: string | null;
  type: string;
  priority: Priority;
  text: string;
  textCo: string | null; // 併記用の相手言語訳(音源でない方)
  reason: string | null;
  evidenceTimestamps: number[];
  displayedAt: string | null;
  createdAt: string;
};

export type AgendaStateDTO = {
  status: "not_started" | "in_progress" | "resolved" | "deferred";
  decisionCandidates: DecisionCandidate[];
  openQuestions: OpenQuestion[];
};

export type AgendaDTO = {
  id: string;
  title: string;
  goal: string;
  order: number;
  plannedMinutes: number | null;
  requiredDecisions: string[];
  state: AgendaStateDTO;
};

// ---- 議事録(モーダル表示用の構造化データ。言語別に生成し finalReport 等へJSON保存) ----

export type ReportActionItem = {
  text: string;
  owner?: string | null;
  due?: string | null;
};

export type ReportDecisionGroup = {
  agenda: string;
  items: { text: string; open: boolean }[];
};

export type ReportData = {
  title: string;
  date: string;
  duration: string;
  participants: string;
  recap: string;
  decisions: ReportDecisionGroup[];
  actions: ReportActionItem[];
  // 主要な発言の抜粋(話者付き)。全文は載せず、LLMが議事録に必要な発言だけを選ぶ。
  // 音源言語かつ抽出成功時のみ非空。他言語では空配列(注記を表示)
  transcript: { speaker: string; ts: string; text: string }[];
};

export type MeetingStatus = "created" | "live" | "finalizing" | "completed";

export type MeetingDTO = {
  id: string;
  title: string;
  goal: string;
  sourceLang: SourceLang;
  status: MeetingStatus;
  rollingSummary: string | null;
  rollingSummaryCo: string | null;
  finalReport: string | null;
  finalReportCo: string | null;
  startedAt: string | null;
  endedAt: string | null;
  createdAt: string;
};

export type MeetingStateDTO = {
  meeting: MeetingDTO;
  agendas: AgendaDTO[];
  transcripts: SegmentDTO[];
  suggestions: SuggestionDTO[];
  // 全状態取得時点の最終SSEイベントID。これ以降の差分だけをSSEで受ければ取りこぼしがない
  lastEventId: string | null;
};

// ---- SSEイベントペイロード ----

export type TranscriptAddedPayload = SegmentDTO;

export type TranscriptTranslatedPayload = {
  segmentId: string;
  language: "en-US" | "ja-JP"; // 相手言語(音源でない方)のBCP-47
  text: string;
  // 翻訳が失敗して原文のみで確定した場合 true。クライアントは「翻訳中…」表示を解除する。
  failed?: boolean;
};

export type SuggestionAddedPayload = SuggestionDTO;

export type AgendaStateUpdatedPayload = {
  agendaId: string;
  state: AgendaStateDTO;
};

export type RollingSummaryUpdatedPayload = {
  rollingSummary: string | null;
  rollingSummaryCo: string | null;
};

export type MeetingStatusChangedPayload = {
  status: MeetingStatus;
  startedAt: string | null;
  endedAt: string | null;
  finalReport?: string | null;
  finalReportCo?: string | null;
};
