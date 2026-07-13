"use client";

import { useEffect } from "react";

// Google Fonts(Noto Sans JP / JetBrains Mono)をマウント後に非ブロッキングで読み込む。
// <head> にrender-blockingで置くと、ネットワーク遮断環境で load が発火せず固まるため、
// 初回描画を止めない形で後追い注入する。取得できない場合は globals.css のフォールバックが効く。
// (本番は self-host 推奨 — design_handoff README 参照)
export default function FontLoader() {
  useEffect(() => {
    const id = "aifac-gfonts";
    if (document.getElementById(id)) return;
    const link = document.createElement("link");
    link.id = id;
    link.rel = "stylesheet";
    link.href =
      "https://fonts.googleapis.com/css2?family=Noto+Sans+JP:wght@400;500;700&family=JetBrains+Mono:wght@400;500&display=swap";
    document.head.appendChild(link);
  }, []);
  return null;
}
