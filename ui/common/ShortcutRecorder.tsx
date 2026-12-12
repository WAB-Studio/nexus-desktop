import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "./Button";
import "./ShortcutRecorder.css";

const MODIFIER_KEYS = ["Control", "Alt", "Shift", "Meta"];
// Windows keeps these for itself.
const RESERVED = ["Alt+F4", "Alt+Tab", "Alt+Escape", "Ctrl+Escape", "Ctrl+Alt+Delete", "Ctrl+Shift+Escape", "Super+L"];
type Problem = "noModifier" | "noKey" | "reserved";

const modifiersOf = (event: KeyboardEvent) =>
  [event.ctrlKey && "Ctrl", event.altKey && "Alt", event.shiftKey && "Shift", event.metaKey && "Super"].filter(
    (key): key is string => Boolean(key),
  );

/** A combination as key caps: `["Ctrl", "Alt", "Space"]`. */
export function Keys({ keys, label }: { keys: string[]; label?: string }) {
  const { t } = useTranslation();
  return (
    <span className="keys mono" aria-label={label}>
      {keys.map((key) => (
        <kbd key={key}>{t(`common.keys.${key}`, { defaultValue: key })}</kbd>
      ))}
    </span>
  );
}

/**
 * Every shortcut setting: the combination as key caps and a Change button. While recording, the first combination
 * with a modifier and a key is kept (`onChange` with an accelerator such as `Ctrl+Shift+K`); Esc, Tab or a click
 * elsewhere cancels.
 */
export function ShortcutRecorder({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (accelerator: string) => void;
}) {
  const { t } = useTranslation();
  const [recording, setRecording] = useState(false);
  const [held, setHeld] = useState<string[]>([]);
  const [problem, setProblem] = useState<Problem | null>(null);
  const root = useRef<HTMLDivElement>(null);

  const stop = () => {
    setRecording(false);
    setHeld([]);
    setProblem(null);
  };

  useEffect(() => {
    if (!recording) return;
    // Only a modifier pressed and then let go is "no key"; a refused combination keeps its own error.
    let lastWasModifier = false;
    const down = (event: KeyboardEvent) => {
      const modifiers = modifiersOf(event);
      // Tab and Shift+Tab still move the focus on.
      if (event.key === "Tab" && modifiers.every((key) => key === "Shift")) return stop();
      // Captured before anything else, so the view's own keys (Esc leaving the page) don't run.
      event.preventDefault();
      event.stopPropagation();
      if (event.key === "Escape" && modifiers.length === 0) return stop();
      setHeld(modifiers);
      lastWasModifier = MODIFIER_KEYS.includes(event.key);
      if (lastWasModifier) return setProblem(null);
      if (modifiers.length === 0) return setProblem("noModifier");
      const accelerator = [...modifiers, event.code.replace(/^(Key|Digit)/, "")].join("+");
      if (RESERVED.includes(accelerator)) return setProblem("reserved");
      stop();
      if (accelerator !== value) onChange(accelerator);
    };
    const up = (event: KeyboardEvent) => {
      const modifiers = modifiersOf(event);
      setHeld(modifiers);
      if (lastWasModifier && modifiers.length === 0) setProblem("noKey");
    };
    const away = (event: MouseEvent) => root.current?.contains(event.target as Node) || stop();
    window.addEventListener("keydown", down, true);
    window.addEventListener("keyup", up, true);
    document.addEventListener("mousedown", away);
    return () => {
      window.removeEventListener("keydown", down, true);
      window.removeEventListener("keyup", up, true);
      document.removeEventListener("mousedown", away);
    };
  }, [recording, value, onChange]);

  return (
    <div className="shortcut" role="group" aria-label={label} ref={root} data-action="shortcut" data-recording={recording || undefined}>
      <span className="shortcut-keys" aria-live="polite">
        {!recording ? (
          <Keys keys={value.split("+")} />
        ) : held.length > 0 ? (
          <Keys keys={held} />
        ) : (
          <span className="shortcut-waiting">{t("common.shortcut.press")}</span>
        )}
      </span>
      <Button
        className="button"
        onClick={() => (recording ? stop() : setRecording(true))}
      >
        {t(recording ? "common.shortcut.cancel" : "common.shortcut.change")}
      </Button>
      {problem && (
        <span className="shortcut-error" role="alert">
          {t(`common.shortcut.${problem}`)}
        </span>
      )}
    </div>
  );
}
