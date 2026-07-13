"use client";

import { useEffect, useRef } from "react";
import type { SegmentDTO } from "@/lib/types";
import type { LangView } from "@/lib/client/lang";
import { formatMs } from "@/lib/client/format";
import { buildCoLines, CoLines } from "./CoLines";

type Phase = "setup" | "live" | "completed";

// PANE 1: ライブ字幕。setup=空状態+録音同意ボックス。live/completed=原文先行+訳後追いの併記。
// 進行要約(rolling summary)はアジェンダ列(AgendaPane)に表示する。字幕を圧迫しないため。
export default function CaptionsPane({
  phase,
  lv,
  segments,
  translatingIds,
}: {
  phase: Phase;
  lv: LangView;
  segments: SegmentDTO[];
  translatingIds: Set<string>;
}) {
  const t = lv.dict;
  const bodyRef = useRef<HTMLDivElement>(null);
  const shown = segments.filter((s) => s.source === "live");

  // 末尾付近を見ているときだけ自動スクロールで追従する
  const lastCountRef = useRef(0);
  useEffect(() => {
    const el = bodyRef.current;
    if (!el) return;
    if (shown.length !== lastCountRef.current) {
      lastCountRef.current = shown.length;
      const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 160;
      if (nearBottom) el.scrollTop = el.scrollHeight;
    }
  }, [shown.length]);

  return (
    <section className="pane pane--soft">
      <div className="pane-head">
        <span className="pane-dot pane-dot--cap" />
        <div className="pane-head-titles">
          <h2 className="pane-title">{t.capTitle}</h2>
          {lv.sub && <span className="pane-sub">{lv.sub.capTitle}</span>}
        </div>
      </div>

      {phase === "setup" ? (
        <div className="cap-setup">
          <div className="empty">
            <div className="empty-ico empty-ico--cap">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#0B7A6E" strokeWidth="1.8">
                <rect x="9" y="2" width="6" height="12" rx="3" />
                <path d="M5 11a7 7 0 0 0 14 0M12 18v3" strokeLinecap="round" />
              </svg>
            </div>
            <p className="empty-text">{t.capEmpty}</p>
          </div>
          <div className="consent-box">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#C99400" strokeWidth="1.9" style={{ flex: "none", marginTop: 1 }}>
              <path d="M12 3l9 16H3l9-16Z" strokeLinejoin="round" />
              <path d="M12 10v4M12 17h.01" strokeLinecap="round" />
            </svg>
            <div className="txt">
              <b>{t.consentTitle}</b>
              <br />
              {t.consentBody}
            </div>
          </div>
        </div>
      ) : (
        <>
          <div className="cap-list" ref={bodyRef}>
            {shown.length === 0 && <p className="empty-text">{t.emptyTranscript}</p>}
          {shown.map((s) => (
            <div className="seg" key={s.id}>
              <div style={{ marginBottom: 2 }}>
                <span className="seg-ts">{formatMs(s.startMs)}</span>
              </div>
              {s.status === "failed" ? (
                <p className="seg-failed">⚠ {s.text || "—"}</p>
              ) : (
                <div className="co-lines">
                  <CoLines
                    lines={buildCoLines({
                      source: lv.source,
                      active: lv.active,
                      text: s.text,
                      textCo: s.textCo,
                      pending: translatingIds.has(s.id),
                    })}
                    hideTags={lv.hideTags}
                  />
                </div>
              )}
            </div>
          ))}
            {phase === "live" && (
              <div className="recording">
                <span className="recording-dot" />
                {t.recording}
              </div>
            )}
          </div>
        </>
      )}
    </section>
  );
}
