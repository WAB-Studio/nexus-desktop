import { useState } from "react";
import { useTranslation } from "react-i18next";
import { capital, type InputMethod } from "studyaid-client/input-methods";
import { Button } from "../../common/Button";
import { RadioGroup } from "../../common/RadioGroup";
import { Switch } from "../../common/Switch";
import "./keyboard.css";
import { PinyinPicker } from "./PinyinPicker";
import { languageName, type Typing } from "./typing";

export type Method = InputMethod & { language: string };

/** What a text box may need of maths (n², √2, a ≤ b). */
const MATHS = ["²", "³", "^", "√", "π", "·", "×", "÷", "±", "≤", "≥", "≠", "∞"];

export function KeyboardPanel(props: {
  methods: Method[];
  /** The one on screen; none in a page that only writes maths. */
  shown: Method | undefined;
  onShow: (language: string) => void;
  math: boolean;
  /** How the box the keys write in is typed; `null` when there is none yet. */
  target: Typing | "other" | "formula" | null;
  phonetic: boolean;
  onPhonetic: (on: boolean) => void;
  /** `stay`: the focus stays where it is. */
  onWrite: (text: string, stay?: boolean) => void;
}) {
  const { methods, shown, target, phonetic, onWrite } = props;
  const { t } = useTranslation("exercise");
  const [shift, setShift] = useState(false);
  // Why the keys write nowhere, or phonetic typing, which is on, does not act.
  const note =
    target === null ? "noBox" : target === "formula" ? "formula" : phonetic && { keys: "keysOnly", other: "noPhonetic", phonetic: null }[target];
  return (
    <div className="keyboard" data-keyboard>
      {methods.length > 1 && (
        <RadioGroup
          inline
          label={t("inputMethod.button")}
          value={shown!.language}
          choices={methods.map(({ language }) => ({ value: language, label: languageName(language) }))}
          onChange={props.onShow}
        />
      )}
      {shown?.pinyin && <PinyinPicker onPick={onWrite} />}
      {shown && shown.letters.length > 0 && (
        <div role="group" aria-label={t("inputMethod.keys", { language: languageName(shown.language) })} className="keyboard-keys">
          {shown.letters.map((letter) => (
            <Key key={letter} text={shift ? capital(letter) : letter} lang={shown.language} onWrite={onWrite} />
          ))}
          {shown.letters.some((letter) => capital(letter) !== letter) && (
            <Button className="button button-small" aria-pressed={shift} onMouseDown={(event) => event.preventDefault()} onClick={() => setShift(!shift)}>
              {t("inputMethod.shift")}
            </Button>
          )}
        </div>
      )}
      {props.math && (
        <div role="group" aria-label={t("inputMethod.mathKeys")} className="keyboard-keys">
          {MATHS.map((sign) => (
            <Key key={sign} text={sign} onWrite={onWrite} />
          ))}
        </div>
      )}
      {note && <p className="keyboard-note rise">{t(`inputMethod.${note}`)}</p>}
      {shown?.phonetic && (
        <>
          <Switch
            label={t("inputMethod.phonetic", { from: shown.phonetic.example[0], to: shown.phonetic.example[1] })}
            checked={phonetic}
            onChange={props.onPhonetic}
          />
          {phonetic && (
            <div role="group" aria-label={t("inputMethod.table")}>
              <dl className="keyboard-table rise">
                {shown.phonetic.table.map(([from, to]) => (
                  <div key={from}>
                    <dt className="mono">{from}</dt>
                    <dd lang={shown.language}>{to}</dd>
                  </div>
                ))}
              </dl>
            </div>
          )}
        </>
      )}
    </div>
  );
}

/** Pressed, it leaves the box's focus, cursor and selection where they are. */
const Key = ({ text, lang, onWrite }: { text: string; lang?: string; onWrite: (text: string) => void }) => (
  <Button className="button button-small keyboard-key" lang={lang} onMouseDown={(event) => event.preventDefault()} onClick={() => onWrite(text)}>
    {text}
  </Button>
);
