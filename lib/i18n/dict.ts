import type { UiLang } from "@/lib/types";

// 操作UI(chrome)の全文言辞書。AI Facilitator.dc.html の logic クラス `L` から移植。
// 翻訳APIは使わない(chrome文言は静的辞書)。会議の音源・併記言語とは独立。

export type Dict = {
  name: string;
  brandSub: string;
  titlePlaceholder: string;
  statusLive: string;
  statusDone: string;
  audioMic: string;
  srcLabel: string;
  coLabel: string;
  srcLockedTitle: string;
  settingsTitle: string;
  uiLangLabel: string;
  settingsNote: string;
  btnStart: string;
  btnFinish: string;
  btnFinishing: string;
  btnOpenMinutes: string;
  btnNewMeeting: string;
  newTitle: string;
  newBody: string;
  newCancel: string;
  newConfirm: string;
  capTitle: string;
  agTitle: string;
  aiTitle: string;
  translating: string;
  capEmpty: string;
  consentTitle: string;
  consentBody: string;
  recording: string;
  captureStopped: string;
  captureRetry: string;
  addRow: string;
  agTitlePlaceholder: string;
  minUnit: string;
  goalPlaceholder: string;
  plannedPrefix: string;
  markerDecided: string;
  markerOpen: string;
  untitledAgenda: string;
  aiEmpty: string;
  evidenceLabel: string;
  aiFooter: string;
  minutesTitle: string;
  minutesSub: string;
  untitledMeeting: string;
  recapLabel: string;
  decisionsLabel: string;
  decidedLabel: string;
  openLabel: string;
  actionsLabel: string;
  transcriptLabel: string;
  dateLabel: string;
  durLabel: string;
  partLabel: string;
  transcriptNoteTpl: string;
  emptyTranscript: string;
  startError: string;
  finalizeError: string;
  startValidation: string;
  agStatus: Record<string, string>;
  decStatus: Record<string, string>;
  sugType: Record<string, string>;
};

