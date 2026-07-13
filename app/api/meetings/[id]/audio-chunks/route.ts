import { NextResponse } from "next/server";
import { z } from "zod";
import { store } from "@/lib/meeting/store";
import { bus } from "@/lib/events/bus";
import { isRiffWav } from "@/lib/audio/wav";
import { processAudio } from "@/lib/meeting/pipeline";
import { maybeRunAnalysis } from "@/lib/meeting/analysis";

// POST /api/meetings/:id/audio-chunks (ライブキャプチャのwavチャンク受信)
// multipart/form-data { audio: wav(PCM16/16kHz/mono), chunkId, startMs, endMs }
// 処理: メモリ保持(ディスク非保存) → Scribe Fast → 保存/配信 → 直列翻訳 → 条件を満たせば分析

export const runtime = "nodejs";

// ライブチャンクの上限。既定10秒/16kHz/mono/PCM16 は約320KB。
// 長め(CHUNK_SECONDS最大60秒)や多少のブレを見込んでも25MBあれば十分で、
// これを超えるボディは全量メモリ展開・保持する前に弾く(メモリ枯渇/DoS防止)。
const MAX_CHUNK_BYTES = 25 * 1024 * 1024;

const metaSchema = z.object({
  chunkId: z.coerce.number().int().min(0).max(1_000_000),
  startMs: z.coerce.number().int().min(0),
  endMs: z.coerce.number().int().min(0),
});

export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const meeting = store.getMeeting(id);
  if (!meeting) {
    return NextResponse.json({ error: "会議が見つかりません" }, { status: 404 });
  }
  if (meeting.status === "finalizing" || meeting.status === "completed") {
    return NextResponse.json(
      { error: "終了処理済みの会議には音声を追加できません" },
      { status: 409 },
    );
  }

  const form = await req.formData().catch(() => null);
  const file = form?.get("audio");
  if (!(file instanceof File)) {
    return NextResponse.json(
      { error: "audioフィールドにwavチャンクを指定してください" },
      { status: 400 },
    );
  }
  const meta = metaSchema.safeParse({
    chunkId: form?.get("chunkId"),
    startMs: form?.get("startMs"),
    endMs: form?.get("endMs"),
  });
  if (!meta.success) {
    return NextResponse.json(
      { error: "chunkId / startMs / endMs が不正です" },
      { status: 400 },
    );
  }
  const { chunkId, startMs } = meta.data;

  // サイズ上限: 全量をメモリに展開・保持する前にFile.sizeで弾く
  if (file.size > MAX_CHUNK_BYTES) {
    return NextResponse.json(
      { error: "チャンクが大きすぎます(上限25MB)" },
      { status: 413 },
    );
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  if (buffer.length === 0 || buffer.length > MAX_CHUNK_BYTES) {
    return NextResponse.json(
      { error: "チャンクサイズが不正です(1byte〜25MB)" },
      { status: 413 },
    );
  }
  if (!isRiffWav(buffer)) {
    return NextResponse.json(
      { error: "wav形式(PCM16/16kHz/mono)のチャンクを送信してください" },
      { status: 400 },
    );
  }

  // formData/arrayBufferのawait中にfinalizeが始まった可能性があるため、保持する前に
  // statusを再チェックする(finalizeのgetAudioスナップショットに含まれないチャンクを
  // ストアへ積んで食い違いを残さない)。
  const current = store.getMeeting(id);
  if (
    !current ||
    current.status === "finalizing" ||
    current.status === "completed"
  ) {
    return NextResponse.json(
      { error: "終了処理済みの会議には音声を追加できません" },
      { status: 409 },
    );
  }

  // 冪等性(原子的): 同一chunkIdの再送/同時POSTはScribe/Translatorを再実行しない(二重課金防止)。
  // segment有無ではなく予約集合で判定するため、同時POSTでも片方だけが通る。
  if (!store.reserveLiveChunk(id, chunkId)) {
    return NextResponse.json({ ok: true, duplicate: true });
  }

  // finalize時の連結用にチャンクをメモリ保持する(ディスクには書かない)
  store.addAudioChunk(id, chunkId, buffer);

  // live APIを経ずに直接チャンクが届いた場合もliveへ遷移させる
  if (current.status === "created") {
    const updated = store.updateMeeting(id, {
      status: "live",
      startedAt: current.startedAt ?? new Date(),
    });
    bus.publish(id, {
      type: "meeting_status_changed",
      payload: {
        status: "live",
        startedAt: updated?.startedAt?.toISOString() ?? null,
        endedAt: null,
      },
    });
  }

  const result = await processAudio({
    meetingId: id,
    audio: buffer,
    chunkId: String(chunkId),
    baseStartMs: startMs,
    filename: `chunk-${String(chunkId).padStart(6, "0")}.wav`,
  });

  // 分析はリクエスト経路から切り離す(fire-and-forget)。
  // - LLM往復ぶんチャンク応答を待たせない(字幕パイプラインのスループット維持)
  // - 分析失敗が、文字起こし成功済みのチャンク応答を500に化けさせない
  // 結果はSSEで非同期配信されるため、ここで待つ必要はない。
  // (前回分析から60秒以上経過かつ新規発話がある場合のみ内部で実行)
  void maybeRunAnalysis(id).catch(() => {
    // 分析失敗はチャンク処理と独立。次周期で回復する。
  });

  return NextResponse.json({
    ok: result.ok,
    segmentCount: result.segmentCount,
  });
}
