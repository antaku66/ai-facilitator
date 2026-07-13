import { NextResponse } from "next/server";
import { store } from "@/lib/meeting/store";

// POST /api/meetings/:id/reset
// 「新しい会議」: 現在の会議の記録をメモリから破棄する(履歴は残さない・復元不可)。
// 字幕・提案・議事録・APIログ・音声チャンクは全てメモリ上にのみ存在するため、
// ストアから会議を削除するだけで完全に破棄される(ディスクには何も残っていない)。
export async function POST(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  store.deleteMeeting(id);
  return NextResponse.json({ ok: true });
}
