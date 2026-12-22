import repeatIcon from "@fluentui/svg-icons/icons/arrow_counterclockwise_20_regular.svg?raw";
import micIcon from "@fluentui/svg-icons/icons/mic_20_regular.svg?raw";
import playIcon from "@fluentui/svg-icons/icons/play_20_regular.svg?raw";
import stopIcon from "@fluentui/svg-icons/icons/record_stop_20_regular.svg?raw";
import speakerIcon from "@fluentui/svg-icons/icons/speaker_2_20_regular.svg?raw";
import { useEffect, useRef, useState, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import type { Shadowing } from "studyaid-client/api";
import type { KeptRecording } from "studyaid-client/recordings";
import { ActionButton, Button } from "../../common/Button";
import { Icon } from "../../common/Icon";
import { ActionError } from "../common/ActionError";
import { WordSteps } from "../common/WordSteps";
import { api } from "../data/client";

/** Who records the student and writes down what it hears, on this PC. Both reject with why not, for the student. */
export interface Recorder {
  start: (language: string) => Promise<void>;
  /** `url` plays it back. */
  stop: () => Promise<KeptRecording & { url: string }>;
  /** Nothing is kept of it. */
  cancel: () => void;
}

type State =
  | { step: "idle" | "recording" | "checking" }
  | { step: "done"; facts: Shadowing; url: string }
  | { step: "failed"; error: string };

/** A sentence heard, said after the voice: what was heard of it against it, how long it took and how often it stopped.
 * Practice, never a grade. */
export function ShadowPanel(props: {
  card: string;
  language: string;
  voice: { play: () => Promise<void>; seconds: RefObject<number | undefined> };
  recorder: Recorder;
}) {
  const { language, voice, recorder } = props;
  const { t } = useTranslation("home");
  const [state, setState] = useState<State>({ step: "idle" });
  const failed = (error: string) => setState({ step: "failed", error });

  const recording = useRef(false);
  useEffect(
    () => () => {
      // Left while it records.
      if (!recording.current) return;
      recording.current = false;
      recorder.cancel();
      setState({ step: "idle" });
    },
    [recorder],
  );

  const start = async () => {
    recording.current = true;
    try {
      await recorder.start(language);
      if (recording.current) setState({ step: "recording" });
    } catch (error) {
      recording.current = false;
      failed((error as Error).message);
    }
  };
  const stop = async () => {
    recording.current = false;
    setState({ step: "checking" });
    try {
      const { recording: id, heard, url } = await recorder.stop();
      if (!heard?.text) return failed(t("spoken.notHeard", { ns: "settings" }));
      setState({ step: "done", url, facts: await api.shadowCard(props.card, id, voice.seconds.current) });
    } catch (error) {
      failed(t("review.shadow.failed", { error: (error as Error).message }));
    }
  };

  const facts = state.step === "done" ? state.facts : null;
  // The synthesis knows how long it took; else, as it played here.
  const model = facts?.modelSeconds ?? voice.seconds.current;
  return (
    <div className="card-shadow">
      <h3>{t("review.shadow.title")}</h3>
      <p className="card-hint">{t("review.shadow.hint")}</p>
      <div className="row-actions">
        <Button className="button button-small" onClick={() => void voice.play()}>
          <Icon svg={speakerIcon} />
          {t("review.shadow.play")}
        </Button>
        {state.step === "recording" ? (
          <Button className="button button-small card-recording" onClick={() => void stop()}>
            <Icon svg={stopIcon} />
            {t("review.shadow.stop")}
          </Button>
        ) : (
          <ActionButton className="button button-small" disabled={state.step === "checking"} action={start}>
            <Icon svg={facts ? repeatIcon : micIcon} />
            {t(facts ? "review.shadow.again" : "review.shadow.record")}
          </ActionButton>
        )}
        {state.step === "done" && (
          <Button className="button button-small" onClick={() => void new Audio(state.url).play().catch(() => {})}>
            <Icon svg={playIcon} />
            {t("review.shadow.playMine")}
          </Button>
        )}
      </div>
      {state.step === "checking" && <p className="card-hint rise">{t("review.shadow.checking")}</p>}
      {state.step === "failed" && (
        <ActionError>{state.error}</ActionError>
      )}
      {facts && (
        <div role="status" className="card-verdict rise">
          <p>{t("review.shadow.matched", { matched: facts.matched, total: facts.total })}</p>
          {facts.steps.some(({ op }) => op !== "same") && (
            <WordSteps
              steps={facts.steps}
              language={language}
              label={t("review.shadow.comparison")}
              sentenceWord={t("review.shadow.sentenceWord")}
              givenWord={t("review.shadow.givenWord")}
            />
          )}
          {facts.seconds !== undefined && (
            <p className="card-hint">
              {model === undefined
                ? t("review.shadow.timeAlone", { seconds: facts.seconds })
                : t("review.shadow.time", { seconds: facts.seconds, model: Math.round(model * 10) / 10 })}{" "}
              {t("review.shadow.pauses", { n: facts.pauses })}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
