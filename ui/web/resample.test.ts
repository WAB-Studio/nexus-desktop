import { expect, test } from "vitest";
import { resampler } from "./resample";

test.each([48_000, 44_100, 16_000])("a microphone at %i Hz keeps its pitch and its length at 16 kHz, whatever pieces it comes in", (from) => {
  const tone = Float32Array.from({ length: from }, (_, at) => 0.5 * Math.sin((2 * Math.PI * 440 * at) / from));
  const resample = resampler(from, 16_000);
  const made: number[] = [];
  for (let at = 0; at < tone.length; at += 2_048) made.push(...resample(tone.subarray(at, at + 2_048)));
  expect(Math.abs(made.length - 16_000)).toBeLessThan(40);
  const worst = Math.max(...made.slice(100, -100).map((sample, at) => Math.abs(sample / 32_767 - 0.5 * Math.sin((2 * Math.PI * 440 * (at + 100)) / 16_000))));
  expect(worst).toBeLessThan(0.01);
});
