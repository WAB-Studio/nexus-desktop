import { useEffect, useRef, useState, type CSSProperties } from "react";
import { useTranslation } from "react-i18next";
import prompts from "../../src-tauri/resources/wake/prompts.json";
import {
  cancelWakeTake,
  onTakeLevel,
  recordWakeTake,
  saveWakeTake,
  trainWakeVerifier,
  wakeTrainingState,
  type Take,
  type TakeLabel,
  type TrainingState,
} from "../api/wake";
import { Button, Saving } from "../common/Button";
import { Skeleton } from "../common/Skeleton";
import { useAction } from "../common/useAction";
import "./trainVoice.css";

/** Room noise is recorded in takes of this length. */
const ROOM_TAKE_SECONDS = 30;
const ROOM_TAKES = Math.ceil(prompts.roomSeconds / ROOM_TAKE_SECONDS);
/** The meter's floor: quieter than this shows as empty. */
const METER_FLOOR_DB = -60;

interface Step {
  label: TakeLabel;
  index: number;
}

type Phase = "loading" | "ready" | "recording" | "review" | "training" | "done" | "failed";

/**
 * The takes still to record in the current session: the next `session` prompts of each list (rounded up from where
 * the person stopped), then the room noise once. `more` asks for the session after that.
 */
export function plan(state: TrainingState, more = false): Step[] {
  const { positive: perPos, negative: perNeg } = prompts.session;
  const round =
    Math.max(1, Math.ceil(state.positive / perPos), Math.ceil(state.negative / perNeg)) + (more ? 1 : 0);
  const range = (label: TakeLabel, from: number, to: number) =>
    Array.from({ length: Math.max(0, to - from) }, (_, i) => ({ label, index: from + i }));
  return [
    ...range("pos", state.positive, Math.min(prompts.positive.length, round * perPos)),
    ...range("neg", state.negative, Math.min(prompts.negative.length, round * perNeg)),
    ...range("room", Math.floor(state.roomSeconds / ROOM_TAKE_SECONDS), ROOM_TAKES),
  ];
}

/** Whether another session has prompts left. */
const moreLeft = (state: TrainingState) =>
  state.positive < prompts.positive.length || state.negative < prompts.negative.length;

/** Room noise has no voice to hear; any other take needs one. */
const keepable = (take: Take, step: Step | undefined) => take.heard || step?.label === "room";

/**
 * RF-55: "Train my voice". A short session (about 30 takes) from the same list as the recorder script, one prompt
 * at a time; each take is recorded, heard back as a level, then saved, redone or skipped. Every saved take is kept
 * at once in the encrypted personal examples, so stopping early loses nothing; the end of a session, or closing it
 * after saving something, trains the personal verifier. Another 30 are offered, never required.
 */
