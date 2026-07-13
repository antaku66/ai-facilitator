import type {
  ReportActionItem,
  ReportData,
  ReportDecisionGroup,
  SourceLang,
} from "@/lib/types";

// 最終議事録の構造化データ組み立て(モーダル表示 + Markdownダウンロード用)。
// 言語別に生成する: recap/actions は Summarizer を config.language 指定で直接生成した文字列、
// decisions は分析で蓄積した決定候補/未決事項(言語別テキストは呼び出し元で解決済み)、
// transcript(主要発言の抜粋)は音源言語のときのみ非空。

export function formatMs(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  const mm = String(m).padStart(2, "0");
  const ss = String(s).padStart(2, "0");
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

function hm(d: Date): string {
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function formatDateRange(start: Date | null, end: Date | null): string {
  if (!start) return "-";
  const y = start.getFullYear();
  const md = `${pad(start.getMonth() + 1)}-${pad(start.getDate())}`;
  const range = end ? `${hm(start)}–${hm(end)}` : hm(start);
  return `${y}-${md} ${range}`;
}

function durationText(
  start: Date | null,
  end: Date | null,
  lang: SourceLang,
): string {
  if (!start || !end) return "-";
  const min = Math.max(0, Math.round((end.getTime() - start.getTime()) / 60000));
  return lang === "ja" ? `${min} 分` : `${min} min`;
}

function participantsText(count: number, lang: SourceLang): string {
  if (count <= 0) return "-";
  return lang === "ja" ? `${count} 名` : `${count}`;
}

// Summarizer の action_items テキスト(Markdown箇条書き)を行単位で構造化する。
// 「担当/owner」「期日/due(m/d)」を検出できれば分離する(できなくても text だけで表示)。
export function parseActionItems(text: string): ReportActionItem[] {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.replace(/^\s*(?:[-*・]|\d+[.)])\s*/, "").trim())
    .filter((l) => l.length > 0);

  return lines.map((line) => {
    let owner: string | null = null;
    let rest = line;
    const ownerMatch = rest.match(/[（(](?:担当|owner|负责人)[:：]?\s*([^)）]+)[)）]/i);
    if (ownerMatch) {
      owner = ownerMatch[1].trim();
      rest = rest.replace(ownerMatch[0], "").trim();
    }
    let due: string | null = null;
    const dueMatch = rest.match(/(\d{1,2}\/\d{1,2})/);
    if (dueMatch) due = dueMatch[1];
    return { text: rest.replace(/\s{2,}/g, " ").trim(), owner, due };
  });
}

export type ReportBuildInput = {
  lang: SourceLang; // 議事録の言語
  title: string; // lang の言語で解決済み
  startedAt: Date | null;
  endedAt: Date | null;
  participants: number; // 話者数(0=不明)
  recap: string; // Summarizer(lang)の出力
  actionItemsText: string; // Summarizer(lang)の action_items 出力
  decisions: ReportDecisionGroup[]; // アジェンダ名・項目テキストは lang で解決済み
  transcript: { speaker: string; ts: string; text: string }[]; // 主要発言の抜粋。音源言語のみ非空
};

export function buildReportData(input: ReportBuildInput): ReportData {
  return {
    title: input.title,
    date: formatDateRange(input.startedAt, input.endedAt),
    duration: durationText(input.startedAt, input.endedAt, input.lang),
    participants: participantsText(input.participants, input.lang),
    recap: input.recap.trim(),
    decisions: input.decisions.filter((g) => g.items.length > 0),
    actions: parseActionItems(input.actionItemsText),
    transcript: input.transcript,
  };
}
