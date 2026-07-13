import { env } from "@/lib/env";
import { bus } from "@/lib/events/bus";
import { runFacilitator } from "@/lib/llm/facilitator";
import { updateRollingSummary } from "@/lib/zoom/summarizer";
import { translate } from "@/lib/zoom/translator";
import { coLang, langCode, type FacilitatorInput, type SourceLang } from "@/lib/types";
import type { RecommendedAction } from "@/lib/llm/schema";
import { store } from "./store";
import { filterSuggestions, shouldAllowTimeWarning } from "./notification-policy";
import { runExclusive } from "./locks";
import { toSuggestionDTO } from "./dto";

// 分析ジョブ(リクエスト駆動)。audio-chunks / audio-upload処理の末尾から呼ばれる。
// 実行条件: 前回分析から60秒以上経過 かつ 新規発話がある(force=trueで60秒条件をスキップ)
// チャンクごとにLLMを呼ばないのは、コスト・レイテンシ・提案過多を防ぐため。

const THROTTLE_MS = 60_000;
const RECENT_WINDOW_MS = 180_000; // 直近3分をLLMに渡す
const DEDUPE_WINDOW_MS = 5 * 60_000;

export async function maybeRunAnalysis(
  meetingId: string,
  opts?: { force?: boolean },
): Promise<void> {
  // 実行中ならスキップ(ミューテックスでLLM多重実行を防ぐ)
  await runExclusive(`analysis:${meetingId}`, () =>
    runAnalysis(meetingId, opts?.force ?? false),
  );
}

