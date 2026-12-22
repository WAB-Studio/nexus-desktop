// work.json: the parts of an exercise, each with what it asks, how it is answered and the student's answer.
import type { WorkFile } from "studyaid-client/api";
import { PART_INPUTS, type PartInput } from "studyaid-client/part-inputs";

export type Part = WorkFile["parts"][number];
export interface Work {
  parts: Part[];
}

const text = (value: unknown) => (typeof value === "string" ? value : "");
const texts = (value: unknown[]) => value.map(text);

/** Tolerant of one half written. Everything it has and this version doesn't know is kept, a new way to answer too
 * (`isKnown`): the whole file is written back. */
export function parseWork(raw: unknown): Work {
  const file = (raw ?? {}) as { parts?: unknown };
  const parts = Array.isArray(file.parts) ? (file.parts as (Record<string, unknown> | null)[]) : [];
  return {
    ...file,
    parts: parts.map(
      (part, index) =>
        ({
          ...part,
          id: text(part?.id) || String(index + 1),
          ask: text(part?.ask),
          input: text(part?.input) || "math",
          ...(Array.isArray(part?.options) && { options: texts(part.options) }),
          steps: Array.isArray(part?.steps) ? texts(part.steps) : [],
          final: text(part?.final),
        }) as Part,
    ),
  };
}

export const isKnown = (input: string): input is PartInput => Object.hasOwn(PART_INPUTS, input);

/** Whether something plays in it: a passage, or a dictation's sentence. */
export const plays = ({ listen, input }: Part) => (typeof listen === "string" ? !!listen.trim() : !!listen) || !!PART_INPUTS[input]?.heard;
