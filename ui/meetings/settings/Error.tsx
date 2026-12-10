import { useTranslation } from "react-i18next";

/** A page's last failure, if any. */
export function PageError({ code }: { code: string | null }) {
  const { t } = useTranslation();
  if (!code) return null;
  return (
    <p role="alert" className="settings-error">
      {t(`meetingsSettings.errors.${code}`, { defaultValue: t("meetingsSettings.errors.failed") })}
    </p>
  );
}
