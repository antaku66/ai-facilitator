"use client";

import type { Dict } from "@/lib/i18n/dict";

// 「新しい会議」確認ダイアログ。記録は全消去・復元不可。
export default function NewMeetingDialog({
  dict,
  onCancel,
  onConfirm,
}: {
  dict: Dict;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const t = dict;
  return (
    <div className="overlay overlay--confirm" onClick={onCancel}>
      <div className="modal modal--confirm" onClick={(e) => e.stopPropagation()}>
        <div className="confirm-body">
          <div className="confirm-ico">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#D0392B" strokeWidth="1.9">
              <path d="M12 3l9 16H3l9-16Z" strokeLinejoin="round" />
              <path d="M12 10v4M12 17h.01" strokeLinecap="round" />
            </svg>
          </div>
          <div style={{ minWidth: 0 }}>
            <h2 className="confirm-title">{t.newTitle}</h2>
            <p className="confirm-text">{t.newBody}</p>
          </div>
        </div>
        <div className="confirm-actions">
          <button className="btn-ghost" onClick={onCancel}>
            {t.newCancel}
          </button>
          <button className="btn-delete" onClick={onConfirm}>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
              <path d="M4 7h16M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M6 7l1 13a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-13" />
            </svg>
            <span>{t.newConfirm}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
