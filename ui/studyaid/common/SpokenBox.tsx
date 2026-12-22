import micIcon from "@fluentui/svg-icons/icons/mic_20_regular.svg?raw";
import stopIcon from "@fluentui/svg-icons/icons/record_stop_20_regular.svg?raw";
import { createContext, use, useCallback, useEffect, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../../common/Button";
import { Icon } from "../../common/Icon";
import { TextBox } from "../../common/TextBox";
import type { Recorder } from "../cards/ShadowPanel";
import { shiftMarks, unsureMarks, type Mark } from "../lib/unsureWords";
import { useLatest } from "../lib/useLatest";
import "./SpokenBox.css";

/** Who records what the student says; without one, a spoken answer is typed. */
export const RecorderContext = createContext<Recorder | null>(null);

const join = (before: string, said: string) => (before && !/\s$/.test(before) ? `${before} ${said}` : before + said);

/**
 * A box for an answer in the language being learned, said aloud or typed: what is heard goes after what the box had. The
 * words the recognizer was not sure of stay underlined until the student changes them, since the mistake may be its own.
 */
export function SpokenBox(
  props: Omit<ComponentProps<"textarea">, "value" | "onChange" | "lang"> & {
    value: string;
    onChange: (text: string) => void;
    /** BCP-47. */
    language: string;
    /** A recording was kept. */
    onRecorded: (recording: string) => void;
  },
) {
  const { value, onChange, language, onRecorded, readOnly, ...rest } = props;
  const { t } = useTranslation("settings");
  const recorder = use(RecorderContext);
  const [step, setStep] = useState<"idle" | "recording" | "writing">("idle");
  const [problem, setProblem] = useState<string | null>(null);
  // Which text the marks are of: any other one moves them, and drops those it changed.
  const [marked, setMarked] = useState<{ text: string; marks: Mark[] }>({ text: value, marks: [] });
  if (marked.text !== value) setMarked({ text: value, marks: shiftMarks(marked.marks, marked.text, value) });
  const marks = marked.text === value ? marked.marks : [];
  const layer = useRef<HTMLDivElement>(null);
  const latest = useLatest({ value, onChange, onRecorded, t });
  const recording = useRef(false);

  const stop = useCallback(async () => {
    recording.current = false;
    setStep("writing");
    const { t } = latest.current;
    try {
      const { recording: id, heard } = await recorder!.stop();
      latest.current.onRecorded(id);
      const said = heard?.text.trim();
      if (!said) return setProblem(t("spoken.notHeard"));
      const before = latest.current.value;
      const text = join(before, said);
      setMarked((old) => ({ text, marks: [...shiftMarks(old.marks, old.text, before), ...unsureMarks(said, heard!.words, text.length - said.length)] }));
      latest.current.onChange(text);
    } catch (error) {
      setProblem(t("spoken.notKept", { error: (error as Error).message }));
    } finally {
      setStep("idle");
    }
  }, [recorder, latest]);
  const start = async () => {
    setProblem(null);
    recording.current = true;
    try {
      await recorder!.start(language);
      if (recording.current) setStep("recording");
    } catch (error) {
      recording.current = false;
      setProblem((error as Error).message);
    }
  };
  // Left while recording: what was said is still theirs.
  useEffect(() => () => void (recording.current && stop()), [stop]);

  const name = t(step === "recording" ? "dictation.stop" : step === "writing" ? "spoken.transcribing" : "dictation.start");
  return (
    <div className="spoken-box">
      <div className="spoken-text" data-voice={(recorder && !readOnly) || undefined}>
        {marks.length > 0 && (
          <div ref={layer} aria-hidden className="text-box spoken-marks">
            {underlined(value, marks)}
          </div>
        )}
        <TextBox
          {...rest}
          lang={language}
          value={value}
          readOnly={readOnly || step === "writing"}
          onChange={(event) => onChange(event.target.value)}
          onScroll={({ currentTarget }) => {
            if (layer.current) layer.current.scrollTop = currentTarget.scrollTop;
          }}
        />
        {recorder && !readOnly && (
          <Button
            className="button button-small button-icon button-ghost spoken-mic"
            aria-label={name}
            title={name}
            aria-pressed={step === "recording"}
            pending={step === "writing"}
            onClick={() => void (step === "recording" ? stop() : start())}
          >
            {step !== "writing" && <Icon svg={step === "recording" ? stopIcon : micIcon} />}
          </Button>
        )}
      </div>
      <p role="status" className={problem ? "spoken-note spoken-problem" : "spoken-note"}>
        {problem ?? (step === "writing" ? t("spoken.transcribing") : marks.length > 0 && !readOnly && t("spoken.checkUnderlined"))}
      </p>
    </div>
  );
}

/** The box's text, clear but for the lines under the marked words. */
function underlined(text: string, marks: readonly Mark[]) {
  const parts: ReactNode[] = [];
  let at = 0;
  for (const { start, end } of marks) {
    if (start < at) continue;
    parts.push(text.slice(at, start), <u key={start}>{text.slice(start, end)}</u>);
    at = end;
  }
  // A line's end needs something after it to take its line.
  return [...parts, `${text.slice(at)}\u200b`];
}
