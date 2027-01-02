// What the student can have beside the work, each in a card of its own: the calculator, the keyboard, the conversation,
// the manual and a word looked up. The header has the buttons of those the exercise has.
import bookIcon from "@fluentui/svg-icons/icons/book_open_20_regular.svg?raw";
import wordIcon from "@fluentui/svg-icons/icons/book_search_20_regular.svg?raw";
import calculatorIcon from "@fluentui/svg-icons/icons/calculator_20_regular.svg?raw";
import micIcon from "@fluentui/svg-icons/icons/mic_20_regular.svg?raw";
import { Suspense, useCallback, useEffect, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { ExerciseDetail } from "studyaid-client/api";
import { courseKey } from "studyaid-client/programs";
import { Button } from "../../common/Button";
import { FloatingCard } from "../../common/FloatingCard";
import { Icon } from "../../common/Icon";
import { useOpening } from "../../common/Opening";
import { Skeleton } from "../../common/Skeleton";
import { usePhone } from "../../common/usePhone";
import { ViewBoundary } from "../../window/ViewBoundary";
import { Asks } from "../common/Asks";
import { useConnected } from "../data/connection";
import { useCurriculum, useCurriculumProgress, useExerciseNames } from "../curriculum/useCurriculum";
import { useKeyboard } from "../keyboard/useKeyboard";
import { courseName } from "../lib/roadmap";
import { useLatest } from "../lib/useLatest";
import type { Word } from "./contracts";
import { PLACES } from "./registry";

interface ManualPlace {
  track: string;
  level: number;
  at?: string;
}

/** `/manual/<track>/<level>#<topic>/<block>`. */
function manualPlace(href: string): ManualPlace | null {
  const { pathname, hash } = new URL(href, "https://studyaid.invalid");
  const [, track, level] = /^\/manual\/([^/]+)\/(\d+)$/.exec(pathname) ?? [];
  return track ? { track: decodeURIComponent(track), level: Number(level), ...(hash && { at: decodeURIComponent(hash.slice(1)) }) } : null;
}

export function useTools(detail: ExerciseDetail) {
  const { t } = useTranslation(["exercise", "home"]);
  const { exercise, screen } = detail;
  const closed = exercise.status === "closed";
  const phone = usePhone();
  const connected = useConnected();
  const writes = !closed && connected;
  const [calculator, setCalculator] = useState(false);
  const [conversation, setConversation] = useState(false);
  const [word, setWord] = useState<Word | null>(null);
  const [manual, setManual] = useState<ManualPlace | null>(null);
  // A phone's own keyboard has the signs of maths.
  const keyboard = useKeyboard(writes ? [detail.targetLanguage] : [], writes && detail.math && !phone);
  const { level } = useExerciseNames(exercise);
  const { data: progress, isPending } = useCurriculumProgress();
  const { data: curriculum, isPending: unnamed } = useCurriculum();
  // The course's logo and the manual's button go in the header.
  useOpening(isPending || unnamed);
  const course = curriculum?.courses.find((course) => manual && courseKey(course) === courseKey(manual));
  const hasManual = level !== null && !!progress?.courses[courseKey({ track: exercise.track, level })]?.manual;
  const hasCalculator = screen.calculator.length > 0;
  useCalculatorKey(hasCalculator, () => setCalculator((open) => !open));

  const buttons = (
    <>
      {hasManual && (
        <Button
          className="button button-small"
          aria-expanded={manual !== null}
          onClick={() => setManual(manual ? null : { track: exercise.track, level, at: exercise.topics.find(({ role }) => role === "main")?.id })}
        >
          <Icon svg={bookIcon} />
          {t(phone ? "studyaid.view.manual" : "manual.open", { ns: phone ? "translation" : "home" })}
        </Button>
      )}
      {hasCalculator && (
        <Button className="button button-small" title={t("calculator.shortcut")} aria-expanded={calculator} disabled={!connected} onClick={() => setCalculator(!calculator)}>
          <Icon svg={calculatorIcon} />
          {t("calculator.button")}
        </Button>
      )}
      {keyboard.button}
      {/* With a tab of its own, it is not a tool. */}
      {screen.conversation && !detail.view.includes("speak") && (
        <Button className="button button-small" aria-expanded={conversation} onClick={() => setConversation(!conversation)}>
          <Icon svg={micIcon} />
          {t("conversation.button")}
        </Button>
      )}
    </>
  );
  const { Calculator, Conversation, Manual, Word: WordCard } = PLACES;
  const cards = (
    <>
      {manual && (
        <FloatingCard
          id="studyaid.manual"
          title={course ? courseName(course, curriculum!) : t("manual.open", { ns: "home" })}
          icon={bookIcon}
          size={{ w: 560, h: 560 }}
          reveal={manual}
          onClose={() => setManual(null)}
        >
          <Card>
            <Manual {...manual} opening={manual} />
          </Card>
        </FloatingCard>
      )}
      {calculator && (
        <FloatingCard id="studyaid.calculator" title={t("calculator.title")} icon={calculatorIcon} size={{ w: 600, h: 320 }} onClose={() => setCalculator(false)}>
          <Card>
            <Asks>
              <Calculator />
            </Asks>
          </Card>
        </FloatingCard>
      )}
      {conversation && (
        <FloatingCard id="studyaid.conversation" title={t("conversation.title")} icon={micIcon} size={{ w: 420, h: 520 }} onClose={() => setConversation(false)}>
          <Card>
            <Conversation />
          </Card>
        </FloatingCard>
      )}
      {word && (
        <FloatingCard id="studyaid.word" title={t("word.title")} icon={wordIcon} size={{ w: 360, h: 440 }} reveal={word} onClose={() => setWord(null)}>
          <Card>
            <WordCard word={word} />
          </Card>
        </FloatingCard>
      )}
      {keyboard.card}
    </>
  );
  return {
    buttons,
    cards,
    lookUp: setWord,
    /** A link to a manual, followed inside the exercise. */
    openManual: useCallback((href: string) => setManual(manualPlace(href)), []),
  };
}

const Card = ({ children }: { children: ReactNode }) => (
  <ViewBoundary>
    <Suspense fallback={<Skeleton shape="lines" />}>{children}</Suspense>
  </ViewBoundary>
);

/** Alt+C, by the key's place: the same in every layout. */
function useCalculatorKey(on: boolean, toggle: () => void) {
  const latest = useLatest(toggle);
  useEffect(() => {
    if (!on) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.code !== "KeyC" || !event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      event.preventDefault();
      latest.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [on, latest]);
}
