import slowIcon from "@fluentui/svg-icons/icons/animal_turtle_16_regular.svg?raw";
import speakerIcon from "@fluentui/svg-icons/icons/speaker_2_16_regular.svg?raw";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { url } from "../../../api/studyaid";
import { Button } from "../../../common/Button";
import { Icon } from "../../../common/Icon";
import { Bubble } from "../../chat/Chat";
import { ActionError } from "../../common/ActionError";
import { say, SLOW } from "../../voice/sound";
import { useExercise } from "../contracts";

/** In the voice this person has all along, one of the exercise's. */
export function useLineVoice(language: string) {
  const { id } = useExercise().detail.exercise;
  return (text: string, rate = 1) => say(url`/api/exercises/${id}/speak/voice`, text, language, { rate });
}

export function PartnerLine({ text, language }: { text: string; language: string }) {
  const { t } = useTranslation("exercise");
  // What tells them it is over comes last, on a line of its own between brackets: to read, and nobody says it.
  const [line, over] = text.split(/\n+(?=[(（][^\n]*[)）]\s*$)/);
  const sayLine = useLineVoice(language);
  const [unplayable, setUnplayable] = useState(false);
  const play = async (rate?: number) => setUnplayable(!(await sayLine(text, rate)));
  return (
    <Bubble from="agent" label={t("speak.them")}>
      <p lang={language}>{line}</p>
      <div className="talk-listen">
        <Button className="button button-small button-ghost" onClick={() => void play()}>
          <Icon svg={speakerIcon} small />
          {t("speak.play")}
        </Button>
        <Button className="button button-small button-ghost" onClick={() => void play(SLOW)}>
          <Icon svg={slowIcon} small />
          {t("speak.slower")}
        </Button>
      </div>
      {over && <p className="talk-quiet">{over.trim().slice(1, -1)}</p>}
      {unplayable && <ActionError>{t("speak.unplayable")}</ActionError>}
    </Bubble>
  );
}
