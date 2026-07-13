import { coLang, type SourceLang, type UiLang } from "@/lib/types";
import { DICT, type Dict } from "@/lib/i18n/dict";

// 言語3系統のクライアント側ヘルパー。
// ① 音源(source): 会議で話される単一言語。当面 ja | en。
// ② 併記(display targets): 画面に同時併記する翻訳言語。当面2言語のみのため
//    「相手言語 = 音源でない方」。ja↔en とも Translator の「片側が必ず英語」制約を満たす。
//    (source=ja→en / source=en→ja)。表示ON/OFFはクライアントの display 設定で切り替える。

export const SOURCE_ORDER: SourceLang[] = ["ja", "en"];

// 併記可能な翻訳ターゲット(=相手言語1つ)。coLang は @/lib/types 定義を共用。
export function coTargets(source: SourceLang): SourceLang[] {
  return [coLang(source)];
}

// 表示する言語列。先頭は必ず原文(source)、続けて有効な併記言語。
export function activeLangs(
  source: SourceLang,
  display: Record<string, boolean>,
): SourceLang[] {
  return [source, ...coTargets(source).filter((c) => display[c])];
}

// 併記対象が1つ以上あるか(なければ言語タグは隠す)
export function hasTargets(
  source: SourceLang,
  display: Record<string, boolean>,
): boolean {
  return activeLangs(source, display).length > 1;
}

// ペイン見出しの副言語: uiLang と異なる最初の併記言語(視聴者向けの手がかり)
export function secondaryLang(
  uiLang: UiLang,
  active: SourceLang[],
): SourceLang | null {
  return active.find((c) => c !== uiLang) ?? null;
}

// UIレンダリングに必要な言語状態をまとめたビュー。各コンポーネントへ渡す。
export type LangView = {
  uiLang: UiLang;
  source: SourceLang;
  active: SourceLang[];
  hideTags: boolean; // 併記対象が無い(単一言語)ときは言語タグを隠す
  dict: Dict; // 操作UI言語の辞書
  sub: Dict | null; // ペイン見出しの副言語辞書(無ければnull)
};

export function buildLangView(
  uiLang: UiLang,
  source: SourceLang,
  display: Record<string, boolean>,
): LangView {
  const active = activeLangs(source, display);
  const sec = secondaryLang(uiLang, active);
  return {
    uiLang,
    source,
    active,
    hideTags: active.length < 2,
    dict: DICT[uiLang],
    sub: sec ? DICT[sec] : null,
  };
}
