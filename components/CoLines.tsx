"use client";

import type { SourceLang } from "@/lib/types";
import { DICT, LANG_TAG } from "@/lib/i18n/dict";

// 併記行(1b: 言語タグ + 縦積み)。原文=塗りタグ、訳文=アウトラインタグで役割を区別する。
// 色分けはしない(言語はメタデータ)。区別は言語グリフ(日/EN/中)と役割のみ。

export type CoLine = {
  tag: string;
  text: string;
  role: "source" | "target" | "pending";
};

// 1項目分の併記行を組み立てる。原文を先頭に、有効な併記言語(相手言語=音源でない方)を続ける。
// 訳が未達で pending=true のときは相手言語の「翻訳中…」を後追い表示する。
// 当面2言語のため相手言語は1つ。翻訳テキストは textCo(音源でない方の訳)に入る。
export function buildCoLines(opts: {
  source: SourceLang;
  active: SourceLang[];
  text: string;
  textCo?: string | null;
  pending?: boolean;
}): CoLine[] {
  const { source, active, text, textCo, pending } = opts;
  const lines: CoLine[] = [{ tag: LANG_TAG[source], text, role: "source" }];
  for (const c of active) {
    if (c === source) continue;
    // c は相手言語。翻訳テキスト textCo をその言語タグで併記する。
    if (textCo && textCo.trim()) {
      lines.push({ tag: LANG_TAG[c], text: textCo, role: "target" });
    } else if (pending) {
      lines.push({ tag: LANG_TAG[c], text: DICT[c].translating, role: "pending" });
    }
  }
  return lines;
}

// ラッパ(.co-lines / .sug-lines / .ag-point-lines)は呼び出し側で用意する。
export function CoLines({
  lines,
  hideTags,
}: {
  lines: CoLine[];
  hideTags: boolean;
}) {
  return (
    <>
      {lines.map((ln, i) => (
        <div className="co-line" key={i}>
          <span
            className={[
              "lang-tag",
              ln.role === "source" ? "lang-tag--source" : "lang-tag--target",
              hideTags ? "lang-tag--hidden" : "",
            ]
              .filter(Boolean)
              .join(" ")}
          >
            {ln.tag}
          </span>
          <p
            className={[
              "co-text",
              ln.role === "target" ? "co-text--target" : "",
              ln.role === "pending" ? "co-text--pending" : "",
            ]
              .filter(Boolean)
              .join(" ")}
          >
            {ln.text}
          </p>
        </div>
      ))}
    </>
  );
}
