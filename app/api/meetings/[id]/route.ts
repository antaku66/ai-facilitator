import { NextResponse } from "next/server";
import { getMeetingState } from "@/lib/meeting/state";

export const dynamic = "force-dynamic";

// GET /api/meetings/:id 全状態の取得(リロード復元・resync用)
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const state = await getMeetingState(id);
  if (!state) {
    return NextResponse.json({ error: "会議が見つかりません" }, { status: 404 });
  }
  return NextResponse.json(state);
}
