import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { CodeEditor } from "../../../common/code/CodeEditor";
import { EDITOR_LANGUAGE } from "../../lib/editorLanguage";
import { OpenResult } from "./DiagnosticResults";
import { PartCard, type PartProps } from "./PartCard";

/** An answer in code, which is read, not run. */
export function CodePart({ part, onChange, readOnly, result }: PartProps) {
  const { t } = useTranslation("exercise");
  const { id, final } = part;
  const language = part.language && (EDITOR_LANGUAGE[part.language] ?? "plaintext");
  const files = useMemo(() => [{ path: id, text: final, language, readOnly }], [id, final, language, readOnly]);
  return (
    <PartCard part={part}>
      <div className="part-code">
        <CodeEditor
          label={t("work.answerLabel", { part: id })}
          hint={t(readOnly ? "pr.readOnly" : "editor.leaveHint")}
          files={files}
          path={id}
          onChange={(_, final) => onChange((part) => ({ ...part, final }))}
        />
      </div>
      {!readOnly && <p className="part-hint">{t("work.codeNotRun")}</p>}
      {result?.kind === "open" && <OpenResult result={result} />}
    </PartCard>
  );
}
