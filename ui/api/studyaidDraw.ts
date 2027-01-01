// The page that draws what studyAid's agents look at (`commands/studyaid_draw.rs`): the only one that may call these.
import type { SoundView } from "studyaid-client/sounds";
import { invoke } from "./invoke";

export interface Block {
  id: string;
  heading: string;
  /** Markdown. */
  body: string;
}

export interface Logo {
  course: string;
  /** SVG, as the agent wrote it. */
  logo: string;
  logoDark: string;
}

/** Mirrors `draw::Asked`; its input is the tool's, checked by the sidecar but for a section's. */
export type Drawing = { id: number } & (
  | { kind: "blocks"; input: { blocks: Block[] } }
  | { kind: "logos"; input: { logos: Logo[] } }
);

/** One of the sounds a section shows. */
export const sound = (id: string) => invoke<SoundView>("studyaid_sound", { id });

export const drawing = () => invoke<Drawing>("studyaid_drawing");

/** Mirrors `draw::Drawn`: its size in CSS pixels, or the name of what went wrong. */
export const drawn = (id: number, drawn: { size: { width: number; height: number } } | { failed: string }) =>
  invoke<void>("studyaid_drawn", { id, drawn });
