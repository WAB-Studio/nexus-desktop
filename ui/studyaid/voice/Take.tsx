// What is said aloud, wherever it is said: recorded, heard again, read as it was understood, and said again up to
// `MOST_TAKES` times. What was understood is a reason to say it again, never a judgement: nothing here says «wrong», and
// after the last one the student goes on, also when nothing was understood.
import againIcon from "@fluentui/svg-icons/icons/arrow_counterclockwise_16_regular.svg?raw";
import micIcon from "@fluentui/svg-icons/icons/mic_16_regular.svg?raw";
import playIcon from "@fluentui/svg-icons/icons/play_16_regular.svg?raw";
import stopIcon from "@fluentui/svg-icons/icons/record_stop_16_regular.svg?raw";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { MOST_TAKES } from "studyaid-client/recordings";
import { Button, Saving } from "../../common/Button";
import { Icon } from "../../common/Icon";
import { ActionError } from "../common/ActionError";
import { clock } from "../lib/time";
import { VoiceSettings } from "./MicButton";
import { isStopped, playSound } from "./sound";
import "./take.css";
import { useMicrophone } from "./useMicrophone";
import { useHears } from "./voices";

/** The last take, which is the one that counts. */
export interface Said {
  recording: string;
  seconds: number;
  /** As it was understood: empty when nothing was. */
  text: string;
  /** How many there were, with this one. */
  takes: number;
  /** What `<audio>` takes to play it back, while it can. */
  path?: string;
}

/** As the server takes it (`SpokenSchema`): the last take alone, and how many there were. */
export const spokenOf = ({ recording, seconds, takes }: Said) => ({ recordings: [recording], seconds, takes });

/** Nothing else to try: something was understood, or it was the last one. */
export const isEnough = (said: Said | null) => !!said && (!!said.text || said.takes >= MOST_TAKES);

export function Take(props: {
  /** The microphone's. */
  place: string;
  /** BCP-47. */
  language: string;
  said: Said | null;
  onSaid: (said: Said) => void;
  /** The server has what was said, and nobody could hear it yet: it is no take. */
  onKept?: (recording: string) => void;
  /** It is only to read. */
  readOnly?: boolean;
  /** Not now. */
  disabled?: boolean;
  /** Where it cannot record on this PC: what to do about it. */
  unable?: ReactNode;
  /** After its own buttons. */
  children?: ReactNode;
}) {
  const { language, said, readOnly, disabled, children } = props;
  const { t } = useTranslation(["exercise", "settings"]);
  const hears = useHears();
  const mic = useMicrophone({
    place: props.place,
    language,
    instead: true,
    onHeard: ({ recording, seconds, heard, path }) => props.onSaid({ recording, seconds, path, text: heard.text.trim(), takes: (said?.takes ?? 0) + 1 }),
    onKept: props.onKept,
  });
  const { state, problem, stop } = mic;
  const place = useRef<HTMLDivElement>(null);
  const meter = mic.meter;
  useEffect(() => {
    meter(place.current);
  }, [meter]);
  // Never open where its Stop button is not: it became only to read, or its tab is not the one on screen.
  useEffect(() => {
    if (readOnly) stop();
    if (readOnly || state !== "listening") return;
    const shown = new ResizeObserver(([{ contentRect }]) => contentRect.width === 0 && stop());
    shown.observe(place.current!);
    return () => shown.disconnect();
  }, [readOnly, state, stop]);
  const listening = state === "listening";
  const idle = state === "idle";
  const left = MOST_TAKES - (said?.takes ?? 0);

  const box = useRef<HTMLDivElement>(null);
  const takes = useRef(said?.takes);
  useEffect(() => {
    // The button that had the focus goes with the last take.
    if (takes.current !== said?.takes && left <= 0 && document.activeElement === document.body) box.current?.focus();
    takes.current = said?.takes;
  }, [said?.takes, left]);

  const writing = t("take.writing");
  const without = !readOnly && !listening && (hears === "missing" || hears === "coming") && hears;
  return (
    <div ref={place} className="take">
      {said && idle && (
        <div ref={box} tabIndex={-1} role="status" className="take-said rise" key={said.takes}>
          {said.text ? (
            <>
              <p className="take-quiet">{t("take.understood")}</p>
              <p lang={language} className="take-text">
                {said.text}
              </p>
            </>
          ) : (
            <p>{t(readOnly ? "speak.nothingSaid" : left > 0 ? "take.nothing" : "take.nothingLast")}</p>
          )}
        </div>
      )}
      {idle && mic.full && <p className="take-quiet">{t("take.full")}</p>}
      {problem && !readOnly && <ActionError onRetry={problem.retry}>{problem.text}</ActionError>}
      {without && (
        <div role="alert" className="take-off">
          <p>{without === "coming" ? t("dictation.downloading", { ns: "settings" }) : t("speak.speechOffHow")}</p>
          {without === "missing" && <VoiceSettings />}
        </div>
      )}
      <div className="take-actions">
        {!readOnly && !without && left > 0 && (
          // The same button all along, so it keeps the focus.
          <Button
            className={said ? "button button-small mic" : "button mic"}
            aria-pressed={listening}
            pending={state === "opening" || state === "writing"}
            disabled={disabled && !listening}
            onClick={listening ? mic.stop : mic.start}
          >
            {(idle || listening) && <Icon svg={listening ? stopIcon : said ? againIcon : micIcon} small />}
            {state === "writing" ? (
              <span role="status">{writing}</span>
            ) : (
              t(listening ? "take.stop" : said ? "take.again" : "take.record")
            )}
          </Button>
        )}
        {readOnly && state === "writing" && <Saving>{writing}</Saving>}
        {listening && !readOnly && (
          <>
            <Loudness />
            <span className="take-time">{clock(mic.seconds)}</span>
            <span role="status" className="take-quiet">
              {t("dictation.listening", { ns: "settings" })}
            </span>
          </>
        )}
        {said && idle && !readOnly && !without && left > 0 && <span className="take-quiet">{t("take.left", { count: left })}</span>}
        {said?.path && idle && <PlayBack key={said.path} path={said.path} />}
        {idle && children}
        {(without === "missing" || (problem?.closed && hears === "here")) && !readOnly && props.unable}
      </div>
    </div>
  );
}

/** Plays what the student said. It goes when this page no longer has it. */
function PlayBack({ path }: { path: string }) {
  const { t } = useTranslation("exercise");
  const [gone, setGone] = useState(false);
  if (gone) return null;
  return (
    <Button className="button button-small button-ghost" onClick={() => playSound(path).catch((error) => setGone(!isStopped(error)))}>
      <Icon svg={playIcon} small />
      {t("take.mine")}
    </Button>
  );
}

/** How loud it is, from the `--level` of what it is in. */
const Loudness = () => (
  <span aria-hidden className="take-level">
    {[0.45, 0.8, 1, 0.7, 0.4].map((share, index) => (
      <span key={index} style={{ "--share": share } as React.CSSProperties} />
    ))}
  </span>
);
