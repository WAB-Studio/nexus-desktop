import slowIcon from "@fluentui/svg-icons/icons/animal_turtle_16_regular.svg?raw";
import speakerIcon from "@fluentui/svg-icons/icons/speaker_2_16_regular.svg?raw";
import { useTranslation } from "react-i18next";
import type { ConversationTurn } from "studyaid-client/api";
import { Button, Spinner } from "../../../common/Button";
import { Icon } from "../../../common/Icon";
import { Bubble } from "../../chat/Chat";
import { ActionError } from "../../common/ActionError";
import { SLOW } from "../../voice/sound";
import type { PartnerVoice } from "./usePartnerVoice";

/** What tells the student that it is over comes last, on a line of its own between brackets: to read, and nobody says it. */
export function lineOf(text: string): { line: string; over?: string } {
  const [line, over] = text.split(/\n+(?=[(（][^\n]*[)）]\s*$)/);
  return { line, over: over?.trim().slice(1, -1) };
}

export function PartnerLine({ turn, language, voice }: { turn: ConversationTurn; language: string; voice: PartnerVoice }) {
  const { t } = useTranslation("exercise");
  const state = voice.stateOf(turn);
  return (
    <Bubble from="agent" label={t("speak.them")}>
      <p lang={language}>{lineOf(turn.text).line}</p>
      <div className="talk-listen">
        <Button className="button button-small button-ghost" onClick={() => void voice.play(turn)}>
          {state === "coming" ? <Spinner /> : <Icon svg={speakerIcon} small />}
          {t("speak.play")}
        </Button>
        <Button className="button button-small button-ghost" onClick={() => void voice.play(turn, SLOW)}>
          <Icon svg={slowIcon} small />
          {t("speak.slower")}
        </Button>
      </div>
      {state === "unplayable" && <ActionError>{t("speak.unplayable")}</ActionError>}
    </Bubble>
  );
}
