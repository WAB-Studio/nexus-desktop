import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  notificationSettings,
  onNotificationsChanged,
  setNotificationKind,
  type NotificationsView,
} from "../api/notifications";
import type { Save } from "./Settings";

/** RF-47: one switch per kind of notification or prompt, and the tray's mute while it lasts. */
export function Notifications({ save }: { save: Save }) {
  const { t, i18n } = useTranslation();
  const [view, setView] = useState<NotificationsView | null>(null);

  useEffect(() => {
    notificationSettings().then(setView, () => {});
    const unlisten = onNotificationsChanged(setView);
    return () => {
      unlisten.then((stop) => stop());
    };
  }, []);

  if (!view) return null;
  const muted =
    view.muted === null
      ? null
      : view.muted === "until_on"
        ? t("notifications.mutedUntilOn")
        : t("notifications.mutedUntil", {
            time: new Intl.DateTimeFormat(i18n.language, { timeStyle: "short" }).format(view.muted.until),
          });
  return (
    <fieldset className="settings-group">
      <legend>{t("notifications.title")}</legend>
      <p className="settings-hint">{t("notifications.hint")}</p>
      {muted && (
        <p className="settings-hint" role="status">
          {muted} {t("notifications.mutedHint")}
        </p>
      )}
      {view.kinds.map(({ kind, on }) => (
        <label key={kind} className="settings-module">
          <span className="settings-module-text">
            <span className="settings-module-name">{t(`notifications.kinds.${kind}`, { defaultValue: kind })}</span>
          </span>
          <input
            type="checkbox"
            role="switch"
            className="switch"
            checked={on}
            // The list follows `notifications-changed`; only an error needs showing.
            onChange={(e) => save({}, () => setNotificationKind(kind, e.target.checked))}
          />
        </label>
      ))}
    </fieldset>
  );
}
