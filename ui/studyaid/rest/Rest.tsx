import backIcon from "@fluentui/svg-icons/icons/arrow_left_16_regular.svg?raw";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import type { Exercise, RestAdvice } from "studyaid-client/api";
import { tellBreak } from "../../api/studyaidRest";
import { Button } from "../../common/Button";
import { Icon } from "../../common/Icon";
import { Skeleton } from "../../common/Skeleton";
import { useMedia } from "../../common/useMedia";
import { Capybara } from "../capybara/Capybara";
import { api } from "../data/client";
import { mmss } from "../lib/time";
import { useNow } from "../lib/useNow";
import { NameIt } from "./NameIt";
import "./rest.css";

type Suggestion = Extract<RestAdvice, { suggest: true }>;
const ADVICE = ["rest-advice"];

/**
 * In front of an exercise not started yet: the break the server suggests, or the one being taken, whose clock goes on
 * whatever screen the student was in. It never holds them: they can always go on, and without an answer they go in.
 */
export default function Rest({ exercise, children }: { exercise: Exercise; children: ReactNode }) {
  const { t } = useTranslation(["home", "exercise"]);
  const queries = useQueryClient();
  const [passed, setPassed] = useState(false);
  /** When the break ends. Known, it stays: a later answer neither hides the clock nor opens the exercise by itself. */
  const [ends, setEnds] = useState<number | null>(null);
  const asks = !passed && exercise.status === "pending" && !exercise.diagnostic;
  const { data: advice, isPending } = useQuery({
    queryKey: [...ADVICE, exercise.id],
    queryFn: () => api.restAdvice(exercise.id).catch(() => null),
    enabled: asks,
    staleTime: Infinity,
  });
  /** The bird came, and has not flown off yet; the orange fell, and the water took it. */
  const [bird, setBird] = useState(false);
  const [orange, setOrange] = useState(false);
  const night = useMedia("(prefers-color-scheme: dark)");
  const [dark, setDark] = useState(night);
  const [dusk, setDusk] = useState(false);
  const now = useNow(asks && ends !== null);
  const title = useRef<HTMLHeadingElement>(null);
  const resting = asks && ends !== null;
  useEffect(() => {
    if (!resting) return;
    const say = (key: string) => t(`studyaid.view.rest.${key}`, { ns: "translation" });
    tellBreak({ exerciseId: exercise.id, ends, line: say("over"), off: say("off") });
  }, [resting, ends, exercise.id, t]);

  if (!asks) return children;
  if (isPending) return <Skeleton shape="lines" />;
  if (ends === null && advice && !advice.suggest && advice.breakUntil) setEnds(Date.parse(advice.breakUntil));
  if (ends === null && !advice?.suggest) return children;

  const decide = (suggestion: Suggestion, choice: "break" | "continue") => {
    // Every exercise asks again: after a break it hears when it ends.
    api.restDecision(suggestion, choice).then(
      () => queries.invalidateQueries({ queryKey: ADVICE }),
      () => {},
    );
    if (choice === "continue") return setPassed(true);
    setEnds(Date.now() + suggestion.minutes * 60_000);
    title.current!.focus();
  };
  const suggestion = ends === null && advice?.suggest ? advice : null;
  const left = Math.max(0, (ends ?? 0) - now);
  if (left > 0 && !bird) setBird(true);
  const scene = suggestion ? (suggestion.stopForToday ? "nap" : "calm") : bird ? "bird" : orange ? "look" : "orange";
  // The theme goes dark over one that has nothing else on: the lantern is lit in front of it.
  if (night !== dark) {
    setDark(night);
    setDusk(night && (scene === "calm" || scene === "look"));
  }
  return (
    <div className="rest">
      <Link to="/" className="rest-back" title={t("page.back", { ns: "exercise" })}>
        <Icon svg={backIcon} small />
        {t("studyaid.name", { ns: "translation" })}
      </Link>
      <div className="rest-center rise-list">
        <Capybara
          scene={dusk ? "dusk" : scene}
          phase={scene === "nap" ? "asleep" : left > 0 ? "doze" : undefined}
          onEnd={() => {
            if (dusk) setDusk(false);
            else if (scene === "bird") {
              // What they touched goes with it.
              if (document.activeElement?.closest(".capybara")) title.current!.focus();
              setBird(false);
            }
            else if (scene === "orange") setOrange(true);
          }}
          touch={scene === "bird"}
          daylight
        />
        <h1 ref={title} tabIndex={-1} aria-live="polite">
          {suggestion ? t(suggestion.stopForToday ? "rest.doneForToday" : "rest.breakTime") : t(left > 0 ? "rest.onBreak" : "rest.ready")}
        </h1>
        {suggestion ? (
          <>
            <p className="rest-reason">{suggestion.reason}</p>
            <div className="rest-choices">
              <Button className="button" onClick={() => decide(suggestion, "continue")}>
                {t(suggestion.stopForToday ? "rest.keepGoingAnyway" : "rest.keepGoing")}
              </Button>
              {!suggestion.stopForToday && (
                <Button className="button button-primary" onClick={() => decide(suggestion, "break")}>
                  {t("rest.takeBreak")}
                </Button>
              )}
            </div>
          </>
        ) : (
          <>
            {left > 0 ? (
              <p role="timer" className="rest-clock mono">
                {mmss(left)}
              </p>
            ) : (
              <p className="rest-reason">{t("rest.waiting")}</p>
            )}
            <Button
              className={left > 0 ? "button" : "button button-primary"}
              onClick={() => {
                tellBreak(null);
                setPassed(true);
              }}
            >
              {t("rest.startNow")}
            </Button>
            <NameIt onDone={() => title.current?.focus()} />
          </>
        )}
      </div>
    </div>
  );
}
