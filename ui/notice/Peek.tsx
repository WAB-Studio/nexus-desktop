import { useState } from "react";
import { closeNotice, runNoticeAction, type NoticeView } from "../api/notice";
import { DRAWING } from "../studyaid/capybara/rig/drawing";
import "./peek.css";

/** RF-34: a break of studyAid's ended. The capybara comes up from the edge of the screen, says it and goes down again by
 * itself; a click opens the exercise that waits. Never the keyboard: its window can't have it. */
export default function Peek({ line, action, off }: { line: string; action: string | null; off: NonNullable<NoticeView["peek"]> }) {
  const [gone, setGone] = useState(false);
  const close = () => void closeNotice().catch(() => {});
  const run = (action: string) => {
    setGone(true);
    runNoticeAction(action).catch(() => {}).finally(close);
  };
  if (gone) return null;
  return (
    <main
      className="peek theme-studyaid"
      onClick={() => action && run(action)}
      // Of its own: the drawing's never end, and would say so here.
      onAnimationEnd={(event) => event.target === event.currentTarget && close()}
    >
      <section className="peek-says" role="status">
        <p>{line}</p>
        <button
          className="link"
          onClick={(event) => {
            event.stopPropagation();
            run(off.action);
          }}
        >
          {off.label}
        </button>
      </section>
      <PeekingCapybara />
    </main>
  );
}

/** Out of the water to where its line is, which is the edge of the screen. The window is cut round it: another drawing needs
 * another `outline` in `other_screen.rs`. */
const PeekingCapybara = () => (
  <div className="peek-capybara" aria-hidden>
    <svg viewBox="168 237 684 368">
      <path d={DRAWING.body} fill="var(--color-capybara)" />
      <path d={DRAWING.eye} fill="var(--color-bg)" />
    </svg>
  </div>
);
