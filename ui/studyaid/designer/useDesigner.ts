import { useQueryClient } from "@tanstack/react-query";
import { useTurn } from "../chat/useTurn";
import { useDesignerState } from "../curriculum/useDesignerState";
import { keys } from "../data/client";

/** The course designer: its conversation with what it proposes, and the turn it is on, asked for here or taken on its own
 * (the plan goes on, a unit ended, a review). */
export function useDesigner() {
  const queries = useQueryClient();
  const refresh = () => queries.invalidateQueries({ queryKey: keys.curriculumAgent });
  const { turn, ...ask } = useTurn(["designer-turn", "designer-retry", "agent-work"], {
    // Pending work carries its kind: not all of it is the designer's.
    mine: (args) => !("kind" in args) || args.kind === "designer",
    // A proposal shows as soon as it is made.
    onEvent: ({ event }) => void (event.endsWith("proposal") && refresh()),
    onEnd: refresh,
  });
  const state = useDesignerState();
  return { ...ask, state, turn, busy: turn !== null || state.busy, refresh };
}
