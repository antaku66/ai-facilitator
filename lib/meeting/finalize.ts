import { bus } from "@/lib/events/bus";
import { transcribeFast } from "@/lib/zoom/scribe";
import { summarize, type SummarizerTask } from "@/lib/zoom/summarizer";
import { translate } from "@/lib/zoom/translator";
import {
  coLang,
  langCode,
  type ReportData,
  type ReportDecisionGroup,
  type SourceLang,
} from "@/lib/types";
import { selectKeyUtterances } from "@/lib/llm/keyUtterances";
import { store } from "./store";
import { waitForLock } from "./locks";
import { buildReportData, formatMs } from "./report";
import { toAgendaDTO } from "./dto";

// 会議終了処理(最終議事録の生成)。
// 1. status CAS(created|live → finalizing)で二重実行を防止
// 2. メモリ上のライブチャンク連結 or アップロード音声 → Scribe Fast + diarization
//    (不可なら話者なしへフォールバック)
// 3. Summarizerで recap / action items、LLMで主要発言を抽出(パーツ失敗は空で継続)
// 4. 音源言語版 + 併記言語版(source=jaのときEnglish)の構造化議事録を生成
// 5. completed。既にcompletedなら再生成せず既存を返す(二重課金防止)
// 6. 音声はメモリから解放(「会議終了時に破棄」)

export class FinalizeError extends Error {
  constructor(
    public statusCode: number,
    message: string,
  ) {
    super(message);
  }
}

export async function finalizeMeeting(
  meetingId: string,
): Promise<{ finalReport: string; finalReportCo: string | null }> {
  const existing = store.getMeeting(meetingId);
  if (!existing) throw new FinalizeError(404, "会議が見つかりません");
  if (existing.status === "completed" && existing.finalReport) {
    return {
      finalReport: existing.finalReport,
      finalReportCo: existing.finalReportCo,
    };
  }

  const endedAt = existing.endedAt ?? new Date();
  const startedAtIso = existing.startedAt?.toISOString() ?? null;
  // CAS前に控える(beginFinalizeで status/endedAt が書き換わるため。失敗時に両方戻す)
  const prevStatus = existing.status;
  const prevEndedAt = existing.endedAt;

  const began = store.beginFinalize(meetingId, endedAt);
  if (!began) {
    throw new FinalizeError(409, "finalize処理が既に実行中です");
  }

  bus.publish(meetingId, {
    type: "meeting_status_changed",
    payload: {
      status: "finalizing",
      startedAt: startedAtIso,
      endedAt: endedAt.toISOString(),
    },
  });

  // finalizing遷移後に新規分析はstatusチェックで弾かれるが、LLM往復中の分析が
  // 残っていることがある。その完了を待ってから状態を読むことで、
  // (a) 進行中分析の決定候補/未決事項を議事録に取り込み、
  // (b) completed後に提案やagenda_stateが後追いで書き込まれる不整合を防ぐ。
  await waitForLock(`analysis:${meetingId}`);

  try {
    return await runFinalize(meetingId);
  } catch (err) {
    // 失敗時はstatus/endedAtを元に戻して再実行可能にする(日本語議事録は常に守る方針のため、
    // ここに来るのは文字起こし不能などの致命的ケースのみ)。endedAtを戻さないと
    // 「開催中なのに終了時刻あり」の不整合が残る。
    store.updateMeeting(meetingId, { status: prevStatus, endedAt: prevEndedAt });
    bus.publish(meetingId, {
      type: "meeting_status_changed",
      payload: {
        status: prevStatus,
        startedAt: startedAtIso,
        endedAt: prevEndedAt?.toISOString() ?? null,
      },
    });
    throw err;
  }
}