export const DICT: Record<UiLang, Dict> = {
  ja: {
    name: "日本語",
    brandSub: "多言語 会議ファシリテーター",
    titlePlaceholder: "会議のタイトルを入力",
    statusLive: "ライブ",
    statusDone: "完了",
    audioMic: "会議の音声 + マイク",
    srcLabel: "音源",
    coLabel: "併記",
    srcLockedTitle: "音源の言語は会議中は変更できません（開始時に確定）",
    settingsTitle: "表示設定",
    uiLangLabel: "操作UIの言語",
    settingsNote:
      "この端末に保存されます。会議の音源・併記とは独立した設定です。",
    btnStart: "会議を開始",
    btnFinish: "会議を終了して議事録を生成",
    btnFinishing: "議事録を生成中…",
    btnOpenMinutes: "議事録を開く",
    btnNewMeeting: "新しい会議",
    newTitle: "新しい会議を開始しますか？",
    newBody:
      "現在の会議の記録（ライブ字幕・要約・議事録・アジェンダ）はすべて消去されます。履歴には残らず、この操作は取り消せません。",
    newCancel: "キャンセル",
    newConfirm: "記録を消して新規作成",
    capTitle: "ライブ字幕",
    agTitle: "アジェンダ",
    aiTitle: "進行アシスト",
    translating: "翻訳中…",
    capEmpty: "会議が始まると、選択した言語の字幕が同時に表示されます。",
    consentTitle: "録音・AI 処理の同意について",
    consentBody:
      "ライブキャプチャは Bot のような可視性がありません。開始前に必ず参加者へ録音と AI 処理を伝え、同意を得てください。音声・文字起こしはデータとして保存せずにメモリで扱い、終了時に破棄します。",
    recording: "録音・文字起こし中",
    captureStopped: "録音が停止しています。AI の分析には音声が必要です。",
    captureRetry: "録音を再開",
    addRow: "議題を追加",
    agTitlePlaceholder: "議題を入力",
    minUnit: "分",
    goalPlaceholder:
      "備考：論点・前提・共有したい事項などを自由にご記入ください（改行可）",
    plannedPrefix: "予定",
    markerDecided: "決定",
    markerOpen: "未決",
    untitledAgenda: "(無題の議題)",
    aiEmpty:
      "会議が始まると、推奨質問・未決事項・次アクションがここに表示されます。",
    evidenceLabel: "根拠",
    aiFooter: "確定を断定せず、会議が前に進む提案のみを最大3件表示します",
    minutesTitle: "最終議事録",
    minutesSub: "会議の音声から AI が自動生成した最終版です",
    untitledMeeting: "(無題の会議)",
    recapLabel: "要約",
    decisionsLabel: "決定事項",
    decidedLabel: "決定",
    openLabel: "未決",
    actionsLabel: "アクションアイテム",
    transcriptLabel: "発言録(話者付き)",
    dateLabel: "日時",
    durLabel: "所要",
    partLabel: "参加者",
    transcriptNoteTpl:
      "発言録の全文は入力言語（{lang}）のみ提供されます。要約・決定事項・アクションをご参照ください。",
    emptyTranscript:
      "まだ発言がありません。「会議を開始」で字幕が表示されます。",
    startError: "会議の開始に失敗しました",
    finalizeError: "議事録の生成に失敗しました",
    startValidation: "会議タイトルとアジェンダ(1件以上)を入力してください",
    agStatus: {
      not_started: "未着手",
      in_progress: "進行中",
      resolved: "解決",
      deferred: "保留",
    },
    decStatus: { proposed: "候補", tentative: "仮決定", confirmed: "確定" },
    sugType: {
      ask_question: "推奨質問",
      decision_support: "決定サポート",
      drift_alert: "脱線警告",
      summarize: "要約",
      time_warning: "時間",
    },
  },
  en: {
    name: "English",
    brandSub: "Multilingual meeting facilitator",
    titlePlaceholder: "Enter the meeting title",
    statusLive: "Live",
    statusDone: "Done",
    audioMic: "Meeting audio + mic",
    srcLabel: "Audio",
    coLabel: "Show",
    srcLockedTitle:
      "The audio language can't be changed during a meeting (fixed at start).",
    settingsTitle: "Display settings",
    uiLangLabel: "Interface language",
    settingsNote:
      "Saved on this device. Independent of the meeting's audio & captions.",
    btnStart: "Start meeting",
    btnFinish: "End meeting & generate minutes",
    btnFinishing: "Generating minutes…",
    btnOpenMinutes: "Open minutes",
    btnNewMeeting: "New meeting",
    newTitle: "Start a new meeting?",
    newBody:
      "All records from the current meeting (live captions, summaries, minutes, agenda) will be cleared. Nothing is kept in history and this action cannot be undone.",
    newCancel: "Cancel",
    newConfirm: "Clear & start new",
    capTitle: "Live captions",
    agTitle: "Agenda",
    aiTitle: "Facilitation assist",
    translating: "Translating…",
    capEmpty:
      'Press "Start meeting" to show live captions in the selected languages at the same time.',
    consentTitle: "Consent for recording & AI processing",
    consentBody:
      "Live capture is less visible than a meeting bot. Before you start, always tell participants the meeting is recorded and processed by AI, and get their consent. Audio and transcripts are never saved to disk or a database — they stay in memory only and are discarded when the meeting ends.",
    recording: "Recording & transcribing",
    captureStopped: "Recording has stopped. Audio is required for AI analysis.",
    captureRetry: "Resume recording",
    addRow: "Add item",
    agTitlePlaceholder: "Enter an agenda item",
    minUnit: "min",
    goalPlaceholder:
      "Notes — jot down context, assumptions or anything worth sharing (line breaks OK)",
    plannedPrefix: "Planned",
    markerDecided: "Decided",
    markerOpen: "Open",
    untitledAgenda: "(Untitled item)",
    aiEmpty:
      "Once the meeting starts, suggested questions, open items and next actions appear here.",
    evidenceLabel: "Evidence",
    aiFooter:
      "No definitive conclusions — only up to 3 suggestions to keep the meeting moving.",
    minutesTitle: "Final minutes",
    minutesSub: "The final version auto-generated by AI from the meeting audio.",
    untitledMeeting: "(Untitled meeting)",
    recapLabel: "Recap",
    decisionsLabel: "Decisions",
    decidedLabel: "Decided",
    openLabel: "Open",
    actionsLabel: "Action items",
    transcriptLabel: "Transcript (with speakers)",
    dateLabel: "Date",
    durLabel: "Duration",
    partLabel: "Participants",
    transcriptNoteTpl:
      "The full transcript is available only in the input language ({lang}). Please refer to the recap, decisions and actions.",
    emptyTranscript:
      'No speech yet. Press "Start meeting" to show live captions.',
    startError: "Failed to start the meeting",
    finalizeError: "Failed to generate the minutes",
    startValidation: "Enter a meeting title and at least one agenda item.",
    agStatus: {
      not_started: "Not started",
      in_progress: "In progress",
      resolved: "Resolved",
      deferred: "Deferred",
    },
    decStatus: {
      proposed: "Candidate",
      tentative: "Tentative",
      confirmed: "Confirmed",
    },
    sugType: {
      ask_question: "Suggested question",
      decision_support: "Decision support",
      drift_alert: "Off-topic alert",
      summarize: "Summary",
      time_warning: "Time",
    },
  },
};

// 言語タグ(原文/訳文の役割区別に使う。色分けはしない)
export const LANG_TAG: Record<string, string> = { ja: "日", en: "EN" };
