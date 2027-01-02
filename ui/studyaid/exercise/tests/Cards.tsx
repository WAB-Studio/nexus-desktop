// The tests, in three groups: failing, with a message that several share once over them; never run; and passing. Each has
// how it went, what it printed and its trace, and runs alone.
import failIcon from "@fluentui/svg-icons/icons/dismiss_circle_16_regular.svg?raw";
import playIcon from "@fluentui/svg-icons/icons/play_16_regular.svg?raw";
import { useId, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { TestCard, TestId, TestsView } from "studyaid-client/api";
import { Button } from "../../../common/Button";
import { Disclosure } from "../../../common/Disclosure";
import { Icon } from "../../../common/Icon";
import { useConnected } from "../../data/connection";
import { sameTest } from "../../lib/testRun";
import { timeAgo } from "../../lib/time";
import type { Run } from "./runs";

interface Props {
  tests: TestsView;
  run: Run;
  onRun: (test: TestId) => void;
}

export function Cards({ tests, run, onRun }: Props) {
  const { t } = useTranslation("exercise");
  const { last, failing, never, passing } = tests;
  const cards = (list: TestCard[], shared = false) => (
    <ul className="tests-list">
      {list.map((card) => (
        <Card key={`${card.test.classname}\0${card.test.name}`} card={card} shared={shared} alone={sameTest(run.alone, card.test)} running={run.running} onRun={onRun} />
      ))}
    </ul>
  );
  const failed = failing.reduce((count, group) => count + group.cards.length, 0);
  return (
    <div className="tests-groups rise-list">
      {last && !last.junit && (
        <p className="tests-note">{last.stopped ? t(`tests.stopped.${last.late?.test ? "timeIn" : last.stopped}`, { ...last.late }) : t("tests.didNotFinish", { code: last.exitCode })}</p>
      )}
      {!last && failed + never.length + passing.length === 0 && <p className="tests-note">{t("tests.noRun")}</p>}
      {failed > 0 && (
        <Group state="failed" title={t("tests.groups.failing")} count={failed}>
          {failing.map(({ message, cards: group }) => (
            <div key={message} className="tests-list">
              {group.length > 1 && <Failure message={message} note={t("tests.sharedBy", { count: group.length })} />}
              {cards(group, group.length > 1)}
            </div>
          ))}
        </Group>
      )}
      {never.length > 0 && (
        <Group state="never" title={t("tests.groups.never")} count={never.length}>
          {cards(never)}
        </Group>
      )}
      {passing.length > 0 && (
        <Group state="passed" title={t("tests.groups.passing")} count={passing.length}>
          {cards(passing)}
        </Group>
      )}
    </div>
  );
}

const Dot = ({ state }: { state: TestCard["state"] }) => <span className="test-dot" data-state={state} aria-hidden />;

const Group = ({ state, title, count, children }: { state: TestCard["state"]; title: string; count: number; children: ReactNode }) => (
  <section className="tests-list">
    <div className="test-line">
      <Dot state={state} />
      <h3>{title}</h3>
      <span className="chip chip-neutral">{count}</span>
    </div>
    {children}
  </section>
);

function Failure({ message, note }: { message: string; note?: string }) {
  const { t } = useTranslation("exercise");
  return (
    <div className="test-failure">
      <Icon svg={failIcon} small />
      <pre>{message || t("tests.noMessage")}</pre>
      {note && <span className="tests-note">{note}</span>}
    </div>
  );
}

function Card(props: { card: TestCard; shared: boolean; alone: boolean; running: boolean; onRun: (test: TestId) => void }) {
  const { card, shared, alone, running, onRun } = props;
  const { test, label, state, ts, output, more } = card;
  const { t } = useTranslation("exercise");
  const connected = useConnected();
  const ago = ts && timeAgo(ts);
  const id = useId();
  return (
    <li className="test" data-old={card.dim || undefined} data-alone={alone || undefined}>
      <div className="test-line">
        <Dot state={state} />
        <span id={`${id}name`} className="test-name mono">
          {label}
        </span>
        {ago && card.alone ? (
          <span className="chip chip-ok">{t("tests.alone", { ago })}</span>
        ) : (
          ago && card.dim && <span className="tests-note">{t("tests.from", { ago })}</span>
        )}
        <Button
          id={`${id}run`}
          className="button button-small button-ghost"
          disabled={running || !connected}
          aria-labelledby={`${id}run ${id}name`}
          onClick={() => onRun(test)}
        >
          <Icon svg={playIcon} small />
          {t("tests.runOne")}
        </Button>
      </div>
      {state === "failed" && !shared && <Failure message={card.message} />}
      {state === "notRun" && <p className="tests-note">{t("tests.notRun")}</p>}
      {state === "skipped" && <p className="tests-note">{t("tests.skipped")}</p>}
      {output && (
        // Of the one that ran alone it is what was looked for.
        <Disclosure open={alone} summary={t("tests.printed", { count: output.split("\n").length + more })}>
          <pre className="test-output">{output}</pre>
          {more > 0 && <p className="tests-note">{t("tests.more", { count: more })}</p>}
        </Disclosure>
      )}
      {card.details && (
        <Disclosure summary={t("tests.showTrace")}>
          <pre className="test-output">{card.details}</pre>
        </Disclosure>
      )}
    </li>
  );
}
