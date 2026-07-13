// キーレス検証用のテストwav生成(16kHz / mono / PCM16)
// 使い方: node scripts/make-test-wav.mjs [秒数=30] [周波数Hz=440] [出力先=tmp/test.wav]

import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

const durationSec = Number(process.argv[2] ?? 30);
const freq = Number(process.argv[3] ?? 440);
const outPath = process.argv[4] ?? path.join("tmp", "test.wav");

const sampleRate = 16000;
const samples = Math.round(durationSec * sampleRate);
const dataLength = samples * 2;

const buf = Buffer.alloc(44 + dataLength);
buf.write("RIFF", 0, "ascii");
buf.writeUInt32LE(36 + dataLength, 4);
buf.write("WAVE", 8, "ascii");
buf.write("fmt ", 12, "ascii");
buf.writeUInt32LE(16, 16);
buf.writeUInt16LE(1, 20); // PCM
buf.writeUInt16LE(1, 22); // mono
buf.writeUInt32LE(sampleRate, 24);
buf.writeUInt32LE(sampleRate * 2, 28);
buf.writeUInt16LE(2, 32);
buf.writeUInt16LE(16, 34);
buf.write("data", 36, "ascii");
buf.writeUInt32LE(dataLength, 40);

for (let i = 0; i < samples; i++) {
  // 減衰付きサイン波(freq=0なら無音)
  const t = i / sampleRate;
  const v = freq > 0 ? Math.sin(2 * Math.PI * freq * t) * 0.3 : 0;
  buf.writeInt16LE(Math.round(v * 0x7fff), 44 + i * 2);
}

mkdirSync(path.dirname(outPath), { recursive: true });
writeFileSync(outPath, buf);
console.log(`生成しました: ${outPath} (${durationSec}秒 / ${freq}Hz / 16kHz mono PCM16, ${buf.length} bytes)`);
