import rightIcon from "@fluentui/svg-icons/icons/checkmark_circle_16_regular.svg?raw";
import wrongIcon from "@fluentui/svg-icons/icons/dismiss_circle_16_regular.svg?raw";
import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../../../common/Button";
import { Icon } from "../../../common/Icon";
import { RadioGroup, type Option } from "../../../common/RadioGroup";
import { StudyMarkdown } from "../../common/StudyMarkdown";
import { optionState } from "../../lib/diagnosticResults";
import { mathName } from "../../lib/mathName";
import { PartCard, type PartProps } from "./PartCard";

/** One of several: its answer is the option's place. */
export function ChoicePart({ part, onChange, readOnly, result: given }: PartProps) {
  const { t } = useTranslation("exercise");
  const result = given?.kind === "choice" ? given : undefined;
  const group = useRef<HTMLDivElement>(null);
  const choices = (part.options ?? []).map((option, index): Option<string> => {
    const state = optionState(result, index);
    const chosen = result?.chosen === index;
    return {
      value: String(index),
      label: <StudyMarkdown math text={option} />,
      name: mathName(option),
      // Only what they chose is boxed; the right one they did not is just marked.
      tone: state === "wrong" ? "wrong" : state && chosen ? "right" : undefined,
      note: state && (
        <span className={`part-mark ${state === "wrong" ? "part-bad" : "part-good"}`}>
          <Icon svg={state === "wrong" ? wrongIcon : rightIcon} small />
          {t(state === "wrong" ? "work.yourAnswer" : chosen ? "work.yourAnswerCorrect" : "work.correctAnswer")}
        </span>
      ),
    };
  });
  return (
    <PartCard part={part}>
      <div ref={group}>
        <RadioGroup
          label={t("work.optionsLabel", { part: part.id })}
          value={part.final}
          choices={choices}
          disabled={readOnly}
          onChange={(final) => onChange((part) => ({ ...part, final }))}
        />
      </div>
      {result && (
        <div className="part-after rise">
          {result.chosen === null && <p className="part-hint">{t("work.notAnswered")}</p>}
          <StudyMarkdown math text={result.explain} />
        </div>
      )}
      {!readOnly && part.final !== "" && (
        <Button
          className="button button-small button-ghost rise"
          onClick={() => {
            // This button goes with the choice.
            group.current!.querySelector("input")?.focus();
            onChange((part) => ({ ...part, final: "" }));
          }}
        >
          {t("work.clearChoice")}
        </Button>
      )}
    </PartCard>
  );
}