export function TrainVoice({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const [steps, setSteps] = useState<Step[]>([]);
  const [at, setAt] = useState(0);
  const [phase, setPhase] = useState<Phase>("loading");
  const [take, setTake] = useState<Take | null>(null);
  const [db, setDb] = useState(METER_FLOOR_DB);
  const [state, setState] = useState<TrainingState | null>(null);
  const step = steps[at] as Step | undefined;
  // Read by the key handler, which is registered once.
  const current = useRef({ step, phase, take, saved: false });
  current.current = { ...current.current, step, phase, take };

  const start = (from: TrainingState, more = false) => {
    const next = plan(from, more);
    setState(from);
    setSteps(next);
    setAt(0);
    setPhase(next.length ? "ready" : "done");
  };

  useEffect(() => {
    wakeTrainingState().then(start, () => setPhase("failed"));
    const unlisten = onTakeLevel(setDb);
    return () => {
      unlisten.then((stop) => stop());
    };
  }, []);

  const train = () => {
    current.current.saved = false;
    setPhase("training");
    trainWakeVerifier().then(
      () => setPhase("done"),
      () => setPhase("failed"),
    );
  };

  const advance = () => {
    setTake(null);
    setDb(METER_FLOOR_DB);
    if (at + 1 < steps.length) {
      setAt(at + 1);
      setPhase("ready");
    } else if (current.current.saved) train();
    else setPhase("done");
  };

  const record = () => {
    const now = current.current.step;
    if (!now) return;
    setTake(null);
    setPhase("recording");
    recordWakeTake(now.label, now.label === "room" ? ROOM_TAKE_SECONDS : undefined).then(
      (result) => {
        setTake(result);
        setPhase("review");
      },
      () => setPhase("failed"),
    );
  };

  // Enter or the button, once: a second press while it saves would save the next step's empty take.
  const saving = useAction(() =>
    saveWakeTake().then(
      (saved) => {
        current.current.saved = true;
        setState(saved);
        advance();
      },
      () => setPhase("failed"),
    ),
  );
  const save = () => void saving.run();

  const close = () => {
    if (current.current.phase === "recording") cancelWakeTake().catch(() => {});
    // Stopping early still uses what was recorded.
    if (current.current.saved) trainWakeVerifier().catch(() => {});
    onClose();
  };

  // The handlers change with each step, so the listener reads the latest ones.
  const handlers = useRef({ record, save, close });
  handlers.current = { record, save, close };
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const { phase: now, take: last, step: here } = current.current;
      if (event.key === "Escape") {
        event.preventDefault();
        handlers.current.close();
      } else if (event.key === "Enter" && now === "ready") {
        event.preventDefault();
        handlers.current.record();
      } else if (event.key === "Enter" && now === "review" && last && keepable(last, here)) {
        event.preventDefault();
        handlers.current.save();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const prompt =
    step && step.label !== "room" ? (step.label === "pos" ? prompts.positive : prompts.negative)[step.index] : null;
  const level = Math.max(0, Math.min(1, (db - METER_FLOOR_DB) / -METER_FLOOR_DB));

  return (
    <section className="train-voice" aria-label={t("settings.train.title")}>
      <header className="train-voice-header">
        <h2>{t("settings.train.title")}</h2>
        <button type="button" className="button button-small" onClick={close}>
          {t("settings.train.close")}
        </button>
      </header>
      {phase === "failed" && (
        <p role="alert" className="settings-error">
          {t("settings.train.failed")}
        </p>
      )}
      {phase === "loading" && <Skeleton shape="lines" count={3} />}
      {phase === "training" && (
        <p>
          <Saving>{t("settings.train.training")}</Saving>
        </p>
      )}
      {phase === "done" && (
        <>
          <p role="status">{t("settings.train.done")}</p>
          {state && moreLeft(state) && (
            <div className="train-voice-actions">
              <button type="button" className="button" onClick={() => start(state, true)}>
                {t("settings.train.more", { n: prompts.session.positive + prompts.session.negative })}
              </button>
            </div>
          )}
        </>
      )}
      {step && (phase === "ready" || phase === "recording" || phase === "review") && (
        <>
          <div className="train-voice-progress">
            <p>
              {t(`settings.train.steps.${step.label}`)} ·{" "}
              {t("settings.train.progress", { n: at + 1, total: steps.length })}
            </p>
            <div
              className="train-voice-bar"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={steps.length}
              aria-valuenow={at}
              aria-label={t("settings.train.title")}
            >
              <div className="train-voice-bar-done" style={{ "--done": at / steps.length } as CSSProperties} />
            </div>
          </div>
          {prompt ? (
            <>
              <p className="train-voice-phrase">{prompt.text}</p>
              <p className="train-voice-style">
                {t(`settings.train.kinds.${prompt.kind}`)} · {t(`settings.train.styles.${prompt.style}`)}
              </p>
            </>
          ) : (
            <p className="train-voice-phrase">{t("settings.train.roomPrompt", { seconds: ROOM_TAKE_SECONDS })}</p>
          )}
          <div className="train-voice-meter" aria-hidden>
            <div className="train-voice-meter-level" style={{ "--level": level } as CSSProperties} />
          </div>
          {phase === "ready" && (
            <div className="train-voice-actions">
              <button type="button" className="button button-primary" onClick={record}>
                {t("settings.train.record")}
              </button>
              <button type="button" className="button" onClick={advance}>
                {t("settings.train.skip")}
              </button>
            </div>
          )}
          {phase === "recording" && (
            <p>
              <Saving>{t("settings.train.recording")}</Saving>
            </p>
          )}
          {phase === "review" && take && (
            <>
              {!keepable(take, step) && <p role="alert">{t("settings.train.notHeard")}</p>}
              <div className="train-voice-actions">
                <Button
                  className="button button-primary"
                  disabled={!keepable(take, step)}
                  pending={saving.pending}
                  onClick={save}
                >
                  {t("settings.train.save")}
                </Button>
                <button type="button" className="button" disabled={saving.pending} onClick={record}>
                  {t("settings.train.redo")}
                </button>
                <button type="button" className="button" disabled={saving.pending} onClick={advance}>
                  {t("settings.train.skip")}
                </button>
              </div>
            </>
          )}
        </>
      )}
    </section>
  );
}
