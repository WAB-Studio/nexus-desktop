import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { errorCode } from "../api/errors";
import { deleteMeeting } from "../api/meetings";
import { approveMeeting, meetingCost } from "../api/meetingsSettings";
import { useDollars } from "./settings/usePrefs";
import { ActionButton } from "../common/Button";

interface Props {
  id: string;
  /** Under 30 s: asks whether to process it at all, with Discard beside (R4-18). */
  short?: { durationMs: number; onDiscarded: () => void };
}

/** RF-30 "ask me first": what Deepgram will charge for this meeting, and the click that pays for it, with or without
 * Claude's summary. */
export function Approval({ id, short }: Props) {
  const { t } = useTranslation();
  const dollars = useDollars();
  const [cost, setCost] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    meetingCost(id).then(setCost, () => setCost(null));
  }, [id]);
  return (
    <>
      {short && (
        <p className="meetings-said">
          {t("meetingsSettings.approval.short", { seconds: Math.round(short.durationMs / 1000) })}
        </p>
      )}
      <p className="meetings-said">
        {cost === null
          ? t("meetingsSettings.approval.helpUnknown")
          : t("meetingsSettings.approval.help", { cost: dollars(cost) })}
      </p>
      {error && (
        <p className="meetings-status attention" role="alert">
          {t(`meetingsSettings.errors.${error}`, { defaultValue: t("meetingsSettings.errors.failed") })}
        </p>
      )}
      <span className="meetings-actions">
        <ActionButton
          className="meetings-button primary"
          action={() => approveMeeting(id, true).catch((e) => setError(errorCode(e)))}
        >
          {t(short ? "meetingsSettings.approval.process" : "meetingsSettings.approval.approve")}
        </ActionButton>
        <ActionButton
          className="meetings-button"
          action={() => approveMeeting(id, false).catch((e) => setError(errorCode(e)))}
        >
          {t("meetingsSettings.approval.transcribeOnly")}
        </ActionButton>
        {short && (
          <ActionButton
            className="meetings-button"
            action={() => deleteMeeting(id).then(short.onDiscarded, (e) => setError(errorCode(e)))}
          >
            {t("meetingsSettings.approval.discard")}
          </ActionButton>
        )}

      </span>
    </>
  );
}
