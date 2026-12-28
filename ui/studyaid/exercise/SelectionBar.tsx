// What can be done with the text selected on the screen: ask the tutor about it, in a zone of it (Quotable), and look it
// up, in a track that teaches a language. The code editor has its own menu, and boxes show nothing.
import lookUpIcon from "@fluentui/svg-icons/icons/book_search_20_regular.svg?raw";
import askIcon from "@fluentui/svg-icons/icons/comment_quote_20_regular.svg?raw";
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { MAX_CONTEXT_CHARS, MAX_SELECTED_CHARS, MAX_SELECTED_WORDS } from "studyaid-client/reading";
import { Button } from "../../common/Button";
import { inEditor } from "../../common/code/inEditor";
import { Icon } from "../../common/Icon";
import { quoteOf } from "../lib/quoteOf";
import type { Quote } from "../lib/tutorQuotes";
import type { Word } from "./contracts";

const BLOCKS = "p, li, td, th, h1, h2, h3, h4, h5, h6, blockquote, pre";

interface Picked {
  quote: Quote | null;
  word: Word | null;
  x: number;
  y: number;
}

function picked(screen: HTMLElement, asks: boolean, looksUp: boolean): Picked | null {
  const selection = window.getSelection();
  const text = selection?.toString().trim();
  if (!selection?.rangeCount || selection.isCollapsed || !text) return null;
  const range = selection.getRangeAt(0);
  const start = range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement;
  if (!start || !screen.contains(range.commonAncestorContainer) || inEditor(start) || start.closest("textarea, input")) return null;
  const at = range.getBoundingClientRect();
  if (!at.width && !at.height) return null;
  const quote = asks ? quoteOf(range, text) : null;
  let word: Word | null = null;
  if (looksUp && text.length <= MAX_SELECTED_CHARS && text.split(/\s+/).length <= MAX_SELECTED_WORDS) {
    const context = start.closest(BLOCKS)?.textContent?.replace(/\s+/g, " ").trim().slice(0, MAX_CONTEXT_CHARS);
    word = { text, ...(context && context !== text && { context }) };
  }
  return quote || word ? { quote, word, x: at.left + at.width / 2, y: at.bottom } : null;
}

export function SelectionBar(props: { screen: RefObject<HTMLElement | null>; onAsk?: (quote: Quote) => void; onLookUp?: (word: Word) => void }) {
  const { screen, onAsk, onLookUp } = props;
  const { t } = useTranslation("exercise");
  const [at, setAt] = useState<Picked | null>(null);
  const [asks, looksUp] = [!!onAsk, !!onLookUp];
  useEffect(() => {
    const update = () => setAt(picked(screen.current!, asks, looksUp));
    const stop = new AbortController();
    const { signal } = stop;
    document.addEventListener("selectionchange", update, { signal });
    window.addEventListener("scroll", update, { capture: true, passive: true, signal });
    window.addEventListener("resize", update, { signal });
    return () => {
      stop.abort();
      setAt(null);
    };
  }, [screen, asks, looksUp]);
  if (!at) return null;
  const { quote, word } = at;
  const then = (act: () => void) => () => {
    // First: what it opens takes the focus once the selection and this bar are gone.
    window.getSelection()?.removeAllRanges();
    setAt(null);
    act();
  };
  return (
    <Bar x={at.x} y={at.y}>
      {quote && onAsk && (
        <Button className="button button-small button-ghost" onClick={then(() => onAsk(quote))}>
          <Icon svg={askIcon} />
          {t("quotable.ask")}
        </Button>
      )}
      {word && onLookUp && (
        <Button className="button button-small button-ghost" onClick={then(() => onLookUp(word))}>
          <Icon svg={lookUpIcon} />
          {t("word.lookUp")}
        </Button>
      )}
    </Bar>
  );
}

/** Over everything, under the middle of the selection, inside the window. */
function Bar({ x, y, children }: { x: number; y: number; children: ReactNode }) {
  const bar = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = bar.current!;
    // jsdom has none.
    element.showPopover?.();
    // From the selection the next Tab is here: it is far in the page's order.
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Tab" || event.shiftKey || event.ctrlKey || event.altKey || element.contains(document.activeElement)) return;
      event.preventDefault();
      element.querySelector("button")!.focus();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      element.hidePopover?.();
    };
  }, []);
  return (
    <div
      ref={bar}
      popover="manual"
      className="selection-bar"
      style={{ "--x": `${x}px`, "--y": `${y}px` } as CSSProperties}
      // Pressing it would undo the selection before the click.
      onMouseDown={(event) => event.preventDefault()}
    >
      {children}
    </div>
  );
}
