"use client";

import type { SuggestionDTO } from "@/lib/types";
import type { LangView } from "@/lib/client/lang";
import { formatMs } from "@/lib/client/format";
import { buildCoLines, CoLines } from "./CoLines";

type Phase = "setup" | "live" | "completed";

// 種類はアイコンで区別。色はAIの同一発信元を示すアンバーで統一し、脱線警告のみ赤に昇格する。
const SUG_ICON: Record<string, string> = {
  ask_question: "?",
  decision_support: "✓",
  drift_alert: "!",
  summarize: "≡",
  time_warning: "◷",
};

// PANE 3: 進行アシスト(AIファシリテーター)。提案カード最大3件。
export default function SuggestionPane({
  phase,
  lv,
  suggestions,
}: {
  phase: Phase;
  lv: LangView;
  suggestions: SuggestionDTO[];
}) {
  const t = lv.dict;
  const isSetup = phase === "setup";
  // 最新3件のみ表示(設計: 最大3件)
  const shown = [...suggestions]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 3);

  return (
    <section className="pane pane--soft">
      <div className="pane-head">
        <span className="pane-dot pane-dot--ai" />
        <div className="pane-head-titles">
          <h2 className="pane-title">{t.aiTitle}</h2>
          {lv.sub && <span className="pane-sub">{lv.sub.aiTitle}</span>}
        </div>
      </div>

      {isSetup ? (
        <div className="pane-scroll" style={{ display: "flex", flexDirection: "column", alignItems: "center", padding: "20px 18px" }}>
          <div className="empty">
            <div className="empty-ico empty-ico--ai">
              <svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="#E8A317" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 3a6 6 0 0 0-4 10.5c.6.6 1 1.4 1 2.2V17h6v-1.3c0-.8.4-1.6 1-2.2A6 6 0 0 0 12 3Z" />
                <path d="M9 21h6M10 17v4M14 17v4" />
              </svg>
            </div>
            <p className="empty-text">{t.aiEmpty}</p>
          </div>
        </div>
      ) : (
        <div className="sug-list">
          {shown.length === 0 && <p className="empty-text">{t.aiEmpty}</p>}
          {shown.map((s) => {
            const isDrift = s.type === "drift_alert";
            return (
              <div className={`sug-card${isDrift ? " sug-card--red" : ""}`} key={s.id}>
                <div className={`sug-type${isDrift ? " sug-type--red" : ""}`}>
                  <span>{SUG_ICON[s.type] ?? "•"}</span>
                  {t.sugType[s.type] ?? s.type}
                </div>
                <div className="sug-lines">
                  <CoLines
                    lines={buildCoLines({
                      source: lv.source,
                      active: lv.active,
                      text: s.text,
                      textCo: s.textCo,
                    })}
                    hideTags={lv.hideTags}
                  />
                </div>
                {s.evidenceTimestamps.length > 0 && (
                  <div className="sug-evidence">
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#B4BCCC" strokeWidth="2">
                      <path d="M9 5H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4M14 4h6v6M20 4l-9 9" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                    <span>
                      {t.evidenceLabel}{" "}
                      <span className="mono">
                        {s.evidenceTimestamps.map((ts) => formatMs(ts)).join(" / ")}
                      </span>
                    </span>
                  </div>
                )}
              </div>
            );
          })}
          <div className="sug-footer">{t.aiFooter}</div>
        </div>
      )}
    </section>
  );
}
