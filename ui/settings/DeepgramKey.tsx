import { useState } from "react";
import { useTranslation } from "react-i18next";
import { errorCode } from "../api/errors";
import { setDeepgramKey } from "../api/meetings";

// RF-30: the Deepgram key for meeting transcription, kept only in the credential store (RNF-05).
export function DeepgramKey({ onSaved }: { onSaved?: () => void }) {
  const { t } = useTranslation();
  const [key, setKey] = useState("");
  const [notice, setNotice] = useState<string | null>(null);

  const save = async () => {
    try {
      await setDeepgramKey(key);
      setKey("");
      setNotice("saved");
      onSaved?.();
    } catch (error) {
      setNotice(errorCode(error));
    }
  };

  return (
    <section className="settings-group" aria-label={t("meetings.deepgram.title")}>
      <h3>{t("meetings.deepgram.title")}</h3>
      <p className="settings-hint">{t("meetings.deepgram.help")}</p>
      <input
        type="password"
        className="settings-input"
        aria-label={t("meetings.deepgram.title")}
        value={key}
        onChange={(event) => setKey(event.target.value)}
      />
      <button type="button" className="settings-button" onClick={save}>
        {t("meetings.deepgram.save")}
      </button>
      {notice && (
        <p role="status">
          {t(`meetings.deepgram.${notice}`, { defaultValue: t("meetings.deepgram.failed") })}
        </p>
      )}
    </section>
  );
}
