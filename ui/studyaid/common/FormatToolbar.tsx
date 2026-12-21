import suggestIcon from "@fluentui/svg-icons/icons/document_edit_20_regular.svg?raw";
import codeIcon from "@fluentui/svg-icons/icons/code_20_regular.svg?raw";
import linkIcon from "@fluentui/svg-icons/icons/link_20_regular.svg?raw";
import tasksIcon from "@fluentui/svg-icons/icons/task_list_ltr_20_regular.svg?raw";
import boldIcon from "@fluentui/svg-icons/icons/text_bold_20_regular.svg?raw";
import bulletsIcon from "@fluentui/svg-icons/icons/text_bullet_list_ltr_20_regular.svg?raw";
import headingIcon from "@fluentui/svg-icons/icons/text_header_3_20_regular.svg?raw";
import italicIcon from "@fluentui/svg-icons/icons/text_italic_20_regular.svg?raw";
import numbersIcon from "@fluentui/svg-icons/icons/text_number_list_ltr_20_regular.svg?raw";
import quoteIcon from "@fluentui/svg-icons/icons/text_quote_20_regular.svg?raw";
import { useLayoutEffect, useRef, type KeyboardEvent, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../../common/Button";
import { Icon } from "../../common/Icon";
import { applyFormat, insertSuggestion, type Edit, type Format } from "../lib/markdownFormat";
import "./common.css";

const GROUPS: [Format, string][][] = [
  [
    ["heading", headingIcon],
    ["bold", boldIcon],
    ["italic", italicIcon],
    ["quote", quoteIcon],
    ["code", codeIcon],
    ["link", linkIcon],
  ],
  [
    ["bullets", bulletsIcon],
    ["numbers", numbersIcon],
    ["tasks", tasksIcon],
  ],
];
const SHORTCUTS: Record<string, Format> = { b: "bold", i: "italic", k: "link" };

/**
 * The formatting of a Markdown text box: `onKeyDown` goes on the box (Ctrl+B, Ctrl+I, Ctrl+K) and `format` and `suggest`
 * to its FormatToolbar.
 */
export function useFormatting(box: RefObject<HTMLTextAreaElement | null>, value: string, onChange: (text: string) => void) {
  // The selection is set once the box has the new text.
  const pending = useRef<Edit | null>(null);
  useLayoutEffect(() => {
    const edit = pending.current;
    if (!edit || edit.text !== value || !box.current) return;
    pending.current = null;
    box.current.focus();
    box.current.setSelectionRange(edit.start, edit.end);
  }, [box, value]);

  const apply = (change: (text: string, start: number, end: number) => Edit) => {
    if (!box.current) return;
    const edit = change(value, box.current.selectionStart, box.current.selectionEnd);
    pending.current = edit;
    onChange(edit.text);
  };
  const format = (kind: Format) => apply((text, start, end) => applyFormat(text, start, end, kind));
  return {
    format,
    /** Puts the commented line's `code` in a ```suggestion block, to edit. */
    suggest: (code: string) => apply((text, start, end) => insertSuggestion(text, start, end, code)),
    onKeyDown: (event: KeyboardEvent) => {
      const plain = (event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey;
      const kind = plain ? SHORTCUTS[event.key.toLowerCase()] : undefined;
      if (!kind) return;
      event.preventDefault();
      format(kind);
    },
  };
}

/** `onSuggest`: only on a line of code, «Suggest a change». */
export function FormatToolbar({ onFormat, onSuggest }: { onFormat: (kind: Format) => void; onSuggest?: () => void }) {
  const { t } = useTranslation("settings");
  const tool = (name: string, icon: string, onClick: () => void) => (
    <Button
      key={name}
      className="format-tool"
      aria-label={t(`markdownField.${name}`)}
      title={t(`markdownField.${name}`)}
      // The text box keeps the focus and its selection.
      onMouseDown={(event) => event.preventDefault()}
      onClick={onClick}
    >
      <Icon svg={icon} />
    </Button>
  );
  return (
    <div role="toolbar" aria-label={t("markdownField.toolbar")} className="format-toolbar">
      {GROUPS.map((group, i) => (
        <div key={i} className="format-group">
          {group.map(([kind, icon]) => tool(kind, icon, () => onFormat(kind)))}
        </div>
      ))}
      {onSuggest && <div className="format-group">{tool("suggest", suggestIcon, onSuggest)}</div>}
    </div>
  );
}
