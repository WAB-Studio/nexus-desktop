// Under the code: its tests, a card each, what a run prints as it prints it, and a terminal in the exercise's folder.
import playIcon from "@fluentui/svg-icons/icons/play_16_regular.svg?raw";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { TestId, TestReport } from "studyaid-client/api";
import { Button } from "../../../common/Button";
import { Icon } from "../../../common/Icon";
import { LoadError } from "../../../common/LoadError";
import { Skeleton } from "../../../common/Skeleton";
import { TabPanel, Tabs } from "../../../common/Tabs";
import { Capybara } from "../../capybara/Capybara";
import { api, keys } from "../../data/client";
import { afterRun, type RunView } from "../../lib/testRun";
import { timeAgo } from "../../lib/time";
import { useExercise } from "../contracts";
import { Quotable } from "../Quotable";
import { Cards } from "./Cards";
import { Log } from "./Log";
import { runTests, useRunner, type Run } from "./runs";
import { StopRun } from "./StopRun";
import { Terminal } from "./Terminal";
import "./tests.css";

const TABS_ID = "exercise-tests";
const VIEWS: RunView[] = ["tests", "output", "terminal"];

export default function TestsPanel() {
  const { t } = useTranslation(["exercise", "catalog"]);
  const { detail, flush } = useExercise();
  const { id } = detail.exercise;
  const [run, runner] = useRunner(id, "tests");
  const { data, error, refetch } = useQuery({ queryKey: keys.lastTests(id), queryFn: () => api.lastTests(id) });
  const tests = data ?? run.tests;
  const last = tests?.last ?? null;
  const panel = useRef<HTMLElement>(null);
  const command = useRef<HTMLInputElement>(null);

  // A run moves the view as it starts and as it ends, and so do the tests once they are read.
  const [view, setView] = useState<RunView>("tests");
  const [seen, setSeen] = useState("");
  const moment = [run.count, run.running, !!tests].join();
  if (seen !== moment) {
    setSeen(moment);
    setView(afterRun(view, run.running || run.stopped, run.tests ?? tests, run.error, run.alone));
  }

  // What was pressed goes: a test's button with its tab, or Stop. Once the run ends the focus is back where it began,
  // unless the student took it elsewhere.
  const ran = useRef(run.running);
  useEffect(() => {
    if (ran.current && !run.running)
      for (const button of ["[data-alone] button", ".tests-head button"])
        if (document.activeElement === document.body) panel.current?.querySelector<HTMLElement>(button)?.focus();
    ran.current = run.running;
  }, [run.running]);

  const start = (test?: TestId) => void runTests(runner, id, flush, test);
  const choose = (value: string) => {
    setView(value as RunView);
    // A click on the terminal is to write in it; the arrows go on along the tabs.
    if (value === "terminal")
      requestAnimationFrame(() => document.activeElement?.matches(":focus-visible") || command.current?.focus());
  };
  // Of the run in this window or, before there is any, of the last one.
  const nothing = run.running ? run.position === 0 && t("tests.starting") : (run.count === 0 && last?.output) || t("tests.noOutput");
  const tab = (value: RunView) => ({ tabs: TABS_ID, value, shown: view === value, keep: "visited", className: "tests-tab" }) as const;

  return (
    <section ref={panel} aria-label={t("tests.ariaLabel")} className="tests">
      <div className="tests-head">
        <Button className="button button-small" pending={run.running} onClick={() => start()}>
          {!run.running && <Icon svg={playIcon} small />}
          {run.running ? t("tests.running") : t("uiLabels.runTests", { ns: "catalog" })}
        </Button>
        {(run.running || run.taken) && <StopRun runner={runner} ask={() => api.stopTests(id)} />}
        <p role="status" className="tests-status">
          <Status run={run} last={last} />
        </p>
        <Tabs
          id={TABS_ID}
          label={t("tests.panel")}
          look="segmented"
          tabs={VIEWS.map((value) => ({ value, label: t(`tests.tabs.${value}`) }))}
          value={view}
          onChange={choose}
        />
      </div>
      <Quotable label={t("tests.tabs.tests")} className="tests-body">
        <TabPanel {...tab("tests")}>
          {tests ? (
            <Cards tests={tests} run={run} onRun={start} />
          ) : error ? (
            <LoadError message={error.message} onRetry={refetch} />
          ) : (
            <Skeleton shape="lines" />
          )}
        </TabPanel>
        <TabPanel {...tab("output")} focusable={false}>
          {run.position > 0 && !run.log && (
            <div className="tests-queue">
              <Capybara scene="paddles" phase="swim" />
            </div>
          )}
          <Log label={t("tests.tabs.output")} shown={view === "output"} text={run.log || nothing || ""} />
        </TabPanel>
        <TabPanel {...tab("terminal")} focusable={false}>
          <Terminal shown={view === "terminal"} input={command} />
        </TabPanel>
      </Quotable>
    </section>
  );
}

/** In one line, which is read aloud: where the run waits, why it did not go, or how the last one went. */
function Status({ run, last }: { run: Run; last: TestReport | null }) {
  const { t } = useTranslation("exercise");
  if (run.position > 0) return t("tests.queued", { position: run.position });
  if (run.running) return null;
  if (run.error) return <span className="tests-error">{run.error}</span>;
  if (run.stopped) return t("tests.stopped.student");
  if (!last?.junit) return null;
  return (
    <>
      <strong>{t("tests.summary", { passed: last.passed, total: last.total })}</strong> · {timeAgo(last.ts)}
    </>
  );
}