async function runAnalysis(meetingId: string, force: boolean): Promise<void> {
  const meeting = store.getMeeting(meetingId);
  if (!meeting) return;
  if (meeting.status === "finalizing" || meeting.status === "completed") return;
  const agendas = store.getAgendas(meetingId);

  // 併記用の相手言語訳。ライブ翻訳ONのとき source→相手言語 で生成(失敗はnullで継続)。
  // 相手言語 = 音源でない方(ja→en / en→ja)。表示ON/OFFはクライアント側の設定で切替。
  const sourceLang = (meeting.sourceLang === "en" ? "en" : "ja") as SourceLang;
  const target = coLang(sourceLang);
  const wantCo = env.liveTranslation();
  const toCo = async (text: string, ref: string): Promise<string | null> => {
    if (!wantCo || !text.trim()) return null;
    try {
      return await translate({
        text,
        source: sourceLang,
        target,
        referenceId: `${meetingId}:${ref}`,
        meetingId,
      });
    } catch {
      return null;
    }
  };

  const prevAnalysisAt = meeting.lastAnalysisAt;
  if (
    !force &&
    prevAnalysisAt &&
    Date.now() - prevAnalysisAt.getTime() < THROTTLE_MS
  ) {
    return;
  }

  const newSegments = store.newLiveSegmentsDone(
    meetingId,
    prevAnalysisAt ?? new Date(0),
  );
  if (newSegments.length === 0) return;

  // 再突入の窓を閉じるため、lastAnalysisAtは分析開始時に更新する
  store.updateMeeting(meetingId, { lastAnalysisAt: new Date() });

  // 1. Summarizer fast modeでrollingSummaryを圧縮更新(失敗しても分析は続行)。
  //    要約は音源言語で生成する(source=en なら英語要約)。
  let rollingSummary = meeting.rollingSummary;
  try {
    rollingSummary = await updateRollingSummary({
      meetingId,
      prevSummary: meeting.rollingSummary,
      newTranscript: newSegments.map((s) => s.text).join("\n"),
      language: langCode(sourceLang),
    });
    // 併記用の相手言語訳もこの周期でインライン生成する(他項目=決定/未決と同じ扱い)。
    // 翻訳OFFのときは toCo が null を返す。
    const rollingSummaryCo = await toCo(rollingSummary ?? "", "rolling");
    store.updateMeeting(meetingId, { rollingSummary, rollingSummaryCo });
    bus.publish(meetingId, {
      type: "rolling_summary_updated",
      payload: { rollingSummary, rollingSummaryCo },
    });
  } catch {
    // rolling summary失敗はスキップ(前回値のままLLMへ)
  }

  // 2. facilitator contextを構築(直近3分のtranscript、agenda state、rollingSummary、経過時間)
  const recentAll = store.recentLiveSegmentsDone(meetingId, 40);
  const maxEndMs = recentAll.at(-1)?.endMs ?? 0;
  const recent = recentAll.filter((s) => s.startMs >= maxEndMs - RECENT_WINDOW_MS);

  const elapsedMinutes = meeting.startedAt
    ? Math.round((Date.now() - meeting.startedAt.getTime()) / 6000) / 10
    : Math.round(maxEndMs / 6000) / 10;

  // 前回判定のアクティブ議題。LLMへ「ここから進んだか」を明示するアンカーと、
  // 議題単位の経過時間(time_warningの基準)の算出に使う。
  const activeAgenda = agendas.find((a) => a.state?.status === "in_progress");
  const activeIndex = activeAgenda ? agendas.indexOf(activeAgenda) + 1 : 0;
  const agendaElapsedMinutes = activeAgenda?.state?.startedAt
    ? Math.round((Date.now() - activeAgenda.state.startedAt.getTime()) / 6000) / 10
    : null;

  const input: FacilitatorInput = {
    meetingGoal: meeting.goal,
    agendas: agendas.map((a, i) => ({
      index: i + 1,
      title: a.title,
      goal: a.goal,
      plannedMinutes: a.plannedMinutes ?? undefined,
      requiredDecisions: safeParseArray<string>(a.requiredDecisions ?? "[]"),
    })),
    agendaStates: agendas.map((a, i) => ({
      index: i + 1,
      status: a.state?.status ?? "not_started",
      decisionCandidates: safeParseArray(a.state?.decisionCandidates ?? "[]"),
      openQuestions: safeParseArray(a.state?.openQuestions ?? "[]"),
    })),
    rollingSummary: rollingSummary ?? "",
    // 常に音源言語の原文(text)を渡す。相手言語訳(textCo)はLLMに渡さない
    recentTranscript: recent.map((s) => ({
      speaker: s.speaker ?? undefined,
      startMs: s.startMs,
      endMs: s.endMs,
      text: s.text,
    })),
    elapsedMinutes,
    currentAgendaIndex: activeIndex,
    currentAgendaElapsedMinutes: agendaElapsedMinutes,
  };

  // 3-4. LLM分析 + スキーマ検証(失敗ならスキップして次周期に回復)。
  //      提案テキストは音源言語で生成する(source=en なら英語提案)。
  const output = await runFacilitator(input, meetingId, sourceLang);
  if (!output) return;

  // LLM往復中に会議が終了(削除/完了)していたら結果を破棄する。
  // finalizeは分析ロックの完了を待つため通常ここには来ないが、防御として残す。
  const current = store.getMeeting(meetingId);
  if (!current || current.status === "completed") return;

  // 5. agenda_states更新(現在の議題をin_progressに)
  //    LLMは1始まりindexで現在議題を指す。範囲外/0(不明)のときは、いま
  //    in_progressの議題を維持する(誤って議題1へ戻さない)。
  const idx = output.currentAgenda.agendaIndex;
  const currentAgenda =
    idx >= 1 && idx <= agendas.length
      ? agendas[idx - 1]
      : agendas.find((a) => a.state?.status === "in_progress");
  if (currentAgenda) {
    // resolved済みでもLLMが指した議題は常にin_progressへ戻す(再開放)。
    // 「resolvedは維持」にすると、話が戻った/一時的に誤判定した後に降格ループと
    // 組み合わさってin_progressが0件になり、アクティブ表示が二度と復活しない。
    const status = "in_progress";
    // 決定候補・未決事項に併記用の相手言語訳を付与する
    const decisionCandidates = await Promise.all(
      output.decisionCandidates.map(async (d, i) => ({
        ...d,
        textCo: await toCo(d.text, `dec:${currentAgenda.id}:${i}`),
      })),
    );
    const openQuestions = await Promise.all(
      output.openQuestions.map(async (q, i) => ({
        ...q,
        textCo: await toCo(q.text, `oq:${currentAgenda.id}:${i}`),
      })),
    );
    store.upsertAgendaState(currentAgenda.id, {
      status,
      decisionCandidates: JSON.stringify(decisionCandidates),
      openQuestions: JSON.stringify(openQuestions),
    });
    bus.publish(meetingId, {
      type: "agenda_state_updated",
      payload: {
        agendaId: currentAgenda.id,
        state: { status, decisionCandidates, openQuestions },
      },
    });

    // アクティブ(in_progress)は常に1件になるよう、他に残るin_progressを解決済みへ降格する。
    // これがないと議題が進んでも前のカードが光ったまま=「アクティブが切り替わらない」。
    // 決定候補・未決事項はその議題で積んだ内容なので保持する(statusだけ変える)。
    for (const a of agendas) {
      if (a.id === currentAgenda.id) continue;
      if (a.state?.status !== "in_progress") continue;
      const keptDecisions = safeParseArray(a.state?.decisionCandidates ?? "[]");
      const keptQuestions = safeParseArray(a.state?.openQuestions ?? "[]");
      store.upsertAgendaState(a.id, {
        status: "resolved",
        decisionCandidates: JSON.stringify(keptDecisions),
        openQuestions: JSON.stringify(keptQuestions),
      });
      bus.publish(meetingId, {
        type: "agenda_state_updated",
        payload: {
          agendaId: a.id,
          state: {
            status: "resolved",
            decisionCandidates: keptDecisions,
            openQuestions: keptQuestions,
          },
        },
      });
    }
  }

  // time_warningはLLM任せにせずサーバー側で時間の根拠を検算する(通算経過分と
  // 議題予定分の混同による早すぎる「次の議題へ」を落とす)。
  // この周期で議題が切り替わった場合は経過0分として扱う=切替直後の警告も落ちる。
  const allowTimeWarning = shouldAllowTimeWarning({
    agendaPlannedMinutes: currentAgenda?.plannedMinutes ?? null,
    agendaElapsedMinutes:
      currentAgenda && currentAgenda.id === activeAgenda?.id
        ? agendaElapsedMinutes
        : 0,
    totalPlannedMinutes: agendas.reduce(
      (sum, a) => sum + (a.plannedMinutes ?? 0),
      0,
    ),
    meetingElapsedMinutes: elapsedMinutes,
  });

  // driftAlertがtrueなのにdrift_alertアクションがない場合は補完する
  const actions: RecommendedAction[] = output.recommendedActions.filter(
    (a) => a.type !== "time_warning" || allowTimeWarning,
  );
  if (
    output.driftAlert.isDrifting &&
    !actions.some((a) => a.type === "drift_alert")
  ) {
    actions.push({
      type: "drift_alert",
      priority: "high",
      text: "議題から話が逸れているようです。アジェンダに戻しましょう。",
      reason: output.driftAlert.reason ?? "直近の発言がアジェンダと関連していません。",
      dedupeKey: "drift-alert",
      evidenceStartMs: recent.at(-1) ? [recent.at(-1)!.startMs] : [],
    });
  }

  // 6. notification policy適用 → ai_suggestions保存 → SSE配信
  const since = new Date(Date.now() - DEDUPE_WINDOW_MS);
  const recentKeys = store.recentDisplayedDedupeKeys(meetingId, since);
  const decisions = filterSuggestions(actions, new Set(recentKeys));
  for (const { action, display } of decisions) {
    // 非表示分(low/3件超過)は表示もdedupe参照もされず、保存すると毎周期積み増して
    // 無限に増えるだけなので保存しない(表示する提案だけを保存・配信する)。
    if (!display) continue;
    const textCo = await toCo(action.text, `sug:${action.dedupeKey}`);
    const suggestion = store.addSuggestion({
      meetingId,
      agendaId: currentAgenda?.id ?? null,
      type: action.type,
      priority: action.priority,
      text: action.text,
      textCo,
      reason: action.reason || null,
      dedupeKey: action.dedupeKey,
      evidenceTimestamps: JSON.stringify(action.evidenceStartMs),
      displayedAt: new Date(),
    });
    bus.publish(meetingId, {
      type: "suggestion_added",
      payload: toSuggestionDTO(suggestion),
    });
  }
}

function safeParseArray<T>(json: string): T[] {
  try {
    const v = JSON.parse(json);
    return Array.isArray(v) ? (v as T[]) : [];
  } catch {
    return [];
  }
}
