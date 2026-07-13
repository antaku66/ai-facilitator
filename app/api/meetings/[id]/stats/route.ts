import { NextResponse } from "next/server";
import { store } from "@/lib/meeting/store";

// GET /api/meetings/:id/stats
// ApiCallLog(メモリ保持)の集計(レイテンシ・使用量・エラー率)。記事の検証データ源。

export const dynamic = "force-dynamic";

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  if (!store.getMeeting(id)) {
    return NextResponse.json({ error: "会議が見つかりません" }, { status: 404 });
  }

  type Agg = {
    service: string;
    calls: number;
    okCalls: number;
    failedCalls: number;
    latencySum: number;
    minLatencyMs: number | null;
    maxLatencyMs: number | null;
    totalInputUnits: number;
    totalOutputUnits: number;
  };
  const services = new Map<string, Agg>();

  for (const log of store.listApiLogs(id)) {
    let entry = services.get(log.service);
    if (!entry) {
      entry = {
        service: log.service,
        calls: 0,
        okCalls: 0,
        failedCalls: 0,
        latencySum: 0,
        minLatencyMs: null,
        maxLatencyMs: null,
        totalInputUnits: 0,
        totalOutputUnits: 0,
      };
      services.set(log.service, entry);
    }
    entry.calls += 1;
    if (log.ok) entry.okCalls += 1;
    else entry.failedCalls += 1;
    entry.latencySum += log.latencyMs;
    entry.minLatencyMs =
      entry.minLatencyMs === null
        ? log.latencyMs
        : Math.min(entry.minLatencyMs, log.latencyMs);
    entry.maxLatencyMs =
      entry.maxLatencyMs === null
        ? log.latencyMs
        : Math.max(entry.maxLatencyMs, log.latencyMs);
    entry.totalInputUnits += log.inputBytes ?? 0;
    entry.totalOutputUnits += log.outputChars ?? 0;
  }

  return NextResponse.json({
    meetingId: id,
    services: [...services.values()]
      .map((e) => ({
        service: e.service,
        calls: e.calls,
        okCalls: e.okCalls,
        failedCalls: e.failedCalls,
        avgLatencyMs:
          e.calls > 0 ? Math.round((e.latencySum / e.calls) * 10) / 10 : null,
        minLatencyMs: e.minLatencyMs,
        maxLatencyMs: e.maxLatencyMs,
        totalInputUnits: e.totalInputUnits,
        totalOutputUnits: e.totalOutputUnits,
      }))
      .sort((a, b) => a.service.localeCompare(b.service)),
  });
}
