import { encodeWav } from "./wav-encoder";
import { SilenceChunker, DEFAULT_VAD } from "./vad";

// Mode 2 ライブキャプチャ(ブラウザ内、追加依存なし):
// getDisplayMedia({audio:true}) でシステム音声(Zoomクライアントから聞こえる他参加者の声)、
// getUserMedia でマイク(自分の声)を取得し、16kHz AudioContextでミックス。
// AudioWorkletがPCM16化した音を chunkSeconds ごとにwav化してPOSTする。
// startMs/endMsは壁時計ではなく累積サンプル数÷16で計算する(ドリフトしない一貫タイムライン)。
//
// 取得(acquire)と開始(start)を分離している理由:
//   getDisplayMedia/getUserMedia は「一時的なユーザー操作(transient activation)」を要する。
//   会議作成などのネットワーク待ちを挟んでから呼ぶと activation が失効して共有ダイアログが
//   拒否されうるため、クリック直後にまず acquireCapture でストリームを取得し、
//   会議ID確定後に start(meetingId) でアップロードを開始する。

export type CaptureHandle = {
  stop: () => Promise<void>;
};

export type CaptureAcquisition = {
  // 会議ID確定後に AudioContext/worklet/アップロードを開始する。
  start: (meetingId: string) => Promise<CaptureHandle>;
  // 会議作成に失敗した等、開始せずに取得済みストリームを解放する。
  cancel: () => void;
};

const SAMPLE_RATE = 16000;
// pcm-recorder.js が postMessage する単位(0.2秒)。VADのフレーム粒度に一致させる。
const FRAME_SAMPLES = 3200;

// チャンク送信の再送間隔(指数バックオフ)。回数を使い切ったら諦めてonErrorで通知する。
const RETRY_DELAYS_MS = [1000, 2000, 4000];

