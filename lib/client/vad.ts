// ライブ音声チャンクの「無音境界での可変長分割」(VAD)。ブラウザ内・追加依存なし。
//
// 固定長(例:10秒)で機械的に切ると、単語・文が境界にまたがって分断され、
// ライブ文字起こしが途切れる。そこで発話の切れ目(無音)で切ることで分断を防ぐ。
//
// 純関数(rmsOfFrame / updateFloor / isSilent)と、その薄いステートフルなラッパ
// (SilenceChunker)に分離する。純関数はブラウザとNode(検証スクリプト)の両方から
// 使えるようにし、@/ エイリアスや外部importを持たないポータブルなモジュールにする。
//
// 前提: フレームは 16kHz / mono / PCM16 の Int16Array。長さは通常 frameSamples(3200=0.2秒)
// で一定(public/worklet/pcm-recorder.js が常にその単位で送る)。可変長でも動くが、
// 返す「切るサンプル数」は必ずフレーム境界に一致するため、呼び出し側の連続・非重複が保たれる。

export type VadParams = {
  sampleRate: number;
  frameSamples: number;
  minChunkSamples: number; // これ未満では切らない
  maxChunkSamples: number; // 到達で強制分割(遅延の上限)
  sustainedSilenceFrames: number; // 無音がこの連続数続いたら文末とみなす
  silenceMult: number; // 無音判定閾値 = noiseFloor * silenceMult
  absFloor: number; // 真の無音向けの絶対下限(安全弁)
  floorRise: number; // ノイズフロアの緩やかな上昇追随率(/frame)
  forceSearchFrames: number; // 強制分割時に最小RMSを探す末尾窓のフレーム数
};

// 既定パラメータ。sampleRate / frameSamples / maxChunkSamples は呼び出し側が与える。
// minChunkSamples は 5秒(Zoom Fast mode推奨下限)だが、maxを超えないようにクランプする。
export function DEFAULT_VAD(
  sampleRate: number,
  frameSamples: number,
  maxChunkSamples: number,
): VadParams {
  return {
    sampleRate,
    frameSamples,
    minChunkSamples: Math.min(5 * sampleRate, maxChunkSamples),
    maxChunkSamples,
    sustainedSilenceFrames: 3, // 0.6秒(frame=0.2秒想定)
    silenceMult: 1.8,
    absFloor: 0.005,
    floorRise: 1.0007,
    forceSearchFrames: 8, // 1.6秒
  };
}

// フレームのRMS(0..1に正規化)。PCM16 を 32768 で割って二乗平均平方根を取る。
export function rmsOfFrame(frame: Int16Array): number {
  if (frame.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < frame.length; i++) {
    const s = frame[i] / 32768;
    sum += s * s;
  }
  return Math.sqrt(sum / frame.length);
}

// ノイズフロアの更新。下降は即追従(静かな地の底を素早く掴む)、上昇は緩やか
// (背景音が鳴り続けても徐々に追随)。これにより絶対無音でなくても発話の谷を検出できる。
export function updateFloor(floor: number, rms: number, floorRise: number): number {
  return rms < floor ? rms : floor * floorRise;
}

// 無音判定。適応フロアの silenceMult 倍と絶対下限の大きい方を閾値にする。
export function isSilent(rms: number, floor: number, params: VadParams): boolean {
  return rms < Math.max(params.absFloor, floor * params.silenceMult);
}

// フレームを1つずつ受け取り、「今切るべきサンプル数(0=まだ切らない)」を返す。
// 1フレーム(0.2秒)で max を跨ぐことはないため、push の返り値は高々1回分の分割になる。
export class SilenceChunker {
  params: VadParams;
  floor = 1; // 正規化上限から開始し、最初の数フレームで地の底へ降りる
  silentRun = 0;
  frames: { len: number; rms: number }[] = [];
  pending = 0;

  constructor(params: VadParams) {
    this.params = params;
  }

  get pendingSamples(): number {
    return this.pending;
  }

  // 会議終了などで状態を初期化する(floorは背景学習を捨てないため保持する選択もあるが、
  // 通常は新しいキャプチャごとに新インスタンスを作るので単純に全リセットする)。
  reset(): void {
    this.floor = 1;
    this.silentRun = 0;
    this.frames = [];
    this.pending = 0;
  }

  push(frame: Int16Array): number {
    const rms = rmsOfFrame(frame);
    this.floor = updateFloor(this.floor, rms, this.params.floorRise);
    this.frames.push({ len: frame.length, rms });
    this.pending += frame.length;
    this.silentRun = isSilent(rms, this.floor, this.params)
      ? this.silentRun + 1
      : 0;

    // 無音分割: 下限を超え、かつ無音が十分続いたら発話の切れ目で切る(境界が無音区間に落ちる)。
    if (
      this.pending >= this.params.minChunkSamples &&
      this.silentRun >= this.params.sustainedSilenceFrames
    ) {
      const cut = this.pending;
      this.frames = [];
      this.pending = 0;
      this.silentRun = 0;
      return cut;
    }

    // 強制分割: 上限到達。末尾窓の中で最もRMSが低いフレームの直後で切り、単語切断を最小化する。
    if (this.pending >= this.params.maxChunkSamples) {
      const n = this.frames.length;
      const from = Math.max(0, n - this.params.forceSearchFrames);
      let minIdx = from;
      for (let i = from + 1; i < n; i++) {
        if (this.frames[i].rms < this.frames[minIdx].rms) minIdx = i;
      }
      let cut = 0;
      for (let i = 0; i <= minIdx; i++) cut += this.frames[i].len;
      this.frames = this.frames.slice(minIdx + 1);
      this.pending -= cut;
      this.silentRun = 0; // 繰り越し後は無音カウントをリセット
      return cut;
    }

    return 0;
  }
}
