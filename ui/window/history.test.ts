import { expect, test } from "vitest";
import i18n from "../i18n";
import type { HistoryEntry } from "../api/outbox";
import { batchTitle, feed } from "./feed";
import { summary } from "./summary";

const es = i18n.getFixedT("es");
const MINUTE = 60_000;

const entry = (id: string, module: string, action: string, savedAt: number, payload = {}): HistoryEntry => ({
  command: { id, module, action, payload },
  status: "sent",
  savedAt,
  labels: {},
  warnings: [],
});
const study = (id: string, savedAt: number) =>
  entry(id, "timelog", "log_block", savedAt, {
    kind: "study",
    title: "Inglés B2 para el trabajo",
    start: `${new Date().getFullYear()}-12-09T15:18:14Z`,
    durationSeconds: 85,
    trackedSeconds: 0,
  });

test("a study block reads as kind, course, duration and day", () => {
  expect(summary(study("a", 0), "es", es)).toBe("Estudio · Inglés B2 para el trabajo · 1 min 25 s · 9 dic");
});

test("background sends fold into one batch; what the person saved stays a row", () => {
  const now = Date.UTC(2026, 11, 11, 13, 44);
  const expense = entry("e", "homefund", "expense", now - 2 * MINUTE);
  const items = feed([
    study("s1", now),
    study("s2", now - MINUTE),
    expense,
    study("s3", now - 3 * MINUTE),
    study("s4", now - 3 * MINUTE),
    study("s5", now - 4 * MINUTE),
    study("old", now - 60 * MINUTE),
  ]);

  expect(items.map((item) => ("batch" in item ? item.batch.map((e) => e.command.id) : item.entry.command.id))).toEqual(
    [["s1", "s2"], "e", ["s3", "s4", "s5"], "old"],
  );
  expect(batchTitle((items[2] as { batch: HistoryEntry[] }).batch, es)).toBe(
    "Se enviaron 3 sesiones de estudio a TimeLog",
  );
});
