import { useRef, type KeyboardEvent } from "react";

const PAUSE_MS = 700;

/** Typing in a list goes to the first of `labels` that starts with what was typed; the same letter again, to the next
 * one. It gives its index from the one `at` now, or -1. */
export function useTypeahead(labels: string[]) {
  const typed = useRef({ text: "", last: 0 });
  return (event: KeyboardEvent, at: number) => {
    if (event.key.length !== 1 || event.key === " " || event.ctrlKey || event.altKey || event.metaKey) return -1;
    const going = event.timeStamp - typed.current.last < PAUSE_MS;
    const text = (going ? typed.current.text : "") + event.key.toLowerCase();
    typed.current = { text, last: event.timeStamp };
    const same = [...text].every((letter) => letter === text[0]);
    const from = same ? at + 1 : at;
    const order = labels.map((_, index) => (from + index + labels.length) % labels.length);
    return order.find((index) => labels[index].toLowerCase().startsWith(same ? text[0] : text)) ?? -1;
  };
}
