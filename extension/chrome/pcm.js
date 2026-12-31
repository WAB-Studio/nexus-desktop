// The recorder's worklet (RF-75): the tab's mono samples as 16-bit integers, posted every 0.1 s.

const BLOCK = 1600;

class Pcm extends AudioWorkletProcessor {
  constructor() {
    super();
    this.block = new Int16Array(BLOCK);
    this.at = 0;
  }

  process([input]) {
    for (const sample of input[0] ?? []) {
      this.block[this.at++] = Math.max(-1, Math.min(1, sample)) * 0x7fff;
      if (this.at === BLOCK) {
        this.port.postMessage(this.block.buffer, [this.block.buffer]);
        this.block = new Int16Array(BLOCK);
        this.at = 0;
      }
    }
    return true;
  }
}

registerProcessor("pcm", Pcm);
