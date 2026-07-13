"use client";

import { useEffect, useState } from "react";
import type { UiLang } from "@/lib/types";

// ③ 操作UI言語(uiLang)。単一選択・localStorageに永続化・会議とは独立。
// SSR時は既定 ja でレンダーし、マウント後にlocalStorageの値を反映する。

const KEY = "aifac_uilang";

function isUiLang(v: string | null): v is UiLang {
  return v === "ja" || v === "en";
}

export function useUiLang(): [UiLang, (l: UiLang) => void] {
  const [uiLang, setState] = useState<UiLang>("ja");

  useEffect(() => {
    try {
      const v = localStorage.getItem(KEY);
      if (isUiLang(v)) setState(v);
    } catch {
      // localStorage非対応環境は既定のまま
    }
  }, []);

  const setUiLang = (l: UiLang) => {
    setState(l);
    try {
      localStorage.setItem(KEY, l);
    } catch {
      // 保存失敗は無視(この端末に残らないだけ)
    }
  };

  return [uiLang, setUiLang];
}
