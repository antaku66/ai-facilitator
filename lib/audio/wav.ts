// wavユーティリティ(サーバー側)。
// - RIFFヘッダはdataチャンク探索でパースする(44byte決め打ちにしない。
//   ユーザー持ち込みwavにはLIST/factチャンクが挟まることがあるため)
// - 連結時はサイズフィールドを再計算した新ヘッダを書く

export type WavInfo = {
  sampleRate: number;
  channels: number;
  bitsPerSample: number;
  dataOffset: number;
  dataLength: number;
};

export function isRiffWav(buf: Buffer): boolean {
  return (
    buf.length >= 12 &&
    buf.toString("ascii", 0, 4) === "RIFF" &&
    buf.toString("ascii", 8, 12) === "WAVE"
  );
}

export function parseWavHeader(buf: Buffer): WavInfo {
  if (!isRiffWav(buf)) {
    throw new Error("WAVファイルではありません(RIFF/WAVEヘッダ不正)");
  }
  let offset = 12;
  let fmt: Pick<WavInfo, "sampleRate" | "channels" | "bitsPerSample"> | null =
    null;
  while (offset + 8 <= buf.length) {
    const id = buf.toString("ascii", offset, offset + 4);
    const size = buf.readUInt32LE(offset + 4);
    if (id === "fmt ") {
      fmt = {
        channels: buf.readUInt16LE(offset + 10),
        sampleRate: buf.readUInt32LE(offset + 12),
        bitsPerSample: buf.readUInt16LE(offset + 22),
      };
    } else if (id === "data") {
      if (!fmt) throw new Error("fmtチャンクがdataチャンクより前にありません");
      return { ...fmt, dataOffset: offset + 8, dataLength: size };
    }
    offset += 8 + size + (size % 2); // チャンクは2byte境界にパディングされる
  }
  throw new Error("dataチャンクが見つかりません");
}

export function wavHeader(
  dataLength: number,
  sampleRate = 16000,
  channels = 1,
  bitsPerSample = 16,
): Buffer {
  const blockAlign = (channels * bitsPerSample) / 8;
  const byteRate = sampleRate * blockAlign;
  const buf = Buffer.alloc(44);
  buf.write("RIFF", 0, "ascii");
  buf.writeUInt32LE(36 + dataLength, 4);
  buf.write("WAVE", 8, "ascii");
  buf.write("fmt ", 12, "ascii");
  buf.writeUInt32LE(16, 16); // fmtチャンクサイズ
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(channels, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(byteRate, 28);
  buf.writeUInt16LE(blockAlign, 32);
  buf.writeUInt16LE(bitsPerSample, 34);
  buf.write("data", 36, "ascii");
  buf.writeUInt32LE(dataLength, 40);
  return buf;
}

// メモリ上のwavチャンク群を1本のwav Bufferに連結する。
// ライブ音声はディスクに書かずメモリ保持するため、finalize時の連結もメモリ内で行う。
export function concatWavBuffers(buffers: Buffer[]): Buffer {
  const parts: { buf: Buffer; info: WavInfo }[] = [];
  for (const buf of buffers) {
    if (!isRiffWav(buf)) continue;
    let info: WavInfo;
    try {
      info = parseWavHeader(buf);
    } catch {
      continue; // 壊れたチャンクはスキップ
    }
    // 書きかけ等でdataLengthが実サイズを超えている場合は実サイズで補正
    const dataLength = Math.max(
      0,
      Math.min(info.dataLength, buf.length - info.dataOffset),
    );
    if (dataLength > 0) parts.push({ buf, info: { ...info, dataLength } });
  }
  if (parts.length === 0) throw new Error("有効なwavデータがありません");

  const first = parts[0].info;
  const total = parts.reduce((sum, p) => sum + p.info.dataLength, 0);
  const chunks: Buffer[] = [
    wavHeader(total, first.sampleRate, first.channels, first.bitsPerSample),
  ];
  for (const p of parts) {
    chunks.push(
      p.buf.subarray(p.info.dataOffset, p.info.dataOffset + p.info.dataLength),
    );
  }
  return Buffer.concat(chunks);
}

