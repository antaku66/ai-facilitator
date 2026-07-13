import { NextResponse } from "next/server";
import { FinalizeError, finalizeMeeting } from "@/lib/meeting/finalize";
import { runExclusive } from "@/lib/meeting/locks";

// POST /api/meetings/:id/finalize 会議終了(最終議事録の日英生成)

export const runtime = "nodejs";
export const maxDuration = 300; // 連結音声の再文字起こし+翻訳で時間がかかる

export async function POST(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  try {
    const result = await runExclusive(`finalize:${id}`, () =>
      finalizeMeeting(id),
    );
    if (result === null) {
      return NextResponse.json(
        { error: "finalize処理が既に実行中です" },
        { status: 409 },
      );
    }
    return NextResponse.json(result);
  } catch (err) {
    if (err instanceof FinalizeError) {
      return NextResponse.json(
        { error: err.message },
        { status: err.statusCode },
      );
    }
    console.error("finalize failed:", err);
    return NextResponse.json(
      { error: "finalize処理に失敗しました。ログを確認してください" },
      { status: 500 },
    );
  }
}