// 音声ストリームの取得のみを行う(activationが必要なのはここ。クリック直後に呼ぶ)。
export async function acquireCapture(opts: {
  chunkSeconds: number;
  onError?: (message: string) => void;
  onStopped?: () => void;
}): Promise<CaptureAcquisition> {
  // opts.chunkSeconds は「強制分割の上限秒」。無音境界での可変長分割の天井として使う。
  const maxChunkSamples = Math.max(
    FRAME_SAMPLES,
    Math.round(opts.chunkSeconds * SAMPLE_RATE),
  );

  // 1. システム音声。Chromeはvideo:true必須(audio単独は拒否される)
  //    キャンセル/拒否時のDOMExceptionは英語のままUIに出るため日本語へ変換する(マイク側と対称)
  let display: MediaStream;
  try {
    display = await navigator.mediaDevices.getDisplayMedia({
      video: true,
      audio: true,
    });
  } catch {
    throw new Error(
      "画面共有の取得に失敗しました。共有ダイアログでキャンセルしたか、ブラウザの許可がありません。",
    );
  }
  if (display.getAudioTracks().length === 0) {
    display.getTracks().forEach((t) => t.stop());
    throw new Error(
      "システム音声が共有されていません。共有ダイアログで「画面全体」を選び「システム音声を共有」にチェックを入れてください。",
    );
  }

  // 2. マイク
  let mic: MediaStream;
  try {
    mic = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true },
    });
  } catch {
    display.getTracks().forEach((t) => t.stop());
    throw new Error(
      "マイクの取得に失敗しました。ブラウザのマイク許可を確認してください。",
    );
  }

  let launched = false;
  let cancelled = false;

  const stopStreams = () => {
    display.getTracks().forEach((t) => t.stop());
    mic.getTracks().forEach((t) => t.stop());
  };

  const cancel = () => {
    if (launched || cancelled) return;
    cancelled = true;
    stopStreams();
  };

  const start = async (meetingId: string): Promise<CaptureHandle> => {
    if (cancelled) throw new Error("キャプチャは既にキャンセルされています");
    launched = true;

    // 3. 16kHz AudioContext(Chromeが入力を16kHzへ自動リサンプルする)
    //    構築〜接続の途中で失敗しても、取得済みストリームとctxを必ず解放する(リーク防止)。
    let ctx: AudioContext | null = null;
    try {
      ctx = new AudioContext({ sampleRate: SAMPLE_RATE });
      // 会議作成などのネットワーク待ちの後に生成されるため、autoplayポリシーで
      // suspendedのまま始まることがある(その場合エラーなしで無音の録音になる)。
      // 明示的にresumeし、動かなければ失敗させて「録音を再開」導線に乗せる。
      await ctx.resume();
      if (ctx.state !== "running") {
        throw new Error(
          "音声処理を開始できませんでした。画面をクリックしてから「録音を再開」を押してください。",
        );
      }
      await ctx.audioWorklet.addModule("/worklet/pcm-recorder.js");
      const worklet = new AudioWorkletNode(ctx, "pcm-recorder", {
        numberOfInputs: 1,
        numberOfOutputs: 0,
        channelCount: 1,
        channelCountMode: "explicit", // monoへ強制ダウンミックス
      });
      // 2ソースを同一入力に接続すると自動加算ミックスされる。
      // ctx.destinationには接続しない(エコー/ハウリング防止)
      const displaySrc = ctx.createMediaStreamSource(display);
      const micSrc = ctx.createMediaStreamSource(mic);
      displaySrc.connect(worklet);
      micSrc.connect(worklet);

      const activeCtx = ctx;
      const pending: Int16Array[] = [];
      let pendingSamples = 0;
      let sentSamples = 0;
      let chunkId = 0;
      let stopping = false;
      // 送信中(未完了)のアップロードを追跡し、stop()で全て待ってから戻る。
      // これをしないと finalize が末尾チャンクの到着前に走り、議事録から末尾が欠落する。
      const inflight = new Set<Promise<void>>();

      // 無音境界で可変長に切るチャンカー(固定窓の代わり)。発話の切れ目で切り、
      // 途切れを防ぐ。上限(maxChunkSamples)に達したら最も静かな箇所で強制分割する。
      const chunker = new SilenceChunker(
        DEFAULT_VAD(SAMPLE_RATE, FRAME_SAMPLES, maxChunkSamples),
      );

      const drain = (count: number): Int16Array => {
        const out = new Int16Array(count);
        let filled = 0;
        while (filled < count && pending.length > 0) {
          const head = pending[0];
          const need = count - filled;
          if (head.length <= need) {
            out.set(head, filled);
            filled += head.length;
            pending.shift();
          } else {
            out.set(head.subarray(0, need), filled);
            pending[0] = head.subarray(need);
            filled += need;
          }
        }
        pendingSamples -= count;
        return out;
      };

      const upload = async (samples: Int16Array): Promise<void> => {
        const id = chunkId++;
        const startMs = Math.round((sentSamples / SAMPLE_RATE) * 1000);
        sentSamples += samples.length;
        const endMs = Math.round((sentSamples / SAMPLE_RATE) * 1000);

        const form = new FormData();
        form.append("audio", encodeWav(samples, SAMPLE_RATE), `chunk-${id}.wav`);
        form.append("chunkId", String(id));
        form.append("startMs", String(startMs));
        form.append("endMs", String(endMs));
        // 一時的な失敗(ネットワーク断/5xx/429)は指数バックオフで再送する。
        // 送信失敗した区間はライブ字幕にも最終議事録にも二度と現れないため、諦めが早いと
        // 記録が静かに欠落する。chunkIdはサーバー側で冪等予約されるので重複送信は安全。
        // それ以外の4xx(409=終了処理済み等)は再送しても成功しないため即断念する。
        // stop()はinflight経由でこの再送完了も待つ(末尾チャンクの取りこぼし防止)。
        for (let attempt = 0; ; attempt++) {
          let message: string;
          try {
            const res = await fetch(`/api/meetings/${meetingId}/audio-chunks`, {
              method: "POST",
              body: form,
            });
            if (res.ok) return;
            message = `チャンク${id}の送信に失敗しました (HTTP ${res.status})`;
            if (res.status < 500 && res.status !== 429) {
              opts.onError?.(message);
              return;
            }
          } catch {
            message = `チャンク${id}の送信に失敗しました(ネットワークエラー)`;
          }
          if (attempt >= RETRY_DELAYS_MS.length) {
            opts.onError?.(message);
            return;
          }
          await new Promise((r) => setTimeout(r, RETRY_DELAYS_MS[attempt]));
        }
      };

      // アップロードを発火しつつ inflight で追跡する。
      const dispatchUpload = (samples: Int16Array): void => {
        const p = upload(samples);
        inflight.add(p);
        void p.finally(() => inflight.delete(p));
      };

      worklet.port.onmessage = (e: MessageEvent<Int16Array>) => {
        if (stopping) return;
        pending.push(e.data);
        pendingSamples += e.data.length;
        // 無音境界(または上限到達)で切るべきサンプル数を得る。0=まだ切らない。
        // 返り値はフレーム倍数なので pending は常にフレーム境界を保ち、連続・非重複が崩れない。
        const cut = chunker.push(e.data);
        if (cut > 0) {
          // 前のPOST完了を待たずに送る(直列化しない)。完了は inflight で追跡。
          dispatchUpload(drain(cut));
        }
      };

      const stop = async (): Promise<void> => {
        if (stopping) return;
        stopping = true;
        // 端数チャンクをflushしてから停止
        if (pendingSamples > 0) {
          dispatchUpload(drain(pendingSamples));
        }
        // 送信中の全チャンクの完了を待つ(末尾欠落防止)。
        await Promise.allSettled([...inflight]);
        try {
          displaySrc.disconnect();
          micSrc.disconnect();
          worklet.disconnect();
        } catch {
          // すでに切断済み
        }
        display.getTracks().forEach((t) => t.stop());
        mic.getTracks().forEach((t) => t.stop());
        await activeCtx.close().catch(() => {});
        opts.onStopped?.();
      };

      // ブラウザの「共有を停止」ボタンで終了された場合もハンドリングする
      for (const track of [
        ...display.getVideoTracks(),
        ...display.getAudioTracks(),
      ]) {
        track.addEventListener("ended", () => {
          void stop();
        });
      }

      return { stop };
    } catch (err) {
      // 初期化失敗: マイク/画面共有が生きたまま残らないよう解放してから投げ直す
      stopStreams();
      if (ctx) await ctx.close().catch(() => {});
      throw err;
    }
  };

  return { start, cancel };
}