async function runFinalize(
  meetingId: string,
): Promise<{ finalReport: string; finalReportCo: string | null }> {
  const meeting = store.getMeeting(meetingId);
  if (!meeting) throw new FinalizeError(404, "会議が見つかりません");
  const agendas = store.getAgendas(meetingId);

  const sourceLang = (meeting.sourceLang === "en" ? "en" : "ja") as SourceLang;
  const sourceCode = sourceLang === "ja" ? "ja-JP" : "en-US";

  // 1. 音源の決定(メモリ上のライブチャンク連結を優先、なければアップロード音声)
  const audio = store.getAudio(meetingId);

  // 2. 話者付き再文字起こし
  const finalSegments: {
    speaker: string | null;
    startMs: number;
    endMs: number;
    text: string;
  }[] = [];
  if (audio) {
    let result = null;
    try {
      result = await transcribeFast({
        audio: audio.buffer,
        filename: audio.filename,
        meetingId,
        sourceLang,
        diarization: true,
        service: "scribe_final",
      });
    } catch {
      // diarizationがプランで使えない場合等は話者なしで再試行
      try {
        result = await transcribeFast({
          audio: audio.buffer,
          filename: audio.filename,
          meetingId,
          sourceLang,
          diarization: false,
          service: "scribe_final",
        });
      } catch {
        result = null;
      }
    }
    if (result) {
      // 最終transcriptはレポート生成にのみ使う。ストアの segments には積まない
      // (finalは時間軸の起点が0でliveと異なり、混在させると全状態取得/resyncで
      //  字幕が重複・交錯するため。ライブ字幕はliveセグメントのまま残す)。
      for (const seg of result.segments) {
        if (!seg.text.trim()) continue;
        finalSegments.push({
          speaker: seg.speaker ?? null,
          startMs: Math.round(seg.start * 1000),
          endMs: Math.round(seg.end * 1000),
          text: seg.text,
        });
      }
    }
  }

  // 最終transcriptが得られなければliveセグメントで代替
  const transcript =
    finalSegments.length > 0
      ? finalSegments
      : store.liveSegmentsDone(meetingId).map((r) => ({
          speaker: r.speaker,
          startMs: r.startMs,
          endMs: r.endMs,
          text: r.text,
        }));

  if (transcript.length === 0) {
    throw new FinalizeError(
      400,
      "文字起こし結果がありません。音声をキャプチャしてから会議を終了してください",
    );
  }

  const transcriptText = transcript
    .map((r) => (r.speaker ? `${r.speaker}: ${r.text}` : r.text))
    .join("\n");

  // 3. Summarizer(recap / action_items。config.language で言語別に直接生成する。
  //    翻訳の再翻訳はしない = v3 §3.3。パーツ失敗は空文字で継続)
  const summarizePart = async (
    task: SummarizerTask,
    language: string,
  ): Promise<string> => {
    try {
      return await summarize(
        task,
        transcriptText,
        `${meetingId}:final:${language}:${task}`,
        meetingId,
        language,
      );
    } catch {
      return "";
    }
  };

  // 話者数(diarizationが付いた最終transcriptから推定。なければ0=不明)
  const participants = new Set(
    finalSegments.map((s) => s.speaker).filter((sp): sp is string => !!sp),
  ).size;

  const agendaDtos = agendas.map((a) => toAgendaDTO(a));

  // 発言録は全文ではなく主要な発言(決定・依頼・重要論点など)だけをLLMで抽出して載せる。
  // 抽出に失敗した場合は発言録なしで継続する(recap/決定事項/アクションで内容は担保される)。
  const keyIndices = await selectKeyUtterances(
    transcript.map((t) => ({ speaker: t.speaker, text: t.text })),
    meetingId,
  );
  const keyTranscript = (keyIndices ?? []).map((i) => transcript[i]);

  // 音源言語版(主要発言の抜粋つき)
  const decisionsSource: ReportDecisionGroup[] = agendaDtos.map((a) => ({
    agenda: a.title,
    items: [
      ...a.state.decisionCandidates.map((d) => ({ text: d.text, open: false })),
      ...a.state.openQuestions.map((q) => ({ text: q.text, open: true })),
    ],
  }));
  const reportSource: ReportData = buildReportData({
    lang: sourceLang,
    title: meeting.title,
    startedAt: meeting.startedAt,
    endedAt: meeting.endedAt ?? new Date(),
    participants,
    recap: await summarizePart("recap", sourceCode),
    actionItemsText: await summarizePart("action_items", sourceCode),
    decisions: decisionsSource,
    transcript: keyTranscript.map((t) => ({
      speaker: t.speaker ?? "",
      ts: formatMs(t.startMs),
      text: t.text,
    })),
  });
  const finalReport = JSON.stringify(reportSource);

  // 併記言語版(相手言語=音源でない方。source=ja→en / source=en→ja)。
  // recap/actions は Summarizer(相手言語)で直接生成、決定/未決は分析で蓄積した textCo を使う。
  // 主要発言の抜粋は音源言語のみ提供するため空(モーダルで注記表示)。
  const co = coLang(sourceLang);
  const coCode = langCode(co);
  const titleCo = await translate({
    text: meeting.title,
    source: sourceLang,
    target: co,
    referenceId: `${meetingId}:report:title`,
    meetingId,
  }).catch(() => meeting.title);
  const decisionsCo: ReportDecisionGroup[] = await Promise.all(
    agendaDtos.map(async (a) => ({
      agenda: await translate({
        text: a.title,
        source: sourceLang,
        target: co,
        referenceId: `${meetingId}:report:ag:${a.id}`,
        meetingId,
      }).catch(() => a.title),
      items: [
        ...a.state.decisionCandidates.map((d) => ({
          text: d.textCo ?? d.text,
          open: false,
        })),
        ...a.state.openQuestions.map((q) => ({
          text: q.textCo ?? q.text,
          open: true,
        })),
      ],
    })),
  );
  const reportCo: ReportData = buildReportData({
    lang: co,
    title: titleCo,
    startedAt: meeting.startedAt,
    endedAt: meeting.endedAt ?? new Date(),
    participants,
    recap: await summarizePart("recap", coCode),
    actionItemsText: await summarizePart("action_items", coCode),
    decisions: decisionsCo,
    transcript: [],
  });
  const finalReportCo: string = JSON.stringify(reportCo);

  // 6. 保存してcompleted。音声はもう不要なのでメモリから解放する(会議終了時に破棄)
  const completed = store.updateMeeting(meetingId, {
    finalReport,
    finalReportCo,
    status: "completed",
  });
  store.clearAudio(meetingId);
  bus.publish(meetingId, {
    type: "meeting_status_changed",
    payload: {
      status: "completed",
      startedAt: completed?.startedAt?.toISOString() ?? null,
      endedAt: completed?.endedAt?.toISOString() ?? null,
      finalReport,
      finalReportCo,
    },
  });

  return { finalReport, finalReportCo };
}
