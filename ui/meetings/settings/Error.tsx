import { useTranslation } from "react-i18next";

/** A page's last failure, if any; else "Saved." after a change, as the rest of Settings says it. */
export function PageError({ code, saved = false }: { code: string | null; saved?: boolean }) {
  const { t } = useTranslation();
  if (!code)
    return saved ? (
      <p role="status" className="settings-hint">
        {t("settings.saved")}
      </p>
    ) : null;
  return (
    <p role="alert" className="settings-error">
      {t(`meetingsSettings.errors.${code}`, { defaultValue: t("meetingsSettings.errors.failed") })}
    </p>
  );
}
