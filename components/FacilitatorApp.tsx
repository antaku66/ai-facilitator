"use client";

import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import type {
  AgendaStateUpdatedPayload,
  MeetingStateDTO,
  MeetingStatusChangedPayload,
  ReportData,
  RollingSummaryUpdatedPayload,
  SegmentDTO,
  SourceLang,
  SuggestionDTO,
  TranscriptTranslatedPayload,
} from "@/lib/types";
import {
  useMeetingEvents,
  type MeetingEventMessage,
} from "@/lib/client/useMeetingEvents";
import { acquireCapture, type CaptureHandle } from "@/lib/client/capture";
import { buildLangView } from "@/lib/client/lang";
import { useUiLang } from "@/lib/i18n/useUiLang";
import AppHeader from "./AppHeader";
import CaptionsPane from "./CaptionsPane";
import AgendaPane, { type AgendaDraft } from "./AgendaPane";
import SuggestionPane from "./SuggestionPane";
import MinutesModal from "./MinutesModal";
import NewMeetingDialog from "./NewMeetingDialog";

type State = MeetingStateDTO | null;
type Action =
  | { type: "set"; state: MeetingStateDTO }
  | { type: "clear" }
  | { type: "event"; msg: MeetingEventMessage };

function reducer(state: State, action: Action): State {
  if (action.type === "set") return action.state;
  if (action.type === "clear") return null;
  if (!state) return state;
  const { msg } = action;
  switch (msg.type) {
    case "transcript_added": {
      const seg = msg.payload as SegmentDTO;
      if (state.transcripts.some((t) => t.id === seg.id)) return state;
      const transcripts = [...state.transcripts, seg].sort(
        (a, b) => a.startMs - b.startMs,
      );
      return { ...state, transcripts };
    }
    case "transcript_translated": {
      const p = msg.payload as TranscriptTranslatedPayload;
      // 失敗settleは原文のみ確定(訳は付けない)。pending解除はonEvent側で行う。
      if (p.failed) return state;
      return {
        ...state,
        transcripts: state.transcripts.map((t) =>
          t.id === p.segmentId ? { ...t, textCo: p.text } : t,
        ),
      };
    }
    case "suggestion_added": {
      const s = msg.payload as SuggestionDTO;
      if (state.suggestions.some((x) => x.id === s.id)) return state;
      return { ...state, suggestions: [...state.suggestions, s] };
    }
    case "agenda_state_updated": {
      const p = msg.payload as AgendaStateUpdatedPayload;
      return {
        ...state,
        agendas: state.agendas.map((a) =>
          a.id === p.agendaId ? { ...a, state: p.state } : a,
        ),
      };
    }
    case "rolling_summary_updated": {
      const p = msg.payload as RollingSummaryUpdatedPayload;
      return {
        ...state,
        meeting: {
          ...state.meeting,
          rollingSummary: p.rollingSummary,
          rollingSummaryCo: p.rollingSummaryCo,
        },
      };
    }
    case "meeting_status_changed": {
      const p = msg.payload as MeetingStatusChangedPayload;
      return {
        ...state,
        meeting: {
          ...state.meeting,
          status: p.status,
          startedAt: p.startedAt,
          endedAt: p.endedAt,
          finalReport:
            p.finalReport !== undefined ? p.finalReport : state.meeting.finalReport,
          finalReportCo:
            p.finalReportCo !== undefined
              ? p.finalReportCo
              : state.meeting.finalReportCo,
        },
      };
    }
    default:
      return state;
  }
}

const emptyDraft = (): AgendaDraft => ({ title: "", goal: "", planned: "10" });

// 予定分の正規化。空/0/非数値は「未指定(null)」、範囲外は 1〜600 に丸める。
// サーバーの zod は positive().max(600) なので、0 をそのまま送ると400になる。
function normalizePlanned(v: string): number | null {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.min(600, Math.round(n));
}

function parseReport(json: string | null): ReportData | null {
  if (!json) return null;
  try {
    return JSON.parse(json) as ReportData;
  } catch {
    return null;
  }
}

