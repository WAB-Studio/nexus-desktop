import { useTranslation } from "react-i18next";
import { TextBox } from "../../../common/TextBox";
import { useExercise } from "../contracts";
import { PartCard, type PartProps } from "./PartCard";

/** A sentence that plays, written as it was heard: no voice and nothing that corrects it. */
export function DictationPart({ part, onChange, readOnly }: PartProps) {
  const { t } = useTranslation("exercise");
  const { targetLanguage } = useExercise().detail;
  return (
    <PartCard part={part}>
      <TextBox
        lang={targetLanguage ?? undefined}
        aria-label={t("work.answerLabel", { part: part.id })}
        placeholder={t("work.heard.placeholder")}
        value={part.final}
        readOnly={readOnly}
        autoCorrect="off"
        autoCapitalize="off"
        autoComplete="off"
        onChange={(event) => onChange((part) => ({ ...part, final: event.target.value }))}
      />
    </PartCard>
  );
}
