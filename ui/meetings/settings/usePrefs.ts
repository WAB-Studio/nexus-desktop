import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { errorCode } from "../../api/errors";
import {
  meetingsSettings,
  setMeetingsSettings,
  type MeetingsPrefs,
  type MeetingsSettingsView,
} from "../../api/meetingsSettings";

/** The pages' settings: shown at once when changed; on failure, why, and what is really saved. */
export function usePrefs() {
  const [view, setView] = useState<MeetingsSettingsView | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The last change reached the core.
  const [saved, setSaved] = useState(false);
  const load = () => meetingsSettings().then(setView, (e) => setError(errorCode(e)));
  useEffect(() => {
    load();
  }, []);
  const change = (patch: Partial<MeetingsPrefs>) => {
    if (!view) return;
    const settings = { ...view.settings, ...patch };
    setView({ ...view, settings });
    setSaved(false);
    setMeetingsSettings(settings).then(
      () => {
        setError(null);
        setSaved(true);
      },
      (e) => {
        setError(errorCode(e));
        load();
      },
    );
  };
  return { view, error, saved, change, reload: load };
}

/** Millionths of a dollar, as money in the UI's language. */
export function useDollars() {
  const { i18n } = useTranslation();
  return (micros: number) =>
    (micros / 1_000_000).toLocaleString(i18n.language, { style: "currency", currency: "USD" });
}
