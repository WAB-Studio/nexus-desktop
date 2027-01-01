// Where in a manual the student is. A link brings a section to the top; and each opening of a manual (a link followed)
// goes back to where it was left: its card minimized, its page left and come back to with Alt+←, its text written further.
import { useCallback, useEffect, useReducer, type RefObject } from "react";
import type { ManualView } from "studyaid-client/api";

/** `past`: how far the box's top is into the section; none yet for one just linked to. `null`, before the first one. */
interface Place {
  id: string | null;
  past?: number;
}
const places = new Map<unknown, Place>();

const INPUTS = ["pointerdown", "keydown", "wheel"];

/** The element of a section or a block; the chapter's, of one not written yet. */
function elementOf(box: HTMLElement, { chapters }: ManualView, id: string) {
  const find = (id: string) => box.querySelector<HTMLElement>(`#${CSS.escape(id)}`);
  const topic = id.split("/")[0];
  const chapter = chapters.find(({ sections }) => sections.some((section) => section.id === topic));
  return find(id) ?? (chapter ? find(chapter.id) : null);
}

/** `opening`: which link was followed; the same address again is another. `onPlace` hears in which section the student
 * stops. Returns how to go to a section from inside. */
export function usePlace(scroller: RefObject<HTMLElement | null>, data: ManualView | null | undefined, at: string | undefined, opening: unknown, onPlace: (section: string) => void) {
  const [again, goAgain] = useReducer((times: number) => times + 1, 0);
  useEffect(() => {
    const box = scroller.current;
    if (!box || !data) return;
    const stop = new AbortController();
    const { signal } = stop;
    const text = box.querySelector("article")!;
    // In the page's own pixels: a card is drawn smaller while it opens.
    const topOf = (element: Element) => {
      const { top, height } = box.getBoundingClientRect();
      return ((element.getBoundingClientRect().top - top) * box.offsetHeight) / height;
    };
    let held = false;
    box.addEventListener(
      "scrollend",
      () => {
        if (held) return;
        const above = [...text.querySelectorAll("section[id]")].filter((section) => topOf(section) < box.clientHeight / 4).at(-1);
        places.set(opening, { id: above?.id ?? null, past: -topOf(above ?? text) });
        if (above) onPlace(above.id.split("/")[0]);
      },
      { signal },
    );

    const place = places.get(opening) ?? { id: at || null };
    const target = place.id === null ? text : elementOf(box, data, place.id);
    if (!target || (place.id === null && !place.past)) return () => stop.abort();
    // The text goes on moving under it once it is drawn (formulas and diagrams load after): it stays where it is until
    // the student moves.
    const hold = () => {
      if (place.past === undefined) target.scrollIntoView();
      else box.scrollTop += topOf(target) + place.past;
    };
    hold();
    held = true;
    const resized = new ResizeObserver(hold);
    resized.observe(box);
    resized.observe(text);
    const release = () => {
      held = false;
      resized.disconnect();
    };
    for (const input of INPUTS) window.addEventListener(input, release, { capture: true, signal });
    return () => {
      release();
      stop.abort();
    };
  }, [scroller, data, at, opening, onPlace, again]);

  return useCallback(
    (id: string) => {
      places.set(opening, { id });
      goAgain();
    },
    [opening],
  );
}
