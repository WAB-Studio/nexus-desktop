import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { removeDeepgramKey, setDeepgramKey } from "../api/meetings";
import { meetingsSettings } from "../api/meetingsSettings";
import { Button } from "../common/Button";
import { useAction } from "../common/useAction";

// RF-30: the Deepgram key for meeting transcription, kept only in the credential store (RNF-05). A saved key shows as
// dots with Change and Remove; it is never read back.
export function DeepgramKey({ children }: { children?: ReactNode }) {
  const { t } = useTranslation();
  const [key, setKey] = useState("");
  // `undefined` while loading; `null` when the credential store couldn't be read: never shown as "no key".
  const [hasKey, setHasKey] = useState<boolean | null | undefined>(undefined);
  const [changing, setChanging] = useState(false);
  const [failed, setFailed] = useState(false);

  const load = () =>
    meetingsSettings().then(
      (view) => setHasKey(view.hasDeepgramKey),
      () => setHasKey(null),
    );
  useEffect(() => {
    load();
  }, []);

  const storing = useAction(async (change: () => Promise<void>) => {
    try {
      await change();
      setKey("");
      setChanging(false);
      setFailed(false);
    } catch {
      setFailed(true);
    }
    await load();
  });
  const store = (change: () => Promise<void>) => void storing.run(change);

  const save = (event: FormEvent) => {
    event.preventDefault();
    if (key.trim()) store(() => setDeepgramKey(key));
  };
  const title = t("meetings.deepgram.title");

  return (
    <section className="settings-group" aria-label={title}>
      <h2>{title}</h2>
      {hasKey && !changing ? (
        <div className="settings-row">
          <input className="settings-input" aria-label={title} value="••••••••••••••••" readOnly />
          <button type="button" className="settings-button" onClick={() => setChanging(true)}>
            {t("meetings.deepgram.change")}
          </button>
          <Button
            className="settings-button"
            aria-label={t("meetings.deepgram.removeLong")}
            pending={storing.pending}
            onClick={() => store(removeDeepgramKey)}
          >
            {t("meetings.deepgram.remove")}
          </Button>
        </div>
      ) : (
        hasKey !== undefined && (
          // A form, so Enter in the box saves too.
          <form className="settings-row" onSubmit={save}>
            <input
              type="password"
              className="settings-input"
              aria-label={title}
              autoComplete="off"
              autoFocus={changing}
              value={key}
              onChange={(event) => setKey(event.target.value)}
            />
            <Button type="submit" className="settings-button" disabled={!key.trim()} pending={storing.pending}>
              {t("meetings.deepgram.save")}
            </Button>
            {changing && (
              <button
                type="button"
                className="settings-button"
                onClick={() => {
                  setChanging(false);
                  setKey("");
                }}
              >
                {t("meetings.deepgram.cancel")}
              </button>
            )}
          </form>
        )
      )}
      {hasKey === null && (
        <p role="alert" className="settings-error">
          {t("meetings.deepgram.unreadable")}
        </p>
      )}
      {failed && (
        <p role="alert" className="settings-error">
          {t("meetings.deepgram.failed")}
        </p>
      )}
      {children}
    </section>
  );
}
