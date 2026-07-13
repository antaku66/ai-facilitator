import { env } from "@/lib/env";
import { bus } from "@/lib/events/bus";
import { transcribeFast } from "@/lib/zoom/scribe";
import { translate } from "@/lib/zoom/translator";
import { coLang, langCode, type SourceLang } from "@/lib/types";
import { store } from "./store";
import { toSegmentDTO } from "./dto";

// Mode 1(アップロード) / Mode 2(ライブチャンク)共通の音声処理パイプライン:
// Scribe文字起こし → セグメント保存 → transcript_added配信 → 直列翻訳 → transcript_translated配信
// 日本語表示を翻訳で遅らせないため、翻訳は保存・配信の後に行う。

export async function retryOnce<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch {
    return await fn();
  }
}

export async function processAudio(opts: {
  meetingId: string;
  audio: Buffer;
  chunkId: string;
  baseStartMs: number;
  filename: string;
}): Promise<{ ok: boolean; segmentCount: number }> {
  const { meetingId, chunkId, baseStartMs } = opts;

  // 音源言語(会議中は固定)。Scribe入力言語 + 併記翻訳の要否判定に使う。
  const meeting = store.getMeeting(meetingId);
  const sourceLang = (meeting?.sourceLang === "en" ? "en" : "ja") as SourceLang;

  // 1. Scribe Fast mode(失敗時1リトライ。それでも失敗なら欠落マークを保存して継続)
  let result;
  try {
    result = await retryOnce(() =>
      transcribeFast({
        audio: opts.audio,
        filename: opts.filename,
        meetingId,
        sourceLang,
      }),
    );
  } catch {
    const failed = store.addSegment({
      meetingId,
      chunkId,
      source: "live",
      startMs: baseStartMs,
      endMs: baseStartMs,
      text: "",
      status: "failed",
    });
    bus.publish(meetingId, {
      type: "transcript_added",
      payload: toSegmentDTO(failed),
    });
    return { ok: false, segmentCount: 0 };
  }

  // 2. セグメント保存 + 配信(日本語を先に届ける)
  const saved = [];
  for (const seg of result.segments) {
    if (!seg.text.trim()) continue;
    const row = store.addSegment({
      meetingId,
      chunkId,
      source: "live",
      speaker: seg.speaker ?? null,
      startMs: baseStartMs + Math.round(seg.start * 1000),
      endMs: baseStartMs + Math.round(seg.end * 1000),
      text: seg.text,
    });
    saved.push(row);
    bus.publish(meetingId, {
      type: "transcript_added",
      payload: toSegmentDTO(row),
    });
  }

  // 3. セグメント単位で source→相手言語 同期翻訳(直列ループ。並列で投げない)。
  //    相手言語 = 音源でない方(ja→en / en→ja)。いずれも片側英語で Translator 制約を満たす。
  //    表示ON/OFFはクライアントの display 設定で切り替えるため、ここでは常に生成する。
  //    失敗時は1リトライ、それでも失敗なら textCo=null のまま継続(原文のみ表示)。
  if (env.liveTranslation()) {
    const target = coLang(sourceLang);
    const code = langCode(target);
    for (const row of saved) {
      try {
        const tr = await retryOnce(() =>
          translate({
            text: row.text,
            source: sourceLang,
            target,
            referenceId: `${meetingId}:${row.id}`,
            meetingId,
          }),
        );
        store.updateSegmentTextCo(row.id, tr);
        bus.publish(meetingId, {
          type: "transcript_translated",
          payload: { segmentId: row.id, language: code, text: tr },
        });
      } catch {
        // 翻訳失敗で字幕パイプラインを止めない。
        // ただし失敗を通知して、クライアントの「翻訳中…」表示を確定的に解除する
        // (これがないと textCo 未達のまま pending 行が残り続ける)。
        bus.publish(meetingId, {
          type: "transcript_translated",
          payload: { segmentId: row.id, language: code, text: "", failed: true },
        });
      }
    }
  }

  return { ok: true, segmentCount: saved.length };
}
