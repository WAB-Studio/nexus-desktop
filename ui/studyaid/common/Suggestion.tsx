import suggestIcon from "@fluentui/svg-icons/icons/document_edit_20_regular.svg?raw";
import { createContext, use } from "react";
import { useTranslation } from "react-i18next";
import { Icon } from "../../common/Icon";
import { Wide } from "../../markdown/Wide";
import "./common.css";

/** The code of the line a review comment is on: its ```suggestion blocks show it as the lines they replace. */
export const SuggestionBase = createContext<string | null>(null);

/** A ```suggestion block of a review comment: the commented line, when known, removed, and the proposed code added. */
export function Suggestion({ code }: { code: string }) {
  const { t } = useTranslation("settings");
  const base = use(SuggestionBase);
  return (
    <div className="suggestion">
      <p className="suggestion-title">
        <Icon svg={suggestIcon} small /> {t("markdownField.suggested")}
      </p>
      <Wide as="div" className="suggestion-lines">
        {base?.split("\n").map((line, i) => (
          <del key={i} className="diff-line">
            {line}
          </del>
        ))}
        {code.split("\n").map((line, i) => (
          <ins key={i} className="diff-line">
            {line}
          </ins>
        ))}
      </Wide>
    </div>
  );
}
