"use client";

import type { SourceLang, UiLang } from "@/lib/types";
import { DICT } from "@/lib/i18n/dict";
import { SOURCE_ORDER, coTargets, type LangView } from "@/lib/client/lang";

type Phase = "setup" | "live" | "completed";

const UI_ORDER: UiLang[] = ["ja", "en"];

export default function AppHeader(props: {
  phase: Phase;
  lv: LangView;
  title: string;
  onTitleChange: (v: string) => void;
  display: Record<string, boolean>;
  onSetSource: (l: SourceLang) => void;
  onToggleDisplay: (l: SourceLang) => void;
  onSetUiLang: (l: UiLang) => void;
  srcMenuOpen: boolean;
  onToggleSrcMenu: () => void;
  settingsOpen: boolean;
  onToggleSettings: () => void;
  srcTipOpen: boolean;
  onShowSrcTip: () => void;
  onHideSrcTip: () => void;
  elapsedSec: number | null;
  finalizing: boolean;
  onPrimary: () => void;
  primaryDisabled: boolean;
  onNewMeeting: () => void;
}) {
  const { phase, lv, display } = props;
  const t = lv.dict;
  const isSetup = phase === "setup";
  const isRunning = phase !== "setup";
  const isLive = phase === "live";
  const srcName = DICT[lv.source].name;

  // 主ボタンの表示
  let primaryLabel = t.btnStart;
  let primaryClass = "primary-btn--blue";
  let showDot = true;
  let showCheck = false;
  if (phase === "live") {
    primaryLabel = props.finalizing ? t.btnFinishing : t.btnFinish;
    primaryClass = "primary-btn--dark";
    showDot = false;
    showCheck = !props.finalizing;
  } else if (phase === "completed") {
    primaryLabel = t.btnOpenMinutes;
    primaryClass = "primary-btn--blue";
    showDot = false;
    showCheck = true;
  }

  return (
    <header className="hdr">
      {isSetup && (
        <div className="hdr-brand">
          <div className="hdr-logo">
            <svg width="26" height="26" viewBox="0 0 100 100" fill="none">
              <path
                d="M21 28 h58 a13 13 0 0 1 13 13 v18 a13 13 0 0 1 -13 13 H52 l-13 13 v-13 H21 a13 13 0 0 1 -13 -13 V41 a13 13 0 0 1 13 -13 Z"
                fill="#fff"
              />
              <circle cx="32" cy="50" r="7" fill="#2440C9" />
              <circle cx="50" cy="50" r="7" fill="#2440C9" />
              <circle cx="68" cy="50" r="7" fill="#2440C9" />
              <path
                d="M50 14C52 42 58 50 86 52C58 54 52 62 50 90C48 62 42 54 14 52C42 50 48 42 50 14Z"
                fill="#F5B301"
                transform="translate(80 30) scale(0.52) translate(-50 -52)"
              />
            </svg>
          </div>
          <div className="hdr-brand-name">AI Facilitator</div>
          <div className="hdr-divider" />
        </div>
      )}

      <div className="hdr-title-wrap">
        {isSetup ? (
          <input
            className="hdr-title-input"
            value={props.title}
            onChange={(e) => props.onTitleChange(e.target.value)}
            placeholder={t.titlePlaceholder}
          />
        ) : (
          <h1 className="hdr-title">{props.title || t.untitledMeeting}</h1>
        )}
      </div>

      <div className="hdr-right">
        {isLive && (
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <div className="rec" title={t.audioMic}>
              <span className="rec-dot" />
              <span className="rec-label">REC</span>
              <span className="rec-time">{fmtSec(props.elapsedSec ?? 0)}</span>
            </div>
            <div className="vsep" />
          </div>
        )}

        {/* ① 音源 → ② 併記 */}
        <div className="lang-cluster">
          <span
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 3,
              whiteSpace: "nowrap",
            }}
          >
            <span className="lang-label">{t.srcLabel}</span>
            <span style={{ position: "relative", display: "inline-flex", alignItems: "center" }}>
              <span
                className="lang-help"
                onMouseEnter={props.onShowSrcTip}
                onMouseLeave={props.onHideSrcTip}
              >
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <circle cx="12" cy="12" r="9" />
                  <path d="M12 11v5" strokeLinecap="round" />
                  <circle cx="12" cy="8" r="0.6" fill="currentColor" stroke="none" />
                </svg>
              </span>
              {props.srcTipOpen && <span className="tip">{t.srcLockedTitle}</span>}
            </span>
          </span>

          {isSetup ? (
            <div className="menu-pos">
              <button className="src-btn" onClick={props.onToggleSrcMenu}>
                {srcName}
                <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="#0B5CFF" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M6 9l6 6 6-6" />
                </svg>
              </button>
              {props.srcMenuOpen && (
                <div className="dropdown src-menu">
                  {SOURCE_ORDER.map((code) => {
                    const on = lv.source === code;
                    return (
                      <button
                        key={code}
                        className={`src-opt${on ? " on" : ""}`}
                        onClick={() => props.onSetSource(code)}
                      >
                        <span>{DICT[code].name}</span>
                        {on && (
                          <svg className="check" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#0B5CFF" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M5 12l5 5L20 6" />
                          </svg>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          ) : (
            <span className="src-lock" title={t.srcLockedTitle}>
              <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#9AA3B7" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <rect x="5" y="11" width="14" height="10" rx="2" />
                <path d="M8 11V7a4 4 0 0 1 8 0v4" />
              </svg>
              {srcName}
            </span>
          )}

          <svg className="arrow-ico" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#C2CAD8" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M5 12h13M13 6l6 6-6 6" />
          </svg>
          <span className="lang-label">{t.coLabel}</span>
          <div style={{ display: "flex", gap: 5 }}>
            {coTargets(lv.source).map((code) => {
              const on = !!display[code];
              return (
                <button
                  key={code}
                  className={`co-chip${on ? " on" : ""}`}
                  onClick={() => props.onToggleDisplay(code)}
                >
                  <span>{DICT[code].name}</span>
                  {on && (
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#0B5CFF" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M5 12l5 5L20 6" />
                    </svg>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* ③ 操作UIの言語(独立設定) */}
        <div className="menu-pos">
          <button className="gear-btn" onClick={props.onToggleSettings} title={t.settingsTitle}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
              <circle cx="12" cy="12" r="3" />
              <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" />
            </svg>
          </button>
          {props.settingsOpen && (
            <div className="dropdown settings-menu">
              <div className="settings-head">{t.settingsTitle}</div>
              <div className="settings-body">
                <div className="uilang-label">{t.uiLangLabel}</div>
                {UI_ORDER.map((code) => {
                  const on = lv.uiLang === code;
                  return (
                    <button
                      key={code}
                      className={`uilang-opt${on ? " on" : ""}`}
                      onClick={() => props.onSetUiLang(code)}
                    >
                      <span className="uilang-radio" />
                      <span>{DICT[code].name}</span>
                    </button>
                  );
                })}
                <p className="settings-note">{t.settingsNote}</p>
              </div>
            </div>
          )}
        </div>

        {isRunning && (
          <button className="newmtg-btn" onClick={props.onNewMeeting}>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#5A6172" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 5v14M5 12h14" />
            </svg>
            <span>{t.btnNewMeeting}</span>
          </button>
        )}

        <button
          className={`primary-btn ${primaryClass}`}
          onClick={props.onPrimary}
          disabled={props.primaryDisabled}
        >
          {showDot && <span className="primary-dot" />}
          {showCheck && (
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M5 12l5 5L20 6" />
            </svg>
          )}
          <span style={{ whiteSpace: "nowrap" }}>{primaryLabel}</span>
        </button>
      </div>
    </header>
  );
}

function fmtSec(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}
