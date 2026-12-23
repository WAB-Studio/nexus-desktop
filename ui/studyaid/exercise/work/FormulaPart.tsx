import addIcon from "@fluentui/svg-icons/icons/add_16_regular.svg?raw";
import removeIcon from "@fluentui/svg-icons/icons/dismiss_16_regular.svg?raw";
import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useTranslation } from "react-i18next";
import { decimalSeparator } from "studyaid-client/i18n";
import { Button } from "../../../common/Button";
import { FormulaField } from "../../../common/formula/FormulaField";
import { Icon } from "../../../common/Icon";
import { PartCard, type PartProps } from "./PartCard";

/** Steps, each checked against the one before, and a final formula. */
export function FormulaPart({ part, onChange, readOnly }: PartProps) {
  const { t, i18n } = useTranslation("exercise");
  // A step's own key, so that removing one leaves the others' fields as they are. The file has only their texts.
  const [keys, setKeys] = useState(() => part.steps.map((_, index) => index));
  const next = useRef(part.steps.length);
  const add = useRef<HTMLButtonElement>(null);
  const steps = useRef<HTMLOListElement>(null);
  const field = (label: string, placeholder: string, value: string, change: (latex: string) => void) => (
    <FormulaField
      value={value}
      onChange={change}
      readOnly={readOnly}
      label={label}
      placeholder={placeholder}
      decimal={decimalSeparator(i18n.language)}
      language={i18n.language}
      texts={{ latex: t("work.editLatex"), formula: t("work.formulaEditor"), preview: t("work.preview") }}
    />
  );
  return (
    <PartCard part={part}>
      <div className="part-steps">
        {part.steps.length > 0 && <h3>{t("work.steps")}</h3>}
        {part.steps.length > 0 && (
          <ol ref={steps}>
            {part.steps.map((step, index) => (
              <li key={keys[index]} className="rise">
                <span className="part-step-number" aria-hidden>
                  {index + 1}
                </span>
                {field(t("work.stepLabel", { part: part.id, step: index + 1 }), t("work.stepPlaceholder"), step, (latex) =>
                  onChange((part) => ({ ...part, steps: part.steps.map((old, at) => (at === index ? latex : old)) })),
                )}
                {!readOnly && (
                  <Button
                    className="button button-icon button-ghost"
                    aria-label={t("work.removeStep", { part: part.id, step: index + 1 })}
                    title={t("work.removeStep", { part: part.id, step: index + 1 })}
                    onClick={() => {
                      // This button goes with its step.
                      add.current!.focus();
                      setKeys(keys.toSpliced(index, 1));
                      onChange((part) => ({ ...part, steps: part.steps.toSpliced(index, 1) }));
                    }}
                  >
                    <Icon svg={removeIcon} small />
                  </Button>
                )}
              </li>
            ))}
          </ol>
        )}
        {!readOnly && (
          <Button
            ref={add}
            className="button button-small button-ghost"
            onClick={() => {
              // To write in it at once.
              flushSync(() => {
                setKeys([...keys, next.current++]);
                onChange((part) => ({ ...part, steps: [...part.steps, ""] }));
              });
              steps.current?.querySelector<HTMLElement>("li:last-child math-field")?.focus();
            }}
          >
            <Icon svg={addIcon} small />
            {t("work.addStep")}
          </Button>
        )}
      </div>
      <div className="part-after">
        <h3>{t("work.final")}</h3>
        {field(t("work.finalLabel", { part: part.id }), t("work.finalPlaceholder"), part.final, (final) => onChange((part) => ({ ...part, final })))}
      </div>
    </PartCard>
  );
}
