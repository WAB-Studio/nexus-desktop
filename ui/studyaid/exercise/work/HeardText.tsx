import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Credit } from "../../common/Credit";
import { WordSteps } from "../../common/WordSteps";
import { api, keys } from "../../data/client";
import { useExercise } from "../contracts";

/** What a part played, once it may be read: when the exercise is closed or, of what is said from memory, once it was said.
 * In a dictation, the student's words against it. */
export function HeardText({ part }: { part: string }) {
  const { t } = useTranslation("exercise");
  const { exercise, speech } = useExercise().detail;
  const { id } = exercise;
  const { data } = useQuery({ queryKey: keys.heardPart(id, part), queryFn: () => api.heardPart(id, part), staleTime: Infinity });
  if (!data) return null;
  const { text, language, steps, credit } = data;
  return (
    <div className="part-after rise">
      {/* Of what is said from memory, its button says what it is. */}
      {!speech?.models.includes(part) && <h3>{t("work.heard.said")}</h3>}
      <p lang={language} className="part-heard">
        {text}
      </p>
      <Credit credit={credit} />
      {steps?.some(({ op }) => op !== "same") && (
        <>
          <WordSteps
            steps={steps}
            language={language}
            label={t("work.heard.comparison")}
            sentenceWord={t("work.heard.played")}
            givenWord={t("work.heard.written")}
          />
          <p className="part-hint">{t("work.heard.legend")}</p>
        </>
      )}
    </div>
  );
}
