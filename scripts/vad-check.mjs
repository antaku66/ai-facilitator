// VAD(無音境界での可変長分割)の検証スクリプト(キーレス・ファイル書き込みなし)。
// 使い方: node --experimental-strip-types scripts/vad-check.mjs [wavパス]
//   引数なし: 「発話3s→無音1s」を繰り返す合成PCMを生成して検証する。
//   引数あり: 指定WAV(16kHz/mono/PCM16)を読み込んで分割点を表示する。
//
// 検証内容:
//   1. 各分割点の直前フレームが無音側(閾値未満)に落ちている(=発話の途中で切っていない)
//   2. 分割チャンク長が [min, max] の範囲に収まっている
//   3. 間断ない発話(合成)では上限で強制分割され、末尾窓の最小RMS点で切れている

import { readFileSync } from "node:fs";
import { SilenceChunker, DEFAULT_VAD, rmsOfFrame, isSilent, updateFloor } from "../lib/client/vad.ts";
import { parseWavHeader } from "../lib/audio/wav.ts";

const SAMPLE_RATE = 16000;
const FRAME_SAMPLES = 3200; // 0.2秒
const MAX_CHUNK_SAMPLES = 15 * SAMPLE_RATE; // 既定の上限(CHUNK_SECONDS=15)

// ---- PCM生成/読み込み ----

// 「発話(サイン波)→無音」を交互に並べた合成PCM(Int16Array)を作る。
function synthPattern(segments) {
  const total = segments.reduce((n, s) => n + Math.round(s.sec * SAMPLE_RATE), 0);
  const out = new Int16Array(total);
  let o = 0;
  for (const seg of segments) {
    const n = Math.round(seg.sec * SAMPLE_RATE);
    for (let i = 0; i < n; i++) {
      const t = (o + i) / SAMPLE_RATE;
      const v = seg.freq > 0 ? Math.sin(2 * Math.PI * seg.freq * t) * seg.amp : 0;
      out[o + i] = Math.round(v * 0x7fff);
    }
    o += n;
  }
  return out;
}

function readWavPcm(path) {
  const buf = readFileSync(path);
  const info = parseWavHeader(buf);
  if (info.sampleRate !== SAMPLE_RATE || info.channels !== 1 || info.bitsPerSample !== 16) {
    throw new Error(
      `16kHz/mono/PCM16 のWAVが必要です(実際: ${info.sampleRate}Hz/${info.channels}ch/${info.bitsPerSample}bit)`,
    );
  }
  const dataLen = Math.min(info.dataLength, buf.length - info.dataOffset);
  const view = new Int16Array(dataLen >> 1);
  for (let i = 0; i < view.length; i++) view[i] = buf.readInt16LE(info.dataOffset + i * 2);
  return view;
}

// ---- チャンカーを流して分割点を記録 ----

function run(pcm, params) {
  const chunker = new SilenceChunker(params);
  const cuts = []; // { atSample, chunkSamples }
  let processed = 0; // chunker に投入済みサンプル数
  let lastCut = 0; // 直近の分割位置(サンプル)

  for (let off = 0; off + FRAME_SAMPLES <= pcm.length; off += FRAME_SAMPLES) {
    const frame = pcm.subarray(off, off + FRAME_SAMPLES);
    processed += FRAME_SAMPLES;
    const cut = chunker.push(frame);
    if (cut > 0) {
      lastCut += cut;
      cuts.push({ atSample: lastCut, chunkSamples: cut });
    }
  }
  return { cuts, processed, remaining: chunker.pendingSamples };
}

// 分割点直前 0.2秒のRMSを、同じ適応フロアで再計算して無音側かを判定する。
function rmsAt(pcm, sample) {
  const end = Math.min(sample, pcm.length);
  const start = Math.max(0, end - FRAME_SAMPLES);
  return rmsOfFrame(pcm.subarray(start, end));
}

function fmt(samples) {
  return `${(samples / SAMPLE_RATE).toFixed(2)}s(${samples})`;
}

// ---- 実行 ----

const wavPath = process.argv[2];
const params = DEFAULT_VAD(SAMPLE_RATE, FRAME_SAMPLES, MAX_CHUNK_SAMPLES);

let failures = 0;
const assert = (cond, msg) => {
  if (!cond) {
    failures++;
    console.error(`  ✗ ${msg}`);
  } else {
    console.log(`  ✓ ${msg}`);
  }
};

if (wavPath) {
  console.log(`[WAV] ${wavPath}`);
  const pcm = readWavPcm(wavPath);
  const { cuts, remaining } = run(pcm, params);
  console.log(`  総長 ${fmt(pcm.length)} / 分割 ${cuts.length} 個 / 残り ${fmt(remaining)}`);
  cuts.forEach((c, i) => console.log(`  #${i} @${fmt(c.atSample)} 長さ ${fmt(c.chunkSamples)}`));
} else {
  // ケースA: 発話4.5s→無音1s ×4 → 各無音境界で切れるはず(min=5s超で毎回切れる周期)。
  // 先頭は無音で始め、実会議同様にノイズフロアを即座に背景へ収束させる。
  console.log("[ケースA] 先頭無音→(発話4.5s→無音1s)×4(無音境界での分割を検証)");
  const speechSilence = [];
  speechSilence.push({ sec: 0.6, freq: 0, amp: 0 }); // 起動時の静寂(floorを背景へ)
  for (let i = 0; i < 4; i++) {
    speechSilence.push({ sec: 4.5, freq: 300, amp: 0.3 });
    speechSilence.push({ sec: 1, freq: 0, amp: 0 });
  }
  const patternA = synthPattern(speechSilence);
  const a = run(patternA, params);
  assert(a.cuts.length >= 3, `分割が複数発生した (${a.cuts.length}個)`);
  for (const c of a.cuts) {
    assert(
      c.chunkSamples >= params.minChunkSamples && c.chunkSamples <= params.maxChunkSamples,
      `チャンク長が[min,max]内: ${fmt(c.chunkSamples)}`,
    );
    // 分割直前0.2秒が無音側に落ちている(=発話の途中で切っていない)
    const r = rmsAt(patternA, c.atSample);
    assert(r < 0.02, `分割直前が無音側(RMS=${r.toFixed(4)}) @${fmt(c.atSample)}`);
  }

  // ケースB: 先頭無音→間断ない発話20s → 無音が来ないので上限(15s)で強制分割されるはず。
  console.log("[ケースB] 先頭無音→20s間断なし発話(上限での強制分割を検証)");
  const patternB = synthPattern([
    { sec: 0.6, freq: 0, amp: 0 },
    { sec: 20, freq: 300, amp: 0.3 },
  ]);
  const b = run(patternB, params);
  assert(b.cuts.length >= 1, `強制分割が発生した (${b.cuts.length}個)`);
  const floorSamples = params.maxChunkSamples - params.forceSearchFrames * FRAME_SAMPLES;
  // 少なくとも1つは上限付近(末尾窓の最小RMS点)で切れている=強制分割パスを通った証拠
  assert(
    b.cuts.some((c) => c.chunkSamples >= floorSamples && c.chunkSamples <= params.maxChunkSamples),
    `上限付近での強制分割が発生([${fmt(floorSamples)}, ${fmt(params.maxChunkSamples)}]): ` +
      b.cuts.map((c) => fmt(c.chunkSamples)).join(", "),
  );
}

console.log(failures === 0 ? "\n✅ すべて合格" : `\n❌ ${failures} 件失敗`);
process.exit(failures === 0 ? 0 : 1);
