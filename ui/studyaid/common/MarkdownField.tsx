import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { TabPanel, Tabs } from "../../common/Tabs";
import { DictatedBox } from "../voice/Dictated";
import { FormatToolbar, useFormatting } from "./FormatToolbar";
import "./MarkdownField.css";
import { StudyMarkdown } from "./StudyMarkdown";
import { SuggestionBase } from "./Suggestion";

/** A Markdown text box as code hosts have it: Write, with its formatting, and Preview. */
export function MarkdownField(props: {
  /** The microphone's (`DictatedBox`). */
  place: string;
  value: string;
  onChange: (text: string) => void;
  /** Its accessible name. */
  label: string;
  placeholder?: string;
  rows?: number;
  /** It takes the focus as it appears. */
  autoFocus?: boolean;
  /** The code of the commented line: «Suggest a change» puts it in the text, and the preview shows it as replaced. */
  suggestion?: string;
}) {
  const { value, onChange, label, suggestion } = props;
  const { t } = useTranslation("settings");
  const id = useId();
  const [view, setView] = useState("write");
  const box = useRef<HTMLTextAreaElement>(null);
  const { format, suggest, onKeyDown } = useFormatting(box, value, onChange);
  // Once: a hidden screen's effects run again when it is back.
  const wanted = useRef(props.autoFocus);
  useEffect(() => {
    if (wanted.current) box.current?.focus();
    wanted.current = false;
  }, []);
  return (
    <div className="markdown-field">
      <div className="markdown-field-head">
        <Tabs
          id={id}
          label={label}
          look="segmented"
          tabs={["write", "preview"].map((tab) => ({ value: tab, label: t(`markdownField.${tab}`) }))}
          value={view}
          onChange={setView}
        />
        {view === "write" && <FormatToolbar onFormat={format} onSuggest={suggestion === undefined ? undefined : () => suggest(suggestion)} />}
      </div>
      <TabPanel tabs={id} value="write" shown={view === "write"} keep="always" focusable={false}>
        <DictatedBox
          ref={box}
          place={props.place}
          grow
          rows={props.rows ?? 4}
          className="markdown-field-box"
          aria-label={label}
          placeholder={props.placeholder}
          value={value}
          onChange={onChange}
          onKeyDown={onKeyDown}
        />
      </TabPanel>
      <TabPanel tabs={id} value="preview" shown={view === "preview"} className="markdown-field-preview">
        {value.trim() ? (
          <SuggestionBase value={suggestion ?? null}>
            <StudyMarkdown text={value} />
          </SuggestionBase>
        ) : (
          <p className="view-message">{t("markdownField.nothing")}</p>
        )}
      </TabPanel>
    </div>
  );
}
