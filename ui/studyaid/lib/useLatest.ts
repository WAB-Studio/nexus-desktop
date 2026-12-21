import { useInsertionEffect, useRef, type RefObject } from "react";

/**
 * A ref that holds the latest `value`, for callbacks and effects that must not change when it does (a key listener,
 * a getter handed to a hook). It is written after the render commits, before any layout or passive effect runs, so
 * effects and event handlers see the committed value; never read it while rendering.
 */
export function useLatest<T>(value: T): RefObject<T> {
  const ref = useRef(value);
  useInsertionEffect(() => {
    ref.current = value;
  });
  return ref;
}
