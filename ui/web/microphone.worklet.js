// Hands the microphone's samples to the page in pieces of some 40 ms, and after the last one, its end.
class Microphone extends AudioWorkletProcessor {
  piece = new Float32Array(2048);
  used = 0;
  over = false;

  constructor() {
    super();
    this.port.onmessage = () => {
      this.over = true;
      this.port.postMessage(this.piece.slice(0, this.used));
      this.port.postMessage(null);
    };
  }

  process([[samples]]) {
    for (const sample of samples ?? []) {
      this.piece[this.used++] = sample;
      if (this.used < this.piece.length) continue;
      this.port.postMessage(this.piece.slice());
      this.used = 0;
    }
    return !this.over;
  }
}
registerProcessor("microphone", Microphone);
