import { useEffect, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { setDeepgramKey } from "../api/meetings";
import { meetingsSettings } from "../api/meetingsSettings";
import { Button } from "../common/Button";
import { useAction } from "../common/useAction";

// RF-30: the Deepgram key for meeting transcription, kept only in the credential store (RNF-05). As Meeting
// Transcriber's card: the box, Save, and whether a key is saved with Remove.
export function DeepgramKey() {
  const { t } = useTranslation();
  const [key, setKey] = useState("");
  const [hasKey, setHasKey] = useState<boolean | null>(null);
  const [failed, setFailed] = useState(false);

  const load = () => meetingsSettings().then((view) => setHasKey(view.hasDeepgramKey), () => setHasKey(null));
  useEffect(() => {
    load();
  }, []);

  const storing = useAction(async (value: string) => {
    try {
      await setDeepgramKey(value);
      setKey("");
      setFailed(false);
    } catch {
      setFailed(true);
    }
    await load();
  });
  const store = (value: string) => void storing.run(value);

  const save = (event: FormEvent) => {
    event.preventDefault();
    if (key.trim()) store(key);
  };

  return (
    <section className="settings-group" aria-label={t("meetings.deepgram.title")}>
      <h2>{t("meetings.deepgram.title")}</h2>
      <p className="settings-hint">{t("meetings.deepgram.help")}</p>
      {/* A form, so Enter in the box saves too. */}
      <form className="settings-row" onSubmit={save}>
        <input
          type="password"
          className="settings-input"
          aria-label={t("meetings.deepgram.title")}
          value={key}
          onChange={(event) => setKey(event.target.value)}
        />
        <Button type="submit" className="settings-button" disabled={!key.trim()} pending={storing.pending}>
          {t("meetings.deepgram.save")}
        </Button>
      </form>
      {hasKey !== null && (
        <div className="settings-row" role="status">
          <span className="settings-hint">{t(hasKey ? "meetings.deepgram.saved" : "meetings.deepgram.none")}</span>
          {hasKey && (
            <Button
              className="settings-button"
              aria-label={t("meetings.deepgram.removeLong")}
              pending={storing.pending}
              onClick={() => store("")}
            >
              {t("meetings.deepgram.remove")}
            </Button>
          )}
        </div>
      )}
      {failed && (
        <p role="alert" className="settings-error">
          {t("meetings.deepgram.failed")}
        </p>
      )}
    </section>
  );
}
