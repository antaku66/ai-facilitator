import { NextResponse } from "next/server";
import { store } from "@/lib/meeting/store";
import { bus } from "@/lib/events/bus";

// POST /api/meetings/:id/live キャプチャ開始時に呼ばれ、statusをliveにする

export async function POST(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const meeting = store.getMeeting(id);
  if (!meeting) {
    return NextResponse.json({ error: "会議が見つかりません" }, { status: 404 });
  }
  if (meeting.status === "finalizing" || meeting.status === "completed") {
    return NextResponse.json(
      { error: "終了処理済みの会議はライブ開始できません" },
      { status: 409 },
    );
  }
  if (meeting.status === "created") {
    const updated = store.updateMeeting(id, {
      status: "live",
      startedAt: meeting.startedAt ?? new Date(),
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
  return NextResponse.json({ ok: true });
}
