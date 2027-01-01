// The statement beside the work (the parts, the drawing, the code): its context and its problem, so the facts are read
// while working instead of going back and forth between tabs. It can be hidden and sized, and stays so.
import hideIcon from "@fluentui/svg-icons/icons/panel_left_contract_20_regular.svg?raw";
import showIcon from "@fluentui/svg-icons/icons/panel_left_expand_20_regular.svg?raw";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { CONTEXT_SECTION, MAIN_SECTION, TABS } from "studyaid-client/views";
import { Button } from "../../../common/Button";
import { Icon } from "../../../common/Icon";
import { useOpening } from "../../../common/Opening";
import { SplitPanes } from "../../../common/SplitPanes";
import { StudyMarkdown } from "../../common/StudyMarkdown";
import { workPanel, type WorkPanel } from "../../lib/markdownSections";
import { useFile } from "../files";
import { Quotable } from "../Quotable";
import { ProblemTitle } from "../start/ProblemTitle";

const HIDDEN = "studyaid.problem.hidden";
/** Wide enough for the problem beside the work; narrower, it goes above. */
const WIDE_PX = 768;

/** `on`: the student works in the tab on screen. `button` goes in the tabs' row, and `beside` draws the work with the
 * problem next to it, always in the same place, so that hiding it never mounts an editor again. */
export function useProblem(on: boolean) {
  const { t } = useTranslation("exercise");
  const { text, error } = useFile(TABS["start-here"].file!);
  useOpening(on && text === undefined && !error);
  const panel = useMemo(() => (text === undefined ? null : workPanel(text)), [text]);
  const [hidden, setHidden] = useState(() => localStorage.getItem(HIDDEN) === "on");
  const [wide, setWide] = useState(true);
  const place = useRef<HTMLDivElement>(null);
  // Each button goes when it is pressed: the focus goes to the other one.
  const moved = useRef(false);
  const takeFocus = (button: HTMLButtonElement | null) => {
    if (!button || !moved.current) return;
    moved.current = false;
    button.focus();
  };
  const hide = (hide: boolean) => {
    moved.current = true;
    if (hide) localStorage.setItem(HIDDEN, "on");
    else localStorage.removeItem(HIDDEN);
    setHidden(hide);
  };
  useEffect(() => {
    const observer = new ResizeObserver(([{ contentRect }]) => contentRect.width && setWide(contentRect.width >= WIDE_PX));
    observer.observe(place.current!);
    return () => observer.disconnect();
  }, []);

  const button = on && panel && hidden && (
    <Button ref={takeFocus} className="button button-small button-ghost" onClick={() => hide(false)}>
      <Icon svg={showIcon} />
      {t("work.problem.show")}
    </Button>
  );
  const beside = (work: ReactNode) => (
    <div ref={place} className="exercise-beside">
      <SplitPanes
        id={wide ? "exercise.problem" : "exercise.problem.above"}
        direction={wide ? "row" : "column"}
        panes={[
          on &&
            !!panel &&
            !hidden && {
              id: "problem",
              size: wide ? 38 : 35,
              least: 15,
              children: (
                <Problem panel={panel}>
                  <Button ref={takeFocus} className="button button-small button-ghost" onClick={() => hide(true)}>
                    <Icon svg={hideIcon} />
                    {t("work.problem.hide")}
                  </Button>
                </Problem>
              ),
            },
          { id: "work", least: 30, children: work },
        ]}
      />
    </div>
  );
  return { button, beside };
}

/** The context first, as it is told; then the problem, highlighted as in Start here. */
function Problem({ panel, children }: { panel: WorkPanel; children: ReactNode }) {
  const { t } = useTranslation("catalog");
  const [context, problem] = [CONTEXT_SECTION, MAIN_SECTION].map((section) => t(`sections.${section}`));
  return (
    <aside aria-label={problem} className="problem" tabIndex={0}>
      <div className="problem-head">
        <ProblemTitle>{problem}</ProblemTitle>
        {children}
      </div>
      {panel.context && (
        <section aria-label={context}>
          <h3>{context}</h3>
          <Quotable label={context}>
            <StudyMarkdown text={panel.context} />
          </Quotable>
        </section>
      )}
      {panel.problem && (
        <Quotable label={problem} className={panel.context ? "problem-box" : undefined}>
          <StudyMarkdown text={panel.problem} />
        </Quotable>
      )}
    </aside>
  );
}
