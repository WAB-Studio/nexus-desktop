import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { Settings } from "../api/settings";
import { ModelChoice } from "./ModelChoice";

export type WhisperModel = Settings["whisperModels"][number];

/** RF-06, RF-40: Nexus's Whisper models, to choose one: what each takes to download and how it goes. */
export function WhisperModels(props: {
  models: WhisperModel[];
  value: string;
  onChange: (name: string) => void;
  /** At the end of its row: whether it is here, or its download. */
  standing?: (model: WhisperModel) => ReactNode;
}) {
  const { models, value, onChange, standing } = props;
  const { t } = useTranslation();
  return (
    <ModelChoice
      label={t("settings.whisperModel")}
      value={value}
      onChange={onChange}
      choices={models.map((model) => ({
        id: model.name,
        name: `Whisper ${model.name}`,
        note: t(`settings.whisperNotes.${model.name}`, { size: model.sizeMb, defaultValue: `${model.sizeMb} MB` }),
        standing: standing?.(model),
      }))}
    />
  );
}
