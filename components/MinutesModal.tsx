"use client";

import { useState } from "react";
import type { ReportData, SourceLang } from "@/lib/types";
import { DICT } from "@/lib/i18n/dict";
import type { LangView } from "@/lib/client/lang";

// 議事録モーダル。言語タブで1言語ずつ表示。主要な発言の抜粋は音源言語のみ
// (他言語タブでは注記、音源言語で抽出結果が空ならセクションごと非表示)。
export default function MinutesModal({
  lv,
  reportSource,
  reportCo,
  onClose,
}: {
  lv: LangView;
  reportSource: ReportData | null;
  reportCo: ReportData | null;
  onClose: () => void;
}) {
  const t = lv.dict;
  // タブは lv.active(=[音源, 相手言語])のみ。音源以外は相手言語なので reportCo を返す。
  const reportFor = (lang: SourceLang): ReportData | null =>
    lang === lv.source ? reportSource : reportCo;
  // 併記言語のうち、実際にレポートがある言語だけをタブにする
  const tabs = lv.active.filter((lang) => reportFor(lang) !== null);

  const [minutesLang, setMinutesLang] = useState<SourceLang>(
    tabs.includes(lv.source) ? lv.source : (tabs[0] ?? lv.source),
  );
  const ml = tabs.includes(minutesLang) ? minutesLang : (tabs[0] ?? lv.source);
  const report = reportFor(ml);
  const lm = DICT[ml];

  const download = () => {
    if (!report) return;
    const md = reportToMarkdown(report, ml, lv.source);
    const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${report.title || "minutes"}-${ml}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="overlay" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <div>
            <h2 className="modal-title">{t.minutesTitle}</h2>
            <p className="modal-sub">{t.minutesSub}</p>
          </div>
          <div className="modal-head-right">
            {tabs.length > 1 && (
              <div className="tabs">
                {tabs.map((lang) => (
                  <button
                    key={lang}
                    className={`tab${ml === lang ? " on" : ""}`}
                    onClick={() => setMinutesLang(lang)}
                  >
                    {DICT[lang].name}
                  </button>
                ))}
              </div>
            )}
            <button className="md-dl-btn" onClick={download}>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#5A6172" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 3v12M8 11l4 4 4-4M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />
              </svg>
              .md
            </button>
            <button className="modal-close" onClick={onClose}>
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          </div>
        </div>

        <div className="modal-scroll">
          {report && (
            <article className="report">
              <div className="report-title-block">
                <h1 className="report-title">{report.title || lm.untitledMeeting}</h1>
                <div className="report-meta">
                  <span><b>{lm.dateLabel}</b> {report.date}</span>
                  <span><b>{lm.durLabel}</b> {report.duration}</span>
                  <span><b>{lm.partLabel}</b> {report.participants}</span>
                </div>
              </div>

              <h2 className="report-h2">{lm.recapLabel}</h2>
              <p className="report-recap">{report.recap || "—"}</p>

              {report.decisions.length > 0 && (
                <>
                  <h2 className="report-h2">{lm.decisionsLabel}</h2>
                  <div className="report-decisions">
                    {report.decisions.map((g, gi) => (
                      <div className="report-dgroup" key={gi}>
                        <h3>{g.agenda}</h3>
                        <ul className="report-dlist">
                          {g.items.map((it, ii) => (
                            <li className="report-ditem" key={ii}>
                              <span className={`pill ${it.open ? "pill--open" : "pill--decided"}`}>
                                {it.open ? lm.openLabel : lm.decidedLabel}
                              </span>
                              <span>{it.text}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))}
                  </div>
                </>
              )}

              {report.actions.length > 0 && (
                <>
                  <h2 className="report-h2">{lm.actionsLabel}</h2>
                  <div className="report-actions">
                    {report.actions.map((a, ai) => (
                      <div className="report-action-row" key={ai}>
                        <div className="report-action-num">{ai + 1}</div>
                        <span className="report-action-text">{a.text}</span>
                        {a.owner && <span className="report-action-owner">{a.owner}</span>}
                        {a.due && <span className="report-action-due">{a.due}</span>}
                      </div>
                    ))}
                  </div>
                </>
              )}

              {report.transcript.length > 0 ? (
                <>
                  <h2 className="report-h2">{lm.transcriptLabel}</h2>
                  <div className="report-transcript">
                    {report.transcript.map((tr, ti) => (
                      <div className="report-tr" key={ti}>
                        <div className="report-tr-meta">
                          <div className="report-tr-speaker">{tr.speaker || "—"}</div>
                          <div className="report-tr-ts">{tr.ts}</div>
                        </div>
                        <p className="report-tr-text">{tr.text}</p>
                      </div>
                    ))}
                  </div>
                </>
              ) : ml !== lv.source ? (
                <>
                  <h2 className="report-h2">{lm.transcriptLabel}</h2>
                  <div className="report-note">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#9AA3B7" strokeWidth="1.8">
                      <circle cx="12" cy="12" r="9" />
                      <path d="M12 8v5M12 16h.01" strokeLinecap="round" />
                    </svg>
                    {lm.transcriptNoteTpl.replace("{lang}", DICT[lv.source].name)}
                  </div>
                </>
              ) : null}
            </article>
          )}
        </div>
      </div>
    </div>
  );
}

// ReportData → Markdown(.mdダウンロード用)
function reportToMarkdown(r: ReportData, lang: SourceLang, source: SourceLang): string {
  const d = DICT[lang];
  const out: string[] = [];
  out.push(`# ${r.title}`);
  out.push(
    `- ${d.dateLabel}: ${r.date}\n- ${d.durLabel}: ${r.duration}\n- ${d.partLabel}: ${r.participants}`,
  );
  out.push(`## ${d.recapLabel}\n\n${r.recap || "—"}`);
  if (r.decisions.length > 0) {
    const groups = r.decisions
      .map((g) => {
        const items = g.items
          .map((it) => `- [${it.open ? d.openLabel : d.decidedLabel}] ${it.text}`)
          .join("\n");
        return `### ${g.agenda}\n\n${items}`;
      })
      .join("\n\n");
    out.push(`## ${d.decisionsLabel}\n\n${groups}`);
  }
  if (r.actions.length > 0) {
    const rows = r.actions
      .map((a, i) => {
        const meta = [a.owner, a.due].filter(Boolean).join(" / ");
        return `${i + 1}. ${a.text}${meta ? ` (${meta})` : ""}`;
      })
      .join("\n");
    out.push(`## ${d.actionsLabel}\n\n${rows}`);
  }
  if (r.transcript.length > 0) {
    const lines = r.transcript
      .map((t) => `- [${t.ts}]${t.speaker ? ` ${t.speaker}:` : ""} ${t.text}`)
      .join("\n");
    out.push(`## ${d.transcriptLabel}\n\n${lines}`);
  } else if (lang !== source) {
    out.push(
      `## ${d.transcriptLabel}\n\n${d.transcriptNoteTpl.replace("{lang}", DICT[source].name)}`,
    );
  }
  return out.join("\n\n") + "\n";
}
