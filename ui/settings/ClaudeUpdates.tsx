import { useTranslation } from "react-i18next";
import { errorCode } from "../api/errors";
import { setClaudeAutoUpdate, updateClaudeCode, type Settings } from "../api/settings";
import { Button } from "../common/Button";
import { Switch } from "../common/Switch";
import { useClaudeCode } from "./ClaudeModel";
import type { Save } from "./Settings";

/** RF-40: Claude Code's version, and whether Nexus keeps it up to date; by hand when it doesn't, or when it failed. */
export function ClaudeUpdates(props: { settings: Settings; save: Save; onError: (code: string) => void }) {
  const { t } = useTranslation();
  const code = useClaudeCode();
  const automatic = props.settings.claudeAutoUpdate;

  const update = () =>
    updateClaudeCode().catch((e) => {
      // A failed update shows here, as one Nexus made by itself.
      if (errorCode(e) !== "update_failed") props.onError(errorCode(e));
    });

  return (
    <>
      <p className="settings-hint">{t("settings.claudeVersion", { version: code?.version ?? "" })}</p>
      <Switch
        label={t("settings.claudeAutoUpdate")}
        checked={automatic}
        onChange={(claudeAutoUpdate) => props.save({ claudeAutoUpdate }, () => setClaudeAutoUpdate(claudeAutoUpdate))}
      />
      {code?.failed && (
        <p role="alert" className="settings-error">
          {t("settings.claudeUpdateFailed")}
        </p>
      )}
      {(!automatic || code?.failed || code?.updating) && (
        <Button className="settings-button" pending={code?.updating} onClick={() => void update()}>
          {t(code?.updating ? "settings.claudeUpdating" : "settings.claudeUpdate")}
        </Button>
      )}
    </>
  );
}
