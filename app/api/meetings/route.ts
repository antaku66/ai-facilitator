import { type NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { store } from "@/lib/meeting/store";

// POST /api/meetings 会議作成(アジェンダ+初期AgendaState込み)

const createMeetingSchema = z.object({
  title: z.string().min(1).max(200),
  // v3で目的入力欄は廃止。後方互換のため受理するが任意
  goal: z.string().max(2000).default(""),
  // 音源(原文)言語。setupで選択し会議中はロック
  sourceLang: z.enum(["ja", "en"]).default("ja"),
  agendas: z
    .array(
      z.object({
        title: z.string().min(1).max(200),
        goal: z.string().max(2000).default(""),
        plannedMinutes: z
          .number()
          .int()
          .positive()
          .max(600)
          .nullish(),
        requiredDecisions: z.array(z.string().min(1).max(200)).default([]),
      }),
    )
    .min(1)
    .max(20),
});

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const parsed = createMeetingSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "入力が不正です", details: parsed.error.flatten() },
      { status: 400 },
    );
  }
  const { title, goal, sourceLang, agendas } = parsed.data;

  const meeting = store.createMeeting({
    title,
    goal,
    sourceLang,
    agendas: agendas.map((a) => ({
      title: a.title,
      goal: a.goal,
      plannedMinutes: a.plannedMinutes ?? null,
      requiredDecisions: a.requiredDecisions,
    })),
  });

  return NextResponse.json({ id: meeting.id }, { status: 201 });
}
