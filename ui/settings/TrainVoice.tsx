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

const total = (label: TakeLabel) =>
  label === "pos" ? prompts.positive.length : label === "neg" ? prompts.negative.length : ROOM_TAKES;

/** Where a session left off: the first step with takes still to do. */
function resume(state: TrainingState): Step | null {
  if (state.positive < prompts.positive.length) return { label: "pos", index: state.positive };
  if (state.negative < prompts.negative.length) return { label: "neg", index: state.negative };
  const room = Math.floor(state.roomSeconds / ROOM_TAKE_SECONDS);
  return room < ROOM_TAKES ? { label: "room", index: room } : null;
}

function next({ label, index }: Step): Step | null {
  if (index + 1 < total(label)) return { label, index: index + 1 };
  if (label === "pos") return { label: "neg", index: 0 };
  if (label === "neg") return { label: "room", index: 0 };
  return null;
}

/**
 * RF-55: "Train my voice". One prompt at a time from the same list as the recorder script; each take is
 * recorded, heard back as a level, then saved, redone or skipped. Takes go to the encrypted personal examples
 * and, at the end, train the personal verifier.
 */
/** Room noise has no voice to hear; any other take needs one. */
const keepable = (take: Take, step: Step | null) => take.heard || step?.label === "room";

export function TrainVoice({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const [step, setStep] = useState<Step | null>(null);
  const [phase, setPhase] = useState<Phase>("loading");
  const [take, setTake] = useState<Take | null>(null);
  const [db, setDb] = useState(METER_FLOOR_DB);
  // Read by the key handler, which is registered once.
  const current = useRef({ step, phase, take });
  current.current = { step, phase, take };

  useEffect(() => {
    wakeTrainingState().then(
      (state) => {
        const at = resume(state);
        setStep(at);
        setPhase(at ? "ready" : "done");
      },
      () => setPhase("failed"),
    );
    const unlisten = onTakeLevel(setDb);
    return () => {
      unlisten.then((stop) => stop());
    };
  }, []);

  const advance = (from: Step) => {
    const to = next(from);
    setTake(null);
    setDb(METER_FLOOR_DB);
    if (to) {
      setStep(to);
      setPhase("ready");
      return;
    }
    setPhase("training");
    trainWakeVerifier().then(
      () => setPhase("done"),
      () => setPhase("failed"),
    );
  };

  const record = () => {
    const at = current.current.step;
    if (!at) return;
    setTake(null);
    setPhase("recording");
    recordWakeTake(at.label, at.label === "room" ? ROOM_TAKE_SECONDS : undefined).then(
      (result) => {
        setTake(result);
        setPhase("review");
      },
      () => setPhase("failed"),
    );
  };

  // Enter or the button, once: a second press while it saves would save the next step's empty take.
  const saving = useAction(async () => {
    const at = current.current.step;
    if (!at) return;
    await saveWakeTake().then(
      () => advance(at),
      () => setPhase("failed"),
    );
  });
  const save = () => void saving.run();

  const skip = () => {
    const at = current.current.step;
    if (at) advance(at);
  };

  const close = () => {
    if (current.current.phase === "recording") cancelWakeTake().catch(() => {});
    onClose();
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const { phase: now, take: last } = current.current;
      if (event.key === "Escape") {
        event.preventDefault();
        close();
      } else if (event.key === "Enter" && now === "ready") {
        event.preventDefault();
        record();
      } else if (event.key === "Enter" && now === "review" && last && keepable(last, current.current.step)) {
        event.preventDefault();
        save();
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
      {phase === "done" && <p role="status">{t("settings.train.done")}</p>}
      {step && (phase === "ready" || phase === "recording" || phase === "review") && (
        <>
          <p className="train-voice-progress mono">
            {t(`settings.train.steps.${step.label}`)} ·{" "}
            {t("settings.train.progress", { n: step.index + 1, total: total(step.label) })}
          </p>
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
              <button type="button" className="button" onClick={skip}>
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
                <button type="button" className="button" disabled={saving.pending} onClick={skip}>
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
