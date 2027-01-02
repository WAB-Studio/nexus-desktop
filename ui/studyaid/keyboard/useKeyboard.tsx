// The page's keyboard: the letters of the language a track teaches that the student's own keyboard lacks, and the maths
// signs of an exercise that writes maths. One for every text box of the page: its keys write in the last one the student
// was in, whichever it is, and phonetic typing (kniga → книга) acts while they type in one answered in the language
// (typing.ts).
import keyboardIcon from "@fluentui/svg-icons/icons/keyboard_20_regular.svg?raw";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { inputMethodsFor, isPhoneticKey, transliterate } from "studyaid-client/input-methods";
import { Button } from "../../common/Button";
import { FloatingCard } from "../../common/FloatingCard";
import { Icon } from "../../common/Icon";
import { useMedia } from "../../common/useMedia";
import { useLatest } from "../lib/useLatest";
import { asBox, isOpen, writeInto, type Box } from "./box";
import { KeyboardPanel, type Method } from "./KeyboardPanel";
import { languageName, typingOf, type Typing } from "./typing";

const OPEN = "studyaid.keyboard.open";
const phoneticKey = (language: string) => `studyaid.phonetic.${language}`;
const isOn = (key: string) => localStorage.getItem(key) === "on";
const save = (key: string, on: boolean) => localStorage.setItem(key, on ? "on" : "off");

/** What phonetic typing wrote since it last started in a box: the Latin letters, and where their text is. */
interface Run {
  start: number;
  end: number;
  raw: string;
}

/** `languages`: those the page's tracks teach. `button` goes in the page's header and `card` anywhere in the page;
 * both are nothing when the student's own keyboard has it all. */
export function useKeyboard(languages: readonly (string | null | undefined)[], math = false) {
  const { t, i18n } = useTranslation("exercise");
  const methods: Method[] = inputMethodsFor(
    languages.filter((language) => language != null),
    i18n.language,
  ).map(({ language, method }) => ({ ...method, language }));
  const [open, setOpen] = useState(() => isOn(OPEN));
  const [chosen, setChosen] = useState<string>();
  const shown = methods.find(({ language }) => language === chosen) ?? methods[0];
  // The last box the student was in. A formula field has a keyboard of its own: nothing is written while they are in one.
  const [target, setTarget] = useState<{ box: Box; typing: Typing | null } | "formula" | null>(null);
  const [phonetic, setPhonetic] = useState<Record<string, boolean>>({});
  const phoneticOn = !!shown?.phonetic && (phonetic[shown.language] ?? isOn(phoneticKey(shown.language)));
  const runs = useRef(new WeakMap<Box, Run>());
  const needed = methods.length > 0 || math;
  const touch = useMedia("(pointer: coarse)");

  const toggle = () => {
    save(OPEN, !open);
    setOpen(!open);
  };
  const latest = useLatest({ touch, toggle, table: phoneticOn ? shown!.phonetic!.table : null });

  useEffect(() => {
    if (!needed) return;
    const stop = new AbortController();
    const { signal } = stop;
    const onShortcut = (event: KeyboardEvent) => {
      if (event.defaultPrevented || !event.altKey || event.ctrlKey || event.metaKey || event.code !== "KeyK") return;
      event.preventDefault();
      latest.current.toggle();
    };
    const onFocus = ({ target }: FocusEvent) => {
      if ((target as Element).closest?.(".study math-field")) return setTarget("formula");
      const box = asBox(target);
      if (!box) return;
      const typing = typingOf(box);
      setTarget({ box, typing });
      // Until the student opens or closes it, it opens where they first write the language: a beginner finds it there.
      if (typing && !latest.current.touch && localStorage.getItem(OPEN) === null) setOpen(true);
    };
    const onKey = (event: KeyboardEvent) => {
      const box = asBox(event.target);
      if (!box) return;
      const { table } = latest.current;
      const { key, ctrlKey, metaKey, altKey } = event;
      // 229: the key that opens a composition (an IME), which does not say so itself.
      const composing = event.isComposing || event.keyCode === 229;
      if (!table || composing || typingOf(box) !== "phonetic" || ctrlKey || metaKey || altKey || !isPhoneticKey(key, table))
        return void runs.current.delete(box);
      event.preventDefault();
      const start = box.selectionStart ?? box.value.length;
      const end = box.selectionEnd ?? start;
      const last = runs.current.get(box);
      // The run goes on (s, sh, shch) while the cursor is still at its end and its text is as it was written.
      const goesOn =
        last && start === end && start === last.end && box.value.slice(last.start, last.end) === transliterate(last.raw, table);
      const from = goesOn ? last.start : start;
      const raw = (goesOn ? last.raw : "") + key;
      const text = transliterate(raw, table);
      box.setSelectionRange(from, end);
      writeInto(box, text);
      runs.current.set(box, { start: from, end: from + text.length, raw });
    };
    const onPointer = ({ target }: PointerEvent) => {
      const box = asBox(target);
      if (box) runs.current.delete(box);
    };
    window.addEventListener("keydown", onShortcut, { signal });
    document.addEventListener("focusin", onFocus, { signal });
    document.addEventListener("keydown", onKey, { signal, capture: true });
    document.addEventListener("pointerdown", onPointer, { signal, capture: true });
    return () => stop.abort();
  }, [needed, latest]);

  // One keyboard at a time: under a finger, the system's waits while this one is open.
  const written = target === "formula" ? null : target?.box;
  useEffect(() => {
    if (!touch || !open || !written) return;
    const own = written.inputMode;
    written.inputMode = "none";
    return () => {
      written.inputMode = own;
    };
  }, [touch, open, written]);

  const last = target === "formula" || (target && isOpen(target.box)) ? target : null;
  const write = (text: string, stay?: boolean) => {
    if (!last || last === "formula") return;
    runs.current.delete(last.box);
    writeInto(last.box, text, stay);
  };

  const button = needed && (
    <Button className="button button-small" title={t("inputMethod.shortcut")} aria-expanded={open} onClick={toggle}>
      <Icon svg={keyboardIcon} />
      {t("inputMethod.button")}
    </Button>
  );
  const card = needed && open && (
    <FloatingCard
      id="studyaid.keyboard"
      title={shown ? t("inputMethod.title", { language: languageName(shown.language) }) : t("inputMethod.mathTitle")}
      icon={keyboardIcon}
      size={{ w: 520, h: methods.length > 0 ? 300 : 150 }}
      onClose={toggle}
    >
      <KeyboardPanel
        methods={methods}
        shown={shown}
        onShow={setChosen}
        math={math}
        target={last && (last === "formula" ? last : (last.typing ?? "other"))}
        phonetic={phoneticOn}
        onPhonetic={(on) => {
          if (!shown) return;
          save(phoneticKey(shown.language), on);
          setPhonetic((all) => ({ ...all, [shown.language]: on }));
        }}
        onWrite={write}
      />
    </FloatingCard>
  );
  return { button, card };
}