export default function FacilitatorApp({
  initialState,
  chunkSeconds,
}: {
  initialState: MeetingStateDTO | null;
  chunkSeconds: number;
}) {
  const [state, dispatch] = useReducer(reducer, initialState);
  const [uiLang, setUiLang] = useUiLang();

  // setup の下書き(会議作成前のクライアント状態)
  const [titleDraft, setTitleDraft] = useState("");
  const [sourceDraft, setSourceDraft] = useState<SourceLang>("ja");
  const [agendaDraft, setAgendaDraft] = useState<AgendaDraft[]>([emptyDraft()]);

  // 併記対象(当面 English の ON/OFF)。会議とは独立のクライアント設定。
  const [display, setDisplay] = useState<Record<string, boolean>>({
    ja: true,
    en: true,
  });

  // UI一時状態
  const [srcMenuOpen, setSrcMenuOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [srcTipOpen, setSrcTipOpen] = useState(false);
  const [showMinutes, setShowMinutes] = useState(false);
  const [showNewConfirm, setShowNewConfirm] = useState(false);
  const [creating, setCreating] = useState(false);
  const [finalizing, setFinalizing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [translatingIds, setTranslatingIds] = useState<Set<string>>(new Set());
  // ライブキャプチャが実行中か。停止/失敗時に「録音を再開」導線を出すために持つ。
  const [capturing, setCapturing] = useState(false);

  const captureRef = useRef<CaptureHandle | null>(null);

  const phase: "setup" | "live" | "completed" = !state
    ? "setup"
    : state.meeting.status === "completed"
      ? "completed"
      : "live";
  const source: SourceLang = state ? state.meeting.sourceLang : sourceDraft;
  const title = state ? state.meeting.title : titleDraft;
  const meetingId = state?.meeting.id ?? "";
  const lv = buildLangView(uiLang, source, display);

  // ドキュメントタイトル(ブランドはタブに集約)
  useEffect(() => {
    const t = (title || "").trim();
    document.title = phase !== "setup" && t ? `${t} · AI Facilitator` : "AI Facilitator";
  }, [title, phase]);

  const refetch = useCallback(async () => {
    if (!meetingId) return;
    const res = await fetch(`/api/meetings/${meetingId}`, { cache: "no-store" });
    if (res.ok) dispatch({ type: "set", state: (await res.json()) as MeetingStateDTO });
  }, [meetingId]);

  // 会議ID既知の状態でキャプチャを取得〜開始する(再開導線・単一ユーザー操作から呼ぶ)。
  // 失敗しても会議自体はliveのまま(capturing=falseで再開導線を出す)。
  const launchCapture = useCallback(
    async (id: string) => {
      try {
        const acq = await acquireCapture({
          chunkSeconds,
          onError: (m) => setError(m),
          onStopped: () => {
            captureRef.current = null;
            setCapturing(false);
          },
        });
        captureRef.current = await acq.start(id);
        setCapturing(true);
        setError(null);
      } catch (e) {
        setCapturing(false);
        setError(e instanceof Error ? e.message : lv.dict.startError);
      }
    },
    [chunkSeconds, lv.dict],
  );

  // 録音が止まった/失敗したときに、会議を破棄せずキャプチャだけ張り直す。
  const retryCapture = useCallback(async () => {
    if (!meetingId) return;
    await captureRef.current?.stop().catch(() => {});
    await launchCapture(meetingId);
  }, [meetingId, launchCapture]);

  useMeetingEvents({
    meetingId,
    lastEventId: state?.lastEventId ?? null,
    onEvent: (msg) => {
      dispatch({ type: "event", msg });
      if (msg.type === "transcript_added") {
        const seg = msg.payload as SegmentDTO;
        if (!seg.textCo && seg.status === "done") {
          setTranslatingIds((prev) => new Set(prev).add(seg.id));
        }
      } else if (msg.type === "transcript_translated") {
        const p = msg.payload as TranscriptTranslatedPayload;
        setTranslatingIds((prev) => {
          const next = new Set(prev);
          next.delete(p.segmentId);
          return next;
        });
      } else if (
        msg.type === "meeting_status_changed" &&
        (msg.payload as MeetingStatusChangedPayload).status === "completed"
      ) {
        void refetch();
      }
    },
    onResync: (s) => {
      dispatch({ type: "set", state: s });
      // 切断中にtranscript_translatedを取りこぼしていると「翻訳中…」表示が残留するため、
      // 全置換に合わせてクリアする(翻訳が実際に進行中なら後続イベントでtextCoが埋まる)。
      setTranslatingIds(new Set());
    },
  });

  // ライブ経過時間
  const [now, setNow] = useState<number>(() => 0);
  useEffect(() => {
    if (phase !== "live") return;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [phase]);
  const elapsedSec =
    phase === "live" && state?.meeting.startedAt
      ? Math.max(0, Math.floor((now - Date.parse(state.meeting.startedAt)) / 1000))
      : null;

  // クリーンアップ(離脱時にキャプチャ停止)
  useEffect(() => {
    return () => {
      void captureRef.current?.stop();
    };
  }, []);

  const closeMenus = () => {
    setSrcMenuOpen(false);
    setSettingsOpen(false);
  };

  // ---- setup → live ----
  const startMeeting = async () => {
    const agendas = agendaDraft
      .filter((a) => a.title.trim())
      .map((a) => ({
        title: a.title.trim(),
        goal: a.goal.trim(),
        plannedMinutes: normalizePlanned(a.planned),
      }));
    if (!titleDraft.trim() || agendas.length === 0) {
      setError(lv.dict.startValidation);
      return;
    }
    setError(null);
    setCreating(true);

    // 1. 先に画面/マイクを取得する(getDisplayMedia は transient activation を要するため、
    //    会議作成のネットワーク待ちより前に呼ぶ。ここが最初の await)。
    let acq: Awaited<ReturnType<typeof acquireCapture>>;
    try {
      acq = await acquireCapture({
        chunkSeconds,
        onError: (m) => setError(m),
        onStopped: () => {
          captureRef.current = null;
          setCapturing(false);
        },
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : lv.dict.startError);
      setCreating(false);
      return;
    }

    // 2. 会議を作成して live にする
    let id = "";
    try {
      const res = await fetch("/api/meetings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: titleDraft.trim(), sourceLang: sourceDraft, agendas }),
      });
      if (!res.ok) throw new Error(lv.dict.startError);
      id = ((await res.json()) as { id: string }).id;
      await fetch(`/api/meetings/${id}/live`, { method: "POST" });
    } catch (e) {
      acq.cancel(); // 取得済みストリームを解放(開始しないため)
      setError(e instanceof Error ? e.message : lv.dict.startError);
      setCreating(false);
      return;
    }

    // 3. キャプチャ開始(worklet構築・アップロード開始)。失敗しても会議はliveにし再開導線を出す。
    try {
      captureRef.current = await acq.start(id);
      setCapturing(true);
    } catch (e) {
      setCapturing(false);
      setError(e instanceof Error ? e.message : lv.dict.startError);
    }

    // 4. 状態を取得してliveへ遷移(キャプチャ失敗時もUIはliveにする)
    const st = await fetch(`/api/meetings/${id}`, { cache: "no-store" });
    if (st.ok) dispatch({ type: "set", state: (await st.json()) as MeetingStateDTO });
    setCreating(false);
  };

  // ---- live → completed ----
  const finalize = async () => {
    if (!meetingId) return;
    setFinalizing(true);
    setError(null);
    await captureRef.current?.stop().catch(() => {});
    try {
      const res = await fetch(`/api/meetings/${meetingId}/finalize`, {
        method: "POST",
      });
      if (!res.ok) {
        const j = (await res.json().catch(() => null)) as { error?: string } | null;
        setError(j?.error ?? lv.dict.finalizeError);
      } else {
        await refetch();
        setShowMinutes(true);
      }
    } catch {
      setError(lv.dict.finalizeError);
    } finally {
      setFinalizing(false);
    }
  };

  // ---- 新しい会議(記録破棄) ----
  const confirmNewMeeting = async () => {
    setShowNewConfirm(false);
    await captureRef.current?.stop().catch(() => {});
    if (meetingId) {
      await fetch(`/api/meetings/${meetingId}/reset`, { method: "POST" }).catch(
        () => {},
      );
    }
    dispatch({ type: "clear" });
    setTitleDraft("");
    setSourceDraft("ja");
    setAgendaDraft([emptyDraft()]);
    setTranslatingIds(new Set());
    setError(null);
  };

  const onPrimary = () => {
    if (phase === "setup") void startMeeting();
    else if (phase === "live") void finalize();
    else setShowMinutes(true);
  };

  // live では finalizing 中のみ無効化する。字幕の有無でハード無効化すると、
  // キャプチャ失敗/無音時に「会議終了」が永久に押せず詰むため(finalize側で
  // 文字起こし無しは明示エラーを返す)。
  const primaryDisabled =
    phase === "setup" ? creating : phase === "live" ? finalizing : false;

  const anyMenuOpen = srcMenuOpen || settingsOpen;

  return (
    <div className="app">
      {anyMenuOpen && <div className="menu-catcher" onClick={closeMenus} />}

      <AppHeader
        phase={phase}
        lv={lv}
        title={title}
        onTitleChange={setTitleDraft}
        display={display}
        onSetSource={(l) => {
          setSourceDraft(l);
          setSrcMenuOpen(false);
        }}
        onToggleDisplay={(l) =>
          setDisplay((d) => ({ ...d, [l]: !d[l] }))
        }
        onSetUiLang={(l) => {
          setUiLang(l);
          setSettingsOpen(false);
        }}
        srcMenuOpen={srcMenuOpen}
        onToggleSrcMenu={() => {
          setSrcMenuOpen((v) => !v);
          setSettingsOpen(false);
        }}
        settingsOpen={settingsOpen}
        onToggleSettings={() => {
          setSettingsOpen((v) => !v);
          setSrcMenuOpen(false);
        }}
        srcTipOpen={srcTipOpen}
        onShowSrcTip={() => setSrcTipOpen(true)}
        onHideSrcTip={() => setSrcTipOpen(false)}
        elapsedSec={elapsedSec}
        finalizing={finalizing}
        onPrimary={onPrimary}
        primaryDisabled={primaryDisabled}
        onNewMeeting={() => {
          closeMenus();
          setShowNewConfirm(true);
        }}
      />

      {error && <div className="app-error">{error}</div>}

      {phase === "live" && !capturing && !finalizing && (
        <div className="app-notice">
          <span>{lv.dict.captureStopped}</span>
          <button className="app-notice-btn" onClick={() => void retryCapture()}>
            {lv.dict.captureRetry}
          </button>
        </div>
      )}

      <main className="workspace">
        <CaptionsPane
          phase={phase}
          lv={lv}
          segments={state?.transcripts ?? []}
          translatingIds={translatingIds}
          summary={state?.meeting.rollingSummary ?? null}
          summaryCo={state?.meeting.rollingSummaryCo ?? null}
        />
        <AgendaPane
          phase={phase}
          lv={lv}
          draft={agendaDraft}
          onUpdateDraft={(i, patch) =>
            setAgendaDraft((prev) =>
              prev.map((a, idx) => (idx === i ? { ...a, ...patch } : a)),
            )
          }
          onAddRow={() => setAgendaDraft((prev) => [...prev, emptyDraft()])}
          onRemoveRow={(i) =>
            setAgendaDraft((prev) =>
              prev.length <= 1 ? prev : prev.filter((_, idx) => idx !== i),
            )
          }
          agendas={state?.agendas ?? []}
        />
        <SuggestionPane
          phase={phase}
          lv={lv}
          suggestions={state?.suggestions ?? []}
        />
      </main>

      {showMinutes && phase === "completed" && state && (
        <MinutesModal
          lv={lv}
          reportSource={parseReport(state.meeting.finalReport)}
          reportCo={parseReport(state.meeting.finalReportCo)}
          onClose={() => setShowMinutes(false)}
        />
      )}

      {showNewConfirm && (
        <NewMeetingDialog
          dict={lv.dict}
          onCancel={() => setShowNewConfirm(false)}
          onConfirm={() => void confirmNewMeeting()}
        />
      )}
    </div>
  );
}
