import { useCallback, useSyncExternalStore } from "react";

/** Whether a media query matches, also when it changes. */
export function useMedia(query: string) {
  const follow = useCallback(
    (onChange: () => void) => {
      const media = matchMedia(query);
      media.addEventListener("change", onChange);
      return () => media.removeEventListener("change", onChange);
    },
    [query],
  );
  return useSyncExternalStore(follow, () => matchMedia(query).matches);
}
