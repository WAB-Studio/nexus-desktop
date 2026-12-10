import { useState } from "react";
import { useTranslation } from "react-i18next";
import eyeIcon from "@fluentui/svg-icons/icons/eye_20_regular.svg?raw";
import eyeOffIcon from "@fluentui/svg-icons/icons/eye_off_20_regular.svg?raw";
import type { Card, Command } from "../api/interpret";
import type { Edit } from "./Field";

interface Props {
  id: string;
  path: string;
  value: string;
  onEdit: Edit;
  onSave: () => void;
}

// RNF-09: a password or a key shows as dots until the eye shows it. Shown or not it stays inside the input, whose
// accessible name is its label, so the test MCP's ui_tree never reads it.
export function SecretField({ id, path, value, onEdit, onSave }: Props) {
  const { t } = useTranslation();
  const [shown, setShown] = useState(false);
  return (
    <span className="card-date">
      <input
        id={id}
        type={shown ? "text" : "password"}
        className="card-input"
        defaultValue={value}
        autoComplete="off"
        spellCheck={false}
        onChange={(event) => onEdit(path, event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== "Enter") return;
          event.preventDefault();
          onSave();
        }}
      />
      <button
        type="button"
        className="card-date-button"
        aria-label={t("bar.showSecret")}
        title={t("bar.showSecret")}
        aria-pressed={shown}
        onClick={() => setShown((shown) => !shown)}
      >
        <span aria-hidden dangerouslySetInnerHTML={{ __html: shown ? eyeOffIcon : eyeIcon }} />
      </button>
    </span>
  );
}

/** RNF-09: the card's command for the test MCP's `read_state`, each secret's value masked. */
export function maskSecrets(card: Card): Command {
  const payload = Object.fromEntries(
    Object.entries(card.command.payload).map(([key, value]) => [key, card.formats[key]?.kind === "secret" ? "••••••" : value]),
  );
  return { ...card.command, payload };
}
