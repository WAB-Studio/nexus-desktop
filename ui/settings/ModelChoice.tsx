import warningIcon from "@fluentui/svg-icons/icons/warning_16_filled.svg?raw";
import { useId, type ReactNode } from "react";
import { Icon } from "../common/Icon";
import "./settings.css";

export interface Choice {
  id: string;
  name: string;
  /** What it takes to download and how it goes. */
  note: string;
  /** Why it may not be for this PC. */
  warning?: string;
  /** At the end of its row: whether it is here, or its download. */
  standing?: ReactNode;
}

/** What listens or what speaks, to choose one. */
export function ModelChoice(props: { label: string; choices: Choice[]; value: string; onChange: (id: string) => void }) {
  const { label, choices, value, onChange } = props;
  const group = useId();
  return (
    <div className="voice-models" role="radiogroup" aria-label={label}>
      {choices.map(({ id, name, note, warning, standing }) => (
        <label key={id} className="voice-model" data-chosen={id === value || undefined}>
          <input type="radio" name={group} className="check" checked={id === value} onChange={() => onChange(id)} />
          <span className="voice-model-text">
            {name}
            <span className="settings-hint">{note}</span>
            {warning && (
              <span className="voice-model-warning">
                <Icon svg={warningIcon} small />
                {warning}
              </span>
            )}
          </span>
          {standing}
        </label>
      ))}
    </div>
  );
}
