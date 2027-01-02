import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Listen } from "../../common/Listen";
import { api, media } from "../../data/client";
import { saySystem } from "../../lib/systemVoice";
import { isStopped, playSound } from "../../voice/sound";
import { Take } from "../../voice/Take";
import { useExercise } from "../contracts";
import { Unheard } from "../submission/Report";
import { HeardText } from "./HeardText";
import { PartCard, type PartProps } from "./PartCard";

/** An answer said aloud: a take, as it was understood. One said from memory is practice: nobody grades it, and how it is
 * said can be heard once the student said it. */
export function SpeechPart({ part, onChange, readOnly }: PartProps) {
  const { t, i18n } = useTranslation("exercise");
  const { closed, detail } = useExercise();
  const { speech, targetLanguage } = detail;
  const { final, recordings = [], takes = 0 } = part;
  const practice = !!speech?.models.includes(part.id);
  const [path, setPath] = useState<string>();
  const [heard, setHeard] = useState(false);
  return (
    <PartCard part={part}>
      {practice && !closed && <p className="part-hint">{t("take.fromMemory")}</p>}
      {readOnly && !takes && <p className="part-hint">{t("work.notAnswered")}</p>}
      <Take
        place={`speech/${detail.exercise.id}/${part.id}`}
        language={speech?.language ?? targetLanguage ?? i18n.language}
        said={takes ? { recording: recordings.at(-1) ?? "", seconds: 0, text: final, takes, path } : null}
        readOnly={readOnly}
        unable={<Unheard part={part.id} what="say" />}
        onSaid={({ recording, text, takes, path }) => {
          // Sent or closed while it recorded: the work is as it was then.
          if (readOnly) return;
          setPath(path);
          onChange((part) => ({ ...part, recordings: [recording], takes, final: text }));
        }}
        // Sent before it is heard, it is graded by its recording.
        onKept={(recording) => !readOnly && onChange((part) => ({ ...part, recordings: [recording], final: "" }))}
      >
        {practice && (takes > 0 || closed) && <Model part={part.id} onHeard={() => setHeard(true)} />}
      </Take>
      {practice && (heard || closed) && <HeardText part={part.id} />}
    </PartCard>
  );
}

/** How it is said. */
function Model({ part, onHeard }: { part: string; onHeard: () => void }) {
  const { t } = useTranslation("exercise");
  const { detail, flush } = useExercise();
  const { id } = detail.exercise;
  const [problem, setProblem] = useState<string | null>(null);
  const play = async () => {
    setProblem(null);
    try {
      // The server gives it once it has the take.
      await flush();
    } catch (error) {
      return setProblem((error as Error).message);
    }
    onHeard();
    try {
      await playSound(media.part(id, part));
    } catch (error) {
      if (isStopped(error)) return;
      const said = await api.heardPart(id, part).then(({ text, language }) => saySystem(text, language), () => false);
      if (!said) setProblem(t("work.heard.unplayable"));
    }
  };
  return (
    <>
      <Listen className="button button-small" play={play}>
        {t("take.model")}
      </Listen>
      {problem && (
        <p role="alert" className="part-bad">
          {problem}
        </p>
      )}
    </>
  );
}
