import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { cancelReminder, moveReminder, onRemindersChanged, upcomingReminders, type Reminder } from "../api/reminders";
import { useKept } from "../common/kept";
import { formatWhen } from "../cards/when";
import { DateTimeField } from "../common/DateTimeField";

// The next ones only: a long list belongs to a question in the bar («qué recordatorios tengo»).
const SHOWN = 5;

/** RF-62: the reminders and alarms still to ring, each cancelled or moved to another time. */
export function Reminders() {
  const { t, i18n } = useTranslation();
  const [reminders, setReminders] = useKept<Reminder[]>("reminders");
  const [editing, setEditing] = useState<string | null>(null);
  // The new time being typed; Enter moves the reminder to it.
  const [moveTo, setMoveTo] = useState<number | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  const reload = () => upcomingReminders().then((list) => setReminders(list ?? []), () => setFailed(true));
  useEffect(() => {
    reload();
    const off = onRemindersChanged(reload);
    return () => {
      off.then((stop) => stop());
    };
  }, []);

  const run = (id: string, call: () => Promise<void>) => {
    setBusy(id);
    setFailed(false);
    call()
      .then(reload, () => setFailed(true))
      .finally(() => setBusy(null));
  };

  if (reminders === null) return null;
  return (
    <section className="panel" aria-labelledby="home-reminders">
      <div className="panel-header">
        <h2 id="home-reminders">{t("reminders.home.title")}</h2>
      </div>
      {failed && (
        <p className="home-notice" role="alert">
          {t("reminders.home.failed")}
        </p>
      )}
      {reminders.length === 0 && <p className="view-message">{t("reminders.home.empty")}</p>}
      {reminders.slice(0, SHOWN).map((reminder) => (
        <div key={reminder.id} className="item">
          <div className="item-text">
            <div className="item-title" id={`reminder-${reminder.id}`}>
              {reminder.text}
            </div>
            <div className="item-meta">
              {formatWhen(reminder.atMs, i18n.language, t)}
              {reminder.alarm && ` · ${t("reminders.home.alarm")}`}
              {reminder.fromClaude && ` · ${t("reminders.home.fromClaude")}`}
            </div>
          </div>
          <span className="row-actions" role="group" aria-labelledby={`reminder-${reminder.id}`}>
            {editing === reminder.id ? (
              <span
                onBlur={(event) => {
                  if (!event.currentTarget.contains(event.relatedTarget)) setEditing(null);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Escape") setEditing(null);
                }}
              >
                <DateTimeField
                  label={t("reminders.home.newTime")}
                  autoFocus
                  value={reminder.atMs}
                  disabled={busy === reminder.id}
                  onChange={setMoveTo}
                  onEnter={() => {
                    if (moveTo !== null) run(reminder.id, () => moveReminder(reminder.id, moveTo));
                    setEditing(null);
                  }}
                />
              </span>
            ) : (
              <button
                type="button"
                className="button button-small"
                disabled={busy === reminder.id}
                onClick={() => {
                  setMoveTo(null);
                  setEditing(reminder.id);
                }}
              >
                {t("reminders.home.edit")}
              </button>
            )}
            <button
              type="button"
              className="button button-small"
              disabled={busy === reminder.id}
              onClick={() => run(reminder.id, () => cancelReminder(reminder.id))}
            >
              {t("reminders.home.cancel")}
            </button>
          </span>
        </div>
      ))}
    </section>
  );
}
