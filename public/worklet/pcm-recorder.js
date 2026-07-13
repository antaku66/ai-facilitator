// AudioWorkletProcessor(素のJS。バンドラを通さず /worklet/pcm-recorder.js として静的配信する)
// 入力(Float32, 16kHz, mono)をPCM16に変換し、200ms分(3,200サンプル)ごとに
// transferableでmain threadへpostMessageする。workletからfetchはできないため送信はmain thread側で行う。

const FRAME_SAMPLES = 3200; // 16kHz × 0.2秒

class PcmRecorder extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buffer = new Int16Array(FRAME_SAMPLES);
    this.offset = 0;
  }

  process(inputs) {
    const channel = inputs[0] && inputs[0][0];
    if (!channel) return true;

    for (let i = 0; i < channel.length; i++) {
      let s = channel[i];
      if (s > 1) s = 1;
      else if (s < -1) s = -1;
      this.buffer[this.offset++] = s < 0 ? s * 0x8000 : s * 0x7fff;

      if (this.offset === this.buffer.length) {
        this.port.postMessage(this.buffer, [this.buffer.buffer]);
        this.buffer = new Int16Array(FRAME_SAMPLES);
        this.offset = 0;
      }
    }
    return true;
  }
}

registerProcessor("pcm-recorder", PcmRecorder);
