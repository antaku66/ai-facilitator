import { NextResponse } from "next/server";
import { store } from "@/lib/meeting/store";
import { processAudio } from "@/lib/meeting/pipeline";
import { maybeRunAnalysis } from "@/lib/meeting/analysis";

// POST /api/meetings/:id/audio-upload (開発/テスト用の音声ファイル取り込み。UI導線なし)
// multipart/form-data { audio: wav/mp3/m4a/mp4 }
// 処理: メモリ保持(ディスク非保存) → Scribe Fast → 保存/配信 → 直列翻訳 → LLM分析を1回実行

export const runtime = "nodejs";

const ALLOWED_EXT = ["wav", "mp3", "m4a", "mp4"];
const MAX_BYTES = 100 * 1024 * 1024; // Scribe Fast modeの上限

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
      { error: "audioフィールドに音声ファイルを指定してください" },
      { status: 400 },
    );
  }
  const ext = (file.name.split(".").pop() ?? "").toLowerCase();
  if (!ALLOWED_EXT.includes(ext)) {
    return NextResponse.json(
      { error: `対応形式は ${ALLOWED_EXT.join(" / ")} です` },
      { status: 400 },
    );
  }
  const buffer = Buffer.from(await file.arrayBuffer());
  if (buffer.length === 0 || buffer.length > MAX_BYTES) {
    return NextResponse.json(
      { error: "音声ファイルは1byte〜100MBの範囲で指定してください" },
      { status: 400 },
    );
  }

  // finalize時の再文字起こしに使うためメモリ保持する(ディスクには書かない)
  const filename = `${id}.${ext}`;
  store.setUploadAudio(id, buffer, filename);

  // 複数回アップロードに備え、既存live発話の末尾から時間を継続する
  const baseStartMs = store.maxLiveEndMs(id);

  const result = await processAudio({
    meetingId: id,
    audio: buffer,
    chunkId: `upload-${baseStartMs}`,
    baseStartMs,
    filename,
  });

  // 開発用途では分析を1回実行する(60秒スロットリングはスキップ)。
  // 分析失敗が取り込み成功のレスポンスを壊さないよう隔離する。
  try {
    await maybeRunAnalysis(id, { force: true });
  } catch {
    // 分析失敗は取り込みと独立(dev用途のため握りつぶす)
  }

  return NextResponse.json({
    ok: result.ok,
    segmentCount: result.segmentCount,
  });
}
