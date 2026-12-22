// A turn of a chat with an agent (the tutor, the course designer), while it runs: what the student sent, what the agent
// does and its reply so far. A flow, so it goes on with the view hidden or the window closed, and is found again.
import type { FlowArgs, FlowEvent } from "studyaid-client/flows";
import { useFlow } from "../data/flow";
import { addActivity, closeSteps, type Activity, type Step } from "../lib/agentSteps";

export type TurnFlow = "tutor-turn" | "tutor-retry" | "designer-turn" | "designer-retry" | "agent-work";
export type TurnEvent = FlowEvent<TurnFlow>;

export interface Turn {
  /** What the student sent; none in a retry, nor in a turn the agent takes on its own. */
  sent?: { text: string; documents: string[]; image: boolean };
  /** The reply so far. */
  text: string;
  /** What the agent did so far, the last one still going until the reply starts. */
  steps: Step[];
  startedAt: number;
}

type Said = Pick<Turn, "text" | "steps">;
const NOTHING: Said = { text: "", steps: [] };

function listen(said: Said, { event, data }: TurnEvent, atMs: number): Said {
  if (event === "activity") return { ...said, steps: addActivity(said.steps, data as unknown as Activity, atMs) };
  if (event !== "delta" && event !== "done") return said;
  // At the end, the whole reply stands in place of what was streamed.
  return { text: event === "done" ? data.text : said.text + data.text, steps: closeSteps(said.steps, atMs) };
}

/** Whether the live turn still has to show what the student sent: the transcript has it from the turn's first moment. */
export const stillSending = (turn: Turn, transcript: readonly { text: string }[]) =>
  turn.sent !== undefined && transcript.at(-1)?.text !== turn.sent.text;

export function useTurn(
  flows: readonly TurnFlow[],
  options: {
    /** Whether a turn that runs is this chat's (its exercise's). */
    mine: (args: FlowArgs<TurnFlow>) => boolean;
    /** Each event; again too when the turn is found again. */
    onEvent?: (event: TurnEvent) => void;
    /** It ended, well or not: ask for the transcript here, and the live reply stays until it has come. */
    onEnd: () => Promise<unknown>;
  },
) {
  const { live, info, error, start, stop } = useFlow(flows, { ...options, initial: NOTHING, reduce: listen });
  const args = info?.args as { text?: string; documents?: { name: string }[]; image?: unknown } | undefined;
  const turn: Turn | null = live && {
    ...live,
    startedAt: info!.startedMs,
    sent:
      args?.text === undefined
        ? undefined
        : { text: args.text, documents: (args.documents ?? []).map(({ name }) => name), image: !!args.image },
  };
  return { turn, error, start, stop };
}
