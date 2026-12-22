import playIcon from "@fluentui/svg-icons/icons/play_16_regular.svg?raw";
import { useRef, useState, type ComponentProps, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { soundUrl } from "../../api/studyaid";
import { stopRecording } from "../../api/studyaidVoice";
import { Button } from "../../common/Button";
import { Icon } from "../../common/Icon";
import { TextBox } from "../../common/TextBox";
import { shiftMarks, unsureMarks, type Mark } from "../lib/unsureWords";
import { useLatest } from "../lib/useLatest";
import { joinSpoken } from "./Dictated";
import { WithMic } from "./MicButton";
import { playSound } from "./sound";
import { useMicrophone } from "./useMicrophone";

/** Plays what the student just said. */
export function PlayMine({ path }: { path: string }) {
  const { t } = useTranslation("home");
  return (
    <Button className="button button-small button-ghost" onClick={() => void playSound(soundUrl(path)).catch(() => {})}>
      <Icon svg={playIcon} small />
      {t("review.shadow.playMine")}
    </Button>
  );
}

/**
 * A box for an answer in the language being learned, said aloud or typed: what is heard goes after what the box had, and
 * the student hears themselves. The words the recognizer was not sure of stay underlined until the student changes them,
 * since the mistake may be its own.
 */
export function SpokenBox(
  props: Omit<ComponentProps<"textarea">, "value" | "onChange" | "lang"> & {
    value: string;
    onChange: (text: string) => void;
    /** BCP-47. */
    language: string;
    /** A recording was kept, of so many seconds. */
    onRecorded: (recording: string, seconds: number) => void;
  },
) {
  const { value, onChange, language, onRecorded, readOnly, ...rest } = props;
  const { t } = useTranslation("settings");
  const [mine, setMine] = useState<string>();
  // Which text the marks are of: any other one moves them, and drops those it changed.
  const [marked, setMarked] = useState<{ text: string; marks: Mark[] }>({ text: value, marks: [] });
  if (marked.text !== value) setMarked({ text: value, marks: shiftMarks(marked.marks, marked.text, value) });
  const marks = marked.text === value ? marked.marks : [];
  const layer = useRef<HTMLDivElement>(null);
  const latest = useLatest({ value, onChange, onRecorded });
  const mic = useMicrophone({
    end: () => stopRecording(language),
    onHeard: ({ recording, heard, path }, seconds) => {
      const { value, onChange, onRecorded } = latest.current;
      onRecorded(recording, seconds);
      setMine(path);
      const said = heard?.text.trim();
      if (!said) return t("spoken.notHeard");
      const text = joinSpoken(value, said);
      setMarked((old) => ({ text, marks: [...shiftMarks(old.marks, old.text, value), ...unsureMarks(said, heard!, text.length - said.length)] }));
      onChange(text);
    },
  });
  const box = (
    <TextBox
      {...rest}
      lang={language}
      value={value}
      readOnly={readOnly || mic.state === "writing"}
      onChange={(event) => onChange(event.target.value)}
      onScroll={({ currentTarget }) => {
        if (layer.current) layer.current.scrollTop = currentTarget.scrollTop;
      }}
    />
  );
  if (readOnly) return box;
  return (
    <div className="spoken">
      <WithMic mic={mic} line={marks.length > 0 && t("spoken.checkUnderlined")}>
        {marks.length > 0 && (
          <div ref={layer} aria-hidden className="text-box spoken-marks">
            {underlined(value, marks)}
          </div>
        )}
        {box}
      </WithMic>
      {mine && mic.state === "idle" && <PlayMine path={mine} />}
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
