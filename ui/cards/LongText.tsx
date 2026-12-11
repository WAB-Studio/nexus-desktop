import editIcon from "@fluentui/svg-icons/icons/edit_20_regular.svg?raw";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Markdown } from "../markdown/Markdown";
import type { Edit } from "./edit";
import { Icon } from "../common/Icon";

interface Props {
  id: string;
  path: string;
  value: string;
  onEdit: Edit;
  onSave: () => void;
}

// A note's text reads as Markdown; Edit, or a click on the text, shows its source, and leaving the source renders it
// again. In the source Enter is a new line and Ctrl+Enter saves.
export function LongText({ id, path, value, onEdit, onSave }: Props) {
  const { t } = useTranslation();
  const [text, setText] = useState(value);
  const [editing, setEditing] = useState(value.trim() === "");
  // Opened by the person, not by an empty text on arrival: then the source takes the keyboard.
  const [opened, setOpened] = useState(false);
  const edit = () => {
    setOpened(true);
    setEditing(true);
  };

  if (editing)
    return (
      <textarea
        id={id}
        className="card-input card-text"
        value={text}
        autoFocus={opened}
        onChange={(event) => {
          setText(event.target.value);
          onEdit(path, event.target.value);
        }}
        onBlur={() => setEditing(text.trim() === "")}
        onKeyDown={(event) => {
          if (event.key !== "Enter" || !event.ctrlKey) return;
          event.preventDefault();
          onSave();
        }}
      />
    );
  return (
    <div className="card-text card-preview">
      {/* A click on a link opens it; anywhere else it edits. The button is the keyboard's way in. */}
      <div onClick={(event) => (event.target as HTMLElement).closest("a") || edit()}>
        <Markdown text={text} />
      </div>
      <button type="button" id={id} className="card-icon-button card-preview-edit" title={t("bar.edit")} aria-label={t("bar.edit")} onClick={edit}>
        <Icon svg={editIcon} />
      </button>
    </div>
  );
}
