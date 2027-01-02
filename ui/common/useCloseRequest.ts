import { useEffect, useLayoutEffect, useRef } from "react";

/** https://developer.mozilla.org/docs/Web/API/CloseWatcher, which not every browser has. */
declare const CloseWatcher: undefined | (new () => { onclose: (() => void) | null; destroy(): void });

/** What is open over the screen closes with the phone's own Back, before the page goes back a screen. A `<dialog>` does
 * so by itself. */
export function useCloseRequest(open: boolean, onClose: () => void) {
  const latest = useRef(onClose);
  useLayoutEffect(() => {
    latest.current = onClose;
  });
  useEffect(() => {
    if (!open || typeof CloseWatcher === "undefined") return;
    const watcher = new CloseWatcher();
    watcher.onclose = () => latest.current();
    return () => watcher.destroy();
  }, [open]);
}
