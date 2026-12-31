import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { claudeCode, onClaudeCodeChanged, type ClaudeCode } from "../api/settings";
import { Picker } from "../common/Picker";

/** The PC's Claude Code; `null` until the core says what it knows. */
export function useClaudeCode() {
  const [code, setCode] = useState<ClaudeCode | null>(null);
  useEffect(() => {
    // Listening first: what it reads again comes as the event, which its first answer never replaces.
    const unlisten = onClaudeCodeChanged(setCode);
    void unlisten.then(claudeCode).then(
      (first) => setCode((known) => known ?? first),
      () => {},
    );
    return () => void unlisten.then((stop) => stop());
  }, []);
  return code;
}

/** RF-40: the one model picker, a family each: whoever picks Opus gets the newest one Claude Code has. */
export function ClaudeModel(props: { label: string; value: string; onChange: (family: string) => void }) {
  const { t } = useTranslation();
  const models = useClaudeCode()?.models ?? [{ family: props.value, version: null }];
  return (
    <Picker
      {...props}
      choices={models.map(({ family, version }) => {
        const name = t(`settings.models.${family}`, { defaultValue: family });
        return { value: family, label: version ? t("settings.modelToday", { name, version }) : name };
      })}
    />
  );
}
