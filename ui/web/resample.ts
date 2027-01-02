/** From a microphone's rate to another, piece by piece and with no seams between them: a low-pass, so that nothing above
 * what the new rate can hold folds into it. */
export function resampler(from: number, to: number) {
  const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
  const ratio = from / to;
  const cutoff = Math.min(1, 1 / ratio) * 0.92;
  const half = Math.ceil(16 * Math.max(1, ratio));
  const filters = Array.from({ length: to / gcd(from, to) }, (_, phase) => {
    const offset = (phase * ratio) % 1;
    const taps = Float32Array.from({ length: 2 * half }, (_, i) => {
      const x = i - half + 1 - offset;
      const sinc = x === 0 ? cutoff : Math.sin(Math.PI * cutoff * x) / (Math.PI * x);
      return Math.abs(x) < half ? sinc * (0.5 + 0.5 * Math.cos((Math.PI * x) / half)) : 0;
    });
    const sum = taps.reduce((a, b) => a + b, 0);
    return taps.map((tap) => tap / sum);
  });
  // Silence before the first sample.
  let held = new Float32Array(half);
  let heldFrom = -half;
  let next = 0;
  /** In `held`, the first sample that the next one is made of. */
  const first = () => Math.floor((next * from) / to) - half + 1 - heldFrom;

  /** In 16 bits. */
  return (piece: Float32Array): Int16Array => {
    const all = new Float32Array(held.length + piece.length);
    all.set(held);
    all.set(piece, held.length);
    const made: number[] = [];
    for (; first() + 2 * half <= all.length; next++) {
      const at = first();
      const sum = filters[next % filters.length].reduce((sum, tap, i) => sum + tap * all[at + i], 0);
      made.push(Math.max(-1, Math.min(1, sum)) * 32_767);
    }
    held = all.slice(first());
    heldFrom += first();
    return Int16Array.from(made);
  };
}
