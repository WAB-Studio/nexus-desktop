import { createContext, use, useCallback, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import "./common.css";

/** The screen that is opening, if one is. `hold` keeps it so until what it returns is called. */
export const OpeningContext = createContext<{ opening: boolean; hold: () => () => void } | null>(null);

/**
 * A screen that waits for several things one after another: until the last one is there only `skeleton` shows, one and the
 * same, and what is drawn meanwhile is under it, out of sight. Each `Skeleton` inside holds it instead of showing.
 */
export function Opening({ skeleton, children }: { skeleton: ReactNode; children: ReactNode }) {
  const { t } = useTranslation();
  const [opening, setOpening] = useState(true);
  const held = useRef(0);
  const hold = useCallback(() => {
    held.current++;
    setOpening(true);
    return () => void (--held.current || setOpening(false));
  }, []);
  // All of it was there already.
  useLayoutEffect(() => void (held.current || setOpening(false)), []);
  return (
    <OpeningContext value={useMemo(() => ({ opening, hold }), [opening, hold])}>
      {opening && (
        <div className="opening" role="status" aria-busy="true" aria-label={t("common.loading")}>
          {skeleton}
        </div>
      )}
      {children}
    </OpeningContext>
  );
}

/** Something without a place of its own that would move the screen when it comes: the screen waits for it, only while it
 * opens. Answers whether it is opening. */
export function useOpening(waiting: boolean) {
  const { opening = false, hold } = use(OpeningContext) ?? {};
  useLayoutEffect(() => (waiting && opening ? hold?.() : undefined), [waiting, opening, hold]);
  return opening;
}

/** In the place of the whole screen, while there is nothing of it: it opens again. */
export function Waiting() {
  const { hold } = use(OpeningContext) ?? {};
  useLayoutEffect(() => hold?.(), [hold]);
  return null;
}
