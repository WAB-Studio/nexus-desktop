import repeatIcon from "@fluentui/svg-icons/icons/arrow_counterclockwise_20_regular.svg?raw";
import micIcon from "@fluentui/svg-icons/icons/mic_20_regular.svg?raw";
import stopIcon from "@fluentui/svg-icons/icons/record_stop_20_regular.svg?raw";
import speakerIcon from "@fluentui/svg-icons/icons/speaker_2_20_regular.svg?raw";
import { useState, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import type { Shadowing } from "studyaid-client/api";
import { stopRecording } from "../../api/studyaidVoice";
import { Button } from "../../common/Button";
import { Icon } from "../../common/Icon";
import { ActionError } from "../common/ActionError";
import { WordSteps } from "../common/WordSteps";
import { api } from "../data/client";
import { PlayMine } from "../voice/SpokenBox";
import { useMicrophone } from "../voice/useMicrophone";

/** A sentence heard, said after the voice: what was heard of it against it, how long it took and how often it stopped.
 * Practice, never a grade. */
export function ShadowPanel(props: {
  card: string;
  language: string;
  voice: { play: () => Promise<void>; seconds: RefObject<number | undefined> };
}) {
  const { card, language, voice } = props;
  const { t } = useTranslation("home");
  const [mine, setMine] = useState<{ path: string; checking?: true; facts?: Shadowing; error?: string } | null>(null);
  const mic = useMicrophone({
    end: () => stopRecording(language),
    onHeard: ({ recording, heard, path }) => {
      setMine({ path, ...(heard?.text && { checking: true }) });
      if (!heard?.text) return t("spoken.notHeard", { ns: "settings" });
      api.shadowCard(card, recording, voice.seconds.current).then(
        (facts) => setMine({ path, facts }),
        ({ message }: Error) => setMine({ path, error: t("review.shadow.failed", { error: message }) }),
      );
    },
  });
  const { state, problem } = mic;
  const facts = state === "idle" ? mine?.facts : undefined;
  const checking = state === "writing" || !!mine?.checking;
  // The server may know how long the voice took; else, as it played here.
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
        {/* The same button, so it keeps the focus. */}
        <Button
          ref={mic.meter}
          className="button button-small mic"
          aria-pressed={state === "listening"}
          pending={state === "opening" || checking}
          onClick={state === "listening" ? mic.stop : mic.start}
        >
          <Icon svg={state === "listening" ? stopIcon : facts ? repeatIcon : micIcon} />
          {t(state === "listening" ? "review.shadow.stop" : facts ? "review.shadow.again" : "review.shadow.record")}
        </Button>
        {mine && state === "idle" && <PlayMine path={mine.path} />}
      </div>
      {checking && <p className="card-hint rise">{t("review.shadow.checking")}</p>}
      {problem && <ActionError onRetry={problem.retry}>{problem.text}</ActionError>}
      {state === "idle" && mine?.error && <ActionError>{mine.error}</ActionError>}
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
