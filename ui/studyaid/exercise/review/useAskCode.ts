import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import type { CodeEditorProps } from "../../../common/code/CodeEditor";
import { useTutor } from "../contracts";

/** What the code of a change offers for what is selected in it: asking the tutor, as «PR · <file>». */
export function useAskCode(): CodeEditorProps["onSelection"] {
  const { t } = useTranslation(["exercise", "catalog"]);
  const { ask } = useTutor();
  return useMemo(
    () => ({
      label: t("editor.askTutor"),
      run: ({ path, text, language }) => ask({ text, source: `${t("uiLabels.pr", { ns: "catalog" })} · ${path}`, language }),
    }),
    [t, ask],
  );
}
