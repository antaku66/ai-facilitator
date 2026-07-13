"use client";

import type { AgendaDTO } from "@/lib/types";
import type { LangView } from "@/lib/client/lang";
import { buildCoLines, CoLines } from "./CoLines";

type Phase = "setup" | "live" | "completed";

// 分入力の正規化。全角数字(０-９)は半角へ変換し、それ以外の非数字は除去する。
function normalizeMinutesInput(s: string): string {
  return s
    .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/[^0-9]/g, "");
}

// setup のアジェンダ編集行(編集項目は title / planned / goal の3つのみ)
export type AgendaDraft = { title: string; goal: string; planned: string };

// PANE 2: アジェンダ。setup=インライン編集エディタ。live/completed=議題ごとの進捗。
// 進行要約(rolling summary)は議題リストの上に常時表示する(字幕を圧迫しないためこちらに集約)。
export default function AgendaPane({
  phase,
  lv,
  draft,
  onUpdateDraft,
  onAddRow,
  onRemoveRow,
  agendas,
  summary,
  summaryCo,
}: {
  phase: Phase;
  lv: LangView;
  draft: AgendaDraft[];
  onUpdateDraft: (i: number, patch: Partial<AgendaDraft>) => void;
  onAddRow: () => void;
  onRemoveRow: (i: number) => void;
  agendas: AgendaDTO[];
  summary: string | null;
  summaryCo: string | null;
}) {
  const t = lv.dict;
  const isSetup = phase === "setup";

  return (
    <section className="pane pane--white">
      <div className="pane-head">
        <span className="pane-dot pane-dot--agenda" />
        <div className="pane-head-titles">
          <h2 className="pane-title">{t.agTitle}</h2>
          {lv.sub && <span className="pane-sub">{lv.sub.agTitle}</span>}
        </div>
        {isSetup && (
          <button className="ag-add" onClick={onAddRow}>
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round">
              <path d="M12 5v14M5 12h14" />
            </svg>
            {t.addRow}
          </button>
        )}
      </div>

      {isSetup ? (
        <div className="ag-edit-list">
          {draft.map((a, i) => (
            <div className="ag-edit" key={i}>
              <div className="ag-edit-row">
                <span className="ag-num">{i + 1}</span>
                <input
                  className="ag-title-input"
                  value={a.title}
                  onChange={(e) => onUpdateDraft(i, { title: e.target.value })}
                  placeholder={t.agTitlePlaceholder}
                />
                <div className="ag-min">
                  <input
                    className="ag-min-input"
                    value={a.planned}
                    onChange={(e) => {
                      // IME変換中に値を書き換えると入力が乱れるため、確定(compositionEnd)まで生値を保持する
                      const composing = (e.nativeEvent as InputEvent).isComposing;
                      onUpdateDraft(i, {
                        planned: composing
                          ? e.target.value
                          : normalizeMinutesInput(e.target.value),
                      });
                    }}
                    onCompositionEnd={(e) =>
                      onUpdateDraft(i, {
                        planned: normalizeMinutesInput(e.currentTarget.value),
                      })
                    }
                  />
                  <span className="ag-min-unit">{t.minUnit}</span>
                </div>
                <button
                  className="ag-del"
                  onClick={() => onRemoveRow(i)}
                  disabled={draft.length <= 1}
                  title={t.newCancel}
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round">
                    <path d="M4 7h16M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M6 7l1 13a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-13" />
                  </svg>
                </button>
              </div>
              <textarea
                className="ag-goal-input"
                value={a.goal}
                onChange={(e) => onUpdateDraft(i, { goal: e.target.value })}
                placeholder={t.goalPlaceholder}
                rows={2}
              />
            </div>
          ))}
        </div>
      ) : (
        <>
          {summary && summary.trim() && (
            <div className="ag-summary">
              <div className="ag-summary-head">
                <span>{t.recapLabel}</span>
                {lv.sub && (
                  <span className="ag-summary-sub">{lv.sub.recapLabel}</span>
                )}
              </div>
              <div className="co-lines">
                <CoLines
                  lines={buildCoLines({
                    source: lv.source,
                    active: lv.active,
                    text: summary,
                    textCo: summaryCo,
                  })}
                  hideTags={lv.hideTags}
                />
              </div>
            </div>
          )}
          <div className="ag-list">
          {agendas.map((a, i) => {
            const status = a.state.status;
            const isActive = status === "in_progress";
            const planned = a.plannedMinutes ? String(a.plannedMinutes) : "—";
            const points = [
              ...a.state.decisionCandidates.map((d) => ({
                open: false,
                text: d.text,
                textCo: d.textCo,
              })),
              ...a.state.openQuestions.map((q) => ({
                open: true,
                text: q.text,
                textCo: q.textCo,
              })),
            ];
            return (
              <div className={`ag-card${isActive ? " ag-card--active" : ""}`} key={a.id}>
                <div className="ag-card-head">
                  <span className={`ag-num${isActive ? " ag-num--active" : ""}`}>
                    {i + 1}
                  </span>
                  <h3 className="ag-card-title">{a.title}</h3>
                  <span className={`pill pill--${status}`}>{t.agStatus[status]}</span>
                  <span className="ag-planned">
                    {t.plannedPrefix} {planned} {t.minUnit}
                  </span>
                </div>
                {a.goal.trim() && <div className="ag-goal-text">{a.goal}</div>}
                {points.length > 0 && (
                  <div className="ag-points">
                    {points.map((p, j) => (
                      <div className="ag-point" key={j}>
                        <span className={`pill ${p.open ? "pill--open" : "pill--decided"}`}>
                          {p.open ? t.markerOpen : t.markerDecided}
                        </span>
                        <div className="ag-point-lines">
                          <CoLines
                            lines={buildCoLines({
                              source: lv.source,
                              active: lv.active,
                              text: p.text,
                              textCo: p.textCo,
                            })}
                            hideTags={lv.hideTags}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
          </div>
        </>
      )}
    </section>
  );
}
