import { env } from "@/lib/env";
import { withApiLog } from "@/lib/api-log";
import { fetchWithTimeout, TIMEOUT_MS } from "@/lib/http";
import { getZoomToken } from "./auth";

// Zoom Scribe API (Fast mode / 同期)
// POST https://api.zoom.us/v2/aiservices/scribe/transcribe
// 音声はmultipart/form-dataで直接アップロードする(上限100MB / 2時間)。
// finalize時は diarization: true で話者分離付きの再文字起こしを行う。

export type ScribeSegment = {
  start: number; // 秒
  end: number; // 秒
  text: string;
  speaker?: string;
};

export type ScribeResult = {
  text: string;
  segments: ScribeSegment[];
  durationSec?: number;
};

const SCRIBE_URL = "https://api.zoom.us/v2/aiservices/scribe/transcribe";

type ScribeResponse = {
  request_id?: string;
  duration_sec?: number;
  result?: {
    text_display?: string;
    text_lexical?: string;
    segments?: { start: number; end: number; text: string; speaker?: string }[];
  };
};

// 音源言語(ja|en)→ Scribe の config.language(BCP-47)。
const SCRIBE_LANG: Record<string, string> = { ja: "ja-JP", en: "en-US" };

export async function transcribeFast(opts: {
  audio: Buffer;
  filename: string;
  meetingId: string | null;
  sourceLang?: "ja" | "en"; // 音源言語(既定 ja)
  diarization?: boolean;
  service?: "scribe_fast" | "scribe_final";
}): Promise<ScribeResult> {
  if (env.zoomMock()) {
    return mockTranscribe(opts.audio, opts.diarization ?? false, opts.sourceLang ?? "ja");
  }

  const language = SCRIBE_LANG[opts.sourceLang ?? "ja"] ?? "ja-JP";
  return withApiLog(
    opts.service ?? "scribe_fast",
    opts.meetingId,
    async () => {
      const token = await getZoomToken();
      const form = new FormData();
      form.append("file", new Blob([new Uint8Array(opts.audio)]), opts.filename);
      form.append(
        "config",
        JSON.stringify({
          language,
          timestamps: true,
          ...(opts.diarization ? { diarization: true } : {}),
        }),
      );
      const res = await fetchWithTimeout(
        SCRIBE_URL,
        {
          method: "POST",
          headers: { Authorization: `Bearer ${token}` },
          body: form,
        },
        // finalは全量再文字起こしのため長め(ライブチャンクは数十秒なので既定で足りる)
        opts.service === "scribe_final" ? TIMEOUT_MS.scribeFinal : TIMEOUT_MS.scribeFast,
      );
      if (!res.ok) {
        throw new Error(`Scribe APIエラー: ${res.status} ${await res.text()}`);
      }
      return parseScribeResponse((await res.json()) as ScribeResponse);
    },
    (r) => ({ outputChars: r.text.length }),
    opts.audio.length,
  );
}

function parseScribeResponse(json: ScribeResponse): ScribeResult {
  const segments: ScribeSegment[] = (json.result?.segments ?? []).map((s) => ({
    start: s.start,
    end: s.end,
    text: s.text,
    speaker: s.speaker,
  }));
  const text =
    json.result?.text_display ?? segments.map((s) => s.text).join(" ");
  if (segments.length === 0 && text) {
    // timestamps無しレスポンスへの防御: 全体を1セグメント扱いにする
    segments.push({ start: 0, end: json.duration_sec ?? 0, text });
  }
  return { text, segments, durationSec: json.duration_sec };
}

// ---- モック(ZOOM_MOCK=on。APIキーなしで全配管を検証するためのフィクスチャ) ----

const MOCK_SENTENCES: Record<"ja" | "en", string[]> = {
  ja: [
    "認証方式についてですが、OAuthで進めるのが現実的だと思います。",
    "SAML対応が必要な顧客がいるか、営業に確認したほうがよさそうです。",
    "リリース日は今月末を目標にしたいと考えています。",
    "QAのリソースが足りるかが少し心配ですね。",
    "担当は佐藤さんにお願いする方向でどうでしょうか。",
    "その前にステージング環境の整備が必要だと思います。",
    "そういえば先週の障害の件、原因はわかりましたか。",
    "ドキュメントの英語化も忘れずにやりたいですね。",
    "では認証方式はOAuthで一旦確定として、次に進みましょう。",
    "リリース日は7月31日で仮決めにします。",
  ],
  en: [
    "About the authentication method, I think going with OAuth is the realistic choice.",
    "We should ask sales whether any customers require SAML support.",
    "I'd like to target the end of this month for the release date.",
    "I'm a bit worried about whether we have enough QA resources.",
    "How about asking Sato to take ownership of this?",
    "Before that, we need to get the staging environment ready.",
    "By the way, did we figure out the cause of last week's incident?",
    "Let's not forget to translate the documentation into English too.",
    "So let's tentatively settle on OAuth and move on to the next topic.",
    "Let's pencil in July 31 as the release date.",
  ],
};

const gm = globalThis as unknown as { __mockScribeCursor?: number };

function mockTranscribe(
  audio: Buffer,
  diarization: boolean,
  sourceLang: "ja" | "en",
): ScribeResult {
  const sentences = MOCK_SENTENCES[sourceLang];
  // 16kHz/mono/PCM16 wav想定でおおよその音声長を推定(非wavでも動くよう下限を設ける)
  const durationSec = Math.max(5, Math.round((audio.length - 44) / 32000));
  const count = Math.max(1, Math.min(Math.round(durationSec / 6), 12));
  const segments: ScribeSegment[] = [];
  let cursor = gm.__mockScribeCursor ?? 0;
  const step = durationSec / count;
  for (let i = 0; i < count; i++) {
    segments.push({
      start: Math.round(i * step * 10) / 10,
      end: Math.round((i + 1) * step * 10) / 10,
      text: sentences[cursor % sentences.length],
      speaker: diarization ? `speaker_${(cursor % 2) + 1}` : undefined,
    });
    cursor++;
  }
  gm.__mockScribeCursor = cursor;
  return {
    text: segments.map((s) => s.text).join(" "),
    segments,
    durationSec,
  };
}
