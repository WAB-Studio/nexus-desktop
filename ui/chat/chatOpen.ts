// Whether the main window's chat panel is open (RF-61), shared by the buttons that open it and the window.
import { useEffect, useState } from "react";

let open = false;
const listeners = new Set<(open: boolean) => void>();

export const setChatOpen = (next: boolean) => {
  open = next;
  listeners.forEach((listener) => listener(open));
};

export function useChatOpen(): boolean {
  const [current, setCurrent] = useState(open);
  useEffect(() => {
    listeners.add(setCurrent);
    return () => {
      listeners.delete(setCurrent);
    };
  }, []);
  return current;
}
