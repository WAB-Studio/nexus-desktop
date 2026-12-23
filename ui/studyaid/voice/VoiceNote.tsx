import { useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Saving } from "../../common/Button";
import { ActionError } from "../common/ActionError";
import { askAgain, useVoices } from "./voices";
import "./voice.css";

/** Beside what sounds in a language: its voice is still coming, did not come, or does not exist. Nothing once it is here. */
export function VoiceNote({ language }: { language: string }) {
  const { t, i18n } = useTranslation();
  const queries = useQueryClient();
  const voices = useVoices(language);
  if (!voices) return null;
  const { state, percent } = voices;
  if (state === "failed") return <ActionError onRetry={() => void askAgain(queries)}>{t("studyaid.view.voice.failed")}</ActionError>;
  return (
    <p className="voice-note">
      {state === "none" ? (
        t("studyaid.view.voice.none")
      ) : (
        <Saving>
          {t("studyaid.view.voice.coming")}
          {percent !== undefined && <span aria-hidden> {(percent / 100).toLocaleString(i18n.language, { style: "percent" })}</span>}
        </Saving>
      )}
    </p>
  );
}
