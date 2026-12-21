// The tips a kind declares (`tips` in its config, sent in the exercise's screen), as a toast when one of its exercises
// opens: the first time, then every TIP_EVERY exercises opened that carry the tip, at most TIP_TIMES times, until the
// student asks not to see it again. Remembered per device.

import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import type { Tip } from "studyaid-client/kinds";

export const TIP_EVERY = 5;
export const TIP_TIMES = 3;

/** What is remembered of one tip: the exercises opened that carry it, the times it was shown, and «Don't show again». */
export interface TipState {
  opened: string[];
  shown: number;
  off: boolean;
}

const FRESH: TipState = { opened: [], shown: 0, off: false };

/** An exercise opened: whether the tip shows now, and what is remembered after. The same exercise opened again counts once. */
export function openTip(state: TipState, exerciseId: string): { show: boolean; next: TipState } {
  if (state.off || state.shown >= TIP_TIMES || state.opened.includes(exerciseId)) return { show: false, next: state };
  const opened = [...state.opened, exerciseId];
  const show = (opened.length - 1) % TIP_EVERY === 0;
  return { show, next: { ...state, opened, shown: state.shown + Number(show) } };
}

const key = (tip: Tip) => `studyaid.tip.${tip}`;
const read = (tip: Tip): TipState => {
  try {
    return { ...FRESH, ...(JSON.parse(localStorage.getItem(key(tip)) ?? "{}") as Partial<TipState>) };
  } catch {
    return FRESH;
  }
};
const save = (tip: Tip, state: TipState) => {
  try {
    localStorage.setItem(key(tip), JSON.stringify(state));
  } catch {
    // A per-device convenience: without storage the tip shows on the first exercise only.
  }
};

/** Shows the exercise's tips that are due (`openTip`) as info toasts at the bottom right. */
export function useTips(exerciseId: string, tips: readonly Tip[]) {
  const { t } = useTranslation("exercise");
  useEffect(() => {
    for (const tip of tips) {
      const { show, next } = openTip(read(tip), exerciseId);
      save(tip, next);
      if (show)
        toast.info(t(`tips.${tip}`), {
          id: `tip-${tip}`,
          duration: 15_000,
          action: { label: t("tips.dontShowAgain"), onClick: () => save(tip, { ...read(tip), off: true }) },
        });
    }
  }, [exerciseId, tips, t]);
}
