import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { Settings } from "../api/settings";
import "./settings.css";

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
    <div className="voice-models" role="radiogroup" aria-label={t("settings.whisperModel")}>
      {models.map((model) => {
        const { name, sizeMb } = model;
        const chosen = name === value;
        return (
          <label key={name} className="voice-model" data-chosen={chosen || undefined}>
            <input type="radio" name="whisper" className="check" checked={chosen} onChange={() => onChange(name)} />
            <span className="voice-model-text">
              Whisper {name}
              <span className="settings-hint">{t(`settings.whisperNotes.${name}`, { size: sizeMb, defaultValue: `${sizeMb} MB` })}</span>
            </span>
            {standing?.(model)}
          </label>
        );
      })}
    </div>
  );
}
