import { useState } from "react";
import { useTranslation } from "react-i18next";
import { answerMeetingServer, type MeetingPrompt } from "../api/meetings";

type Props = { prompt: Extract<MeetingPrompt, { kind: "server" }> };

/** RF-31: the server guessed from Discord's window title, confirmed or corrected by the user. */
export function ServerPrompt({ prompt }: Props) {
  const { t } = useTranslation();
  const [server, setServer] = useState(prompt.guess);

  return (
    <form
      className="meeting-prompt"
      onSubmit={(event) => {
        event.preventDefault();
        answerMeetingServer(prompt.id, server);
      }}
    >
      <p className="meeting-prompt-question">{t("meetings.question.server")}</p>
      <label className="meeting-server-label">
        {t("meetings.server.label")}
        {prompt.guess && ` · ${t("meetings.server.guess")}`}
        <input
          className="meeting-server"
          value={server}
          onChange={(event) => setServer(event.target.value)}
        />
      </label>
      <div className="meeting-prompt-actions">
        <button type="submit" className="primary">
          {t("meetings.answer.save")}
        </button>
      </div>
    </form>
  );
}
