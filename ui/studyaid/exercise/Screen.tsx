// The exercise's screen, one for every kind: its header, the centre with the tabs the server says (with an editor, its
// files beside and the tests under), the tutor's panel, which starts closed, and the tools in their cards. Before the
// problem starts, its lesson takes the centre's place and nothing of the problem shows. On a phone one thing has the
// screen at a time: the centre's tabs and the tools are in one row at the foot, and the tutor goes over all.
import doubtIcon from "@fluentui/svg-icons/icons/chat_help_20_regular.svg?raw";
import { useQueryClient } from "@tanstack/react-query";
import { Suspense, useCallback, useEffect, useMemo, useRef, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { ExerciseDetail } from "studyaid-client/api";
import { Button } from "../../common/Button";
import { Icon } from "../../common/Icon";
import { Waiting } from "../../common/Opening";
import { Skeleton } from "../../common/Skeleton";
import { SplitPanes } from "../../common/SplitPanes";
import { useCloseRequest } from "../../common/useCloseRequest";
import { usePhone } from "../../common/usePhone";
import { ViewBoundary } from "../../window/ViewBoundary";
import { ComputerSign } from "../Connection";
import { TaughtLanguage } from "../common/SoundFigure";
import { MathContext, OpenManual } from "../common/StudyMarkdown";
import { api, keys } from "../data/client";
import { useConnected } from "../data/connection";
import { flushWork } from "../data/saves";
import { useTips } from "../lib/tips";
import { useLatest } from "../lib/useLatest";
import { usePreparedVoice } from "../voice/voices";
import { Center } from "./center/Center";
import { useCenter } from "./center/useCenter";
import { ExerciseContext, TutorContext, type DrawImage, type ExerciseScreen } from "./contracts";
import "./exercise.css";
import { useUnsavedFiles } from "./files";
import { ActiveTimer, Header } from "./Header";
import { Notices } from "./Notices";
import { PLACES } from "./registry";
import { SelectionBar } from "./SelectionBar";
import { DiagnosticActions } from "./submission/DiagnosticActions";
import { SubmissionActions } from "./submission/SubmissionActions";
import { useSubmission } from "./submission/useSubmission";
import { useActiveTime } from "./useActiveTime";
import { useStart } from "./useStart";
import { useTools } from "./useTools";
import { useTutorState } from "./useTutorState";

const NO_TIPS = [] as const;

export function Screen({ detail }: { detail: ExerciseDetail }) {
  const { t } = useTranslation(["exercise", "catalog"]);
  const { exercise, learn, view } = detail;
  const { id, status } = exercise;
  const closed = status === "closed";
  const connected = useConnected();
  const frozen = closed || !connected;
  const phone = usePhone();
  // Not started, whether the lesson goes first is not decided: the problem stays off the screen, as in the lesson.
  const learning = learn.phase === "learn" || status === "pending";
  const editor = view.includes("editor");
  const root = useRef<HTMLDivElement>(null);

  const start = useStart(id, status === "pending");
  const { center, showSolution } = useCenter(id, view, learn.attempted);
  const unsaved = useUnsavedFiles(id);
  useAttempt(detail, unsaved);
  const { flush, prepareTurn, addImage } = useTurnExtras(id);
  const submission = useSubmission(id, { flush, prepareTurn });
  const { tutor, unread } = useTutorState(id, submission.running === "close" || submission.running === "revision");
  const counting = status === "in_progress" && connected;
  const { minutes, active } = useActiveTime(id, counting, detail.activeSeconds);
  const tools = useTools(detail);
  usePreparedVoice(closed ? null : detail.targetLanguage);
  // They are about solving it.
  useTips(id, closed || learning ? NO_TIPS : detail.screen.tips);

  const screen = useMemo<ExerciseScreen>(
    () => ({ detail, closed, frozen, center, flush, prepareTurn, addImage }),
    [detail, closed, frozen, center, flush, prepareTurn, addImage],
  );
  const doubt = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(tutor.open);
  useEffect(() => {
    // Closed from inside, the focus was in it.
    if (wasOpen.current && document.activeElement === document.body) doubt.current?.focus();
    wasOpen.current = tutor.open;
  }, [tutor.open]);
  const dirty = useMemo(() => new Set(unsaved.map(({ path }) => path)), [unsaved]);
  const withTutor = !exercise.diagnostic && tutor.open;
  useCloseRequest(phone && withTutor, tutor.close);

  const { Files, Tests, Lesson, Tutor } = PLACES;
  const panel = (
    <Place className="slide-from-end">
      <Tutor />
    </Place>
  );
  const ask = !exercise.diagnostic && !tutor.open && (
    <Button ref={doubt} className={phone ? "button button-small" : "exercise-doubt slide-from-end"} onClick={tutor.show}>
      <Icon svg={doubtIcon} small={!phone} />
      {phone ? t("uiLabels.tutor", { ns: "catalog" }) : t("tutorPanel.open")}
      {unread > 0 && <span className="chip chip-count">{unread}</span>}
    </Button>
  );
  const atFoot = phone && (
    <div className="exercise-tools">
      {tools.buttons}
      {ask}
    </div>
  );
  const work = <Center view={view} unsaved={dirty} tools={atFoot} />;
  const main = !learning
    ? {
        id: "center",
        least: editor ? 30 : 35,
        children: editor ? (
          <SplitPanes
            id="exercise.rows"
            direction="column"
            panes={[
              { id: "main", size: 72, least: 25, children: work },
              { id: "tests", least: 10, children: <Place><Tests /></Place> },
            ]}
          />
        ) : (
          work
        ),
      }
    : {
        id: "lesson",
        least: 35,
        children: (
          <div className="exercise-center">
            <Place>{status === "pending" ? !start.failed && <Waiting /> : learn.lesson && <Lesson lesson={learn.lesson} />}</Place>
            {atFoot && <div className="exercise-tabs">{atFoot}</div>}
          </div>
        ),
      };

  return (
    <ExerciseContext value={screen}>
      <TutorContext value={tutor}>
        <OpenManual value={tools.openManual}>
          <TaughtLanguage value={detail.targetLanguage}>
            <MathContext value={view.includes("work")}>
              <div ref={root} className="exercise">
                <Header
                  status={
                    <>
                      {counting && <ActiveTimer minutes={minutes} active={active} />}
                      <ComputerSign />
                    </>
                  }
                >
                  {!phone && tools.buttons}
                  {exercise.diagnostic
                    ? !closed && <DiagnosticActions submission={submission} />
                    : !learning && <SubmissionActions submission={submission} minutes={minutes} onSolution={showSolution} />}
                </Header>
                <Notices start={start} submission={submission} unsaved={unsaved} />
                <div className="exercise-body">
                  <SplitPanes
                    id={editor && !learning ? "exercise.files" : "exercise"}
                    panes={[
                      editor && !learning && { id: "files", size: 16, most: 17, least: 10, children: <Place><Files /></Place> },
                      main,
                      withTutor && !phone && { id: "tutor", size: editor ? 30 : 35, most: 34, least: 20, children: panel },
                    ]}
                  />
                  {!phone && ask && <div className="exercise-edge">{ask}</div>}
                </div>
                <SelectionBar
                  screen={root}
                  onAsk={exercise.diagnostic || !connected ? undefined : tutor.ask}
                  onLookUp={!exercise.diagnostic && connected && detail.targetLanguage ? tools.lookUp : undefined}
                />
                {tools.cards}
                {phone && withTutor && <div className="exercise-over">{panel}</div>}
              </div>
            </MathContext>
          </TaughtLanguage>
        </OpenManual>
      </TutorContext>
    </ExerciseContext>
  );
}

/** A part's own box: it scrolls, and what breaks in it breaks alone. */
const Place = ({ className, children }: { className?: string; children: ReactNode }) => (
  <div className={className ? `exercise-place ${className}` : "exercise-place"}>
    <ViewBoundary>
      <Suspense fallback={<Skeleton shape="lines" />}>{children}</Suspense>
    </ViewBoundary>
  </div>
);

/** What goes before a turn, and with it. */
function useTurnExtras(exerciseId: string) {
  const images = useRef(new Set<DrawImage>());
  const flush = useCallback(() => flushWork(exerciseId), [exerciseId]);
  const prepareTurn = useCallback(async () => {
    await flush();
    const drawn = await Promise.all([...images.current].map((draw) => draw()));
    const canvas = drawn.find((image) => image !== undefined);
    return canvas ? { canvas } : {};
  }, [flush]);
  const addImage = useCallback((draw: DrawImage) => {
    images.current.add(draw);
    return () => void images.current.delete(draw);
  }, []);
  return { flush, prepareTurn, addImage };
}

/** The first answer saved is an attempt: from then on the lesson can be opened again and the exercise opens where the
 * student works. Asked for as it is saved. */
function useAttempt({ exercise, learn }: ExerciseDetail, unsaved: { path: string }[]) {
  const queries = useQueryClient();
  const waiting = useRef(unsaved);
  const latest = useLatest(learn);
  useEffect(() => {
    const saved = waiting.current.some(({ path }) => !unsaved.some((file) => file.path === path));
    waiting.current = unsaved;
    if (!saved || latest.current.attempted) return;
    // Without an answer, the next time the exercise is asked for brings it.
    api.learn(exercise.id).then(
      (learn) => queries.setQueryData<ExerciseDetail>(keys.exercise(exercise.id), (detail) => detail && { ...detail, learn }),
      () => {},
    );
  }, [unsaved, exercise.id, latest, queries]);
}
