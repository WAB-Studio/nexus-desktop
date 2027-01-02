// Text said instead of typed: in the student's language, or in a chat, in the one the course teaches too.
import { useState, type ComponentProps } from "react";
import { useTranslation } from "react-i18next";
import { LOCALE_IDS, LOCALES } from "studyaid-client/i18n";
import { Picker } from "../../common/Picker";
import { TextBox } from "../../common/TextBox";
import type { Dictation } from "../chat/Composer";
import { languageName } from "../keyboard/typing";
import { useLatest } from "../lib/useLatest";
import { MicButton, WithMic } from "./MicButton";
import { useMicrophone } from "./useMicrophone";

/** After what was written, whatever was typed meanwhile included. */
export const joinSpoken = (before: string, said: string) => (before && !/\s$/.test(before) ? `${before} ${said}` : before + said);

/** `false`: it was not taken, and what was said waits. */
type OnChange = (text: string) => void | boolean;

function useDictation(place: string, value: string, onChange: OnChange, language: string, off?: boolean) {
  const { t } = useTranslation("settings");
  const latest = useLatest({ value, onChange });
  return useMicrophone({
    place,
    language,
    dictation: true,
    off,
    onHeard: ({ heard }) => {
      const said = heard.text.trim();
      if (!said) return t("dictation.error.no-speech");
      const { value, onChange } = latest.current;
      return onChange(joinSpoken(value, said));
    },
  });
}

/** A box for the student's own words, typed or said in their language. `place`: the microphone's. */
export function DictatedBox(
  props: Omit<ComponentProps<typeof TextBox>, "value" | "onChange"> & { place: string; value: string; onChange: OnChange },
) {
  const { place, value, onChange, ...rest } = props;
  const { i18n } = useTranslation();
  const off = rest.readOnly || rest.disabled;
  const mic = useDictation(place, value, onChange, i18n.language, off);
  const box = <TextBox {...rest} value={value} onChange={(event) => onChange(event.target.value)} />;
  return off ? box : <WithMic mic={mic}>{box}</WithMic>;
}

const primary = (tag: string) => tag.split("-")[0];

/** The voice input of a chat's box. `place`: the microphone's. `target`: the language the course teaches (BCP-47), first of those it may be said in;
 * the student's is the one until they choose, and their choice is this PC's. */
export function useChatDictation(place: string, value: string, onChange: (text: string) => void, options: { target?: string | null; disabled?: boolean } = {}): Dictation {
  const { target, disabled } = options;
  const { t, i18n } = useTranslation("settings");
  const locales = LOCALE_IDS.filter((locale) => !target || locale !== primary(target));
  const choices = [
    ...(target ? [{ value: target, label: languageName(target) }] : []),
    ...locales.map((locale) => ({ value: locale as string, label: LOCALES[locale], lang: locale })),
  ];
  const key = `studyaid.dictation.${target ?? ""}`;
  const [chosen, setChosen] = useState(() => localStorage.getItem(key));
  const language = [chosen, i18n.language].map((tag) => choices.find(({ value }) => value === tag)?.value).find(Boolean) ?? choices[0].value;
  const mic = useDictation(place, value, onChange, language, disabled);
  return {
    button: (
      <>
        <Picker
          label={t("dictation.language")}
          value={language}
          choices={choices}
          disabled={disabled || mic.state !== "idle"}
          onChange={(language) => {
            localStorage.setItem(key, language);
            setChosen(language);
          }}
        />
        <MicButton mic={mic} />
      </>
    ),
    listening: mic.state === "listening",
    busy: mic.state !== "idle",
    problem: mic.problem,
    stop: mic.stop,
  };
}
