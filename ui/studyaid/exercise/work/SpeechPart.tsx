import { useTranslation } from "react-i18next";
import { TextBox } from "../../../common/TextBox";
import { SpokenBox } from "../../voice/SpokenBox";
import { useExercise } from "../contracts";
import { PartCard, type PartProps } from "./PartCard";

/** An answer said aloud, in the language of the course: its text, which the student corrects, and its recordings. */
export function SpeechPart({ part, onChange, readOnly }: PartProps) {
  const { t } = useTranslation("exercise");
  const { targetLanguage } = useExercise().detail;
  const write = (final: string) => onChange((part) => ({ ...part, final }));
  const box = { "aria-label": t("work.answerLabel", { part: part.id }), placeholder: t(targetLanguage ? "work.speech.placeholder" : "work.answerPlaceholder"), value: part.final, readOnly };
  return (
    <PartCard part={part}>
      {targetLanguage ? (
        <SpokenBox
          {...box}
          language={targetLanguage}
          onChange={write}
          onRecorded={(recording) => onChange((part) => ({ ...part, recordings: [...new Set([...(part.recordings ?? []), recording])] }))}
        />
      ) : (
        <TextBox {...box} onChange={(event) => write(event.target.value)} />
      )}
    </PartCard>
  );
}
