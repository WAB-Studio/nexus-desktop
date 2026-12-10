import { useState } from "react";
import { useTranslation } from "react-i18next";
import { transcribeMeetingAgain, type DeepgramTrouble } from "../api/meetings";
import { meetingCost } from "../api/meetingsSettings";
import { useDollars } from "./settings/usePrefs";

interface Props {
  id: string;
  run: (call: () => Promise<unknown>, then?: () => void) => void;
  /** `null`: transcribed again; else why Deepgram didn't (nothing changed). */
  onDone: (trouble: DeepgramTrouble | null) => void;
}

/** "Transcribe again": it pays Deepgram again, so it first shows the estimate and waits for an explicit
 * "Transcribe again (≈ cost)" (RF-30). */
export function TranscribeAgain({ id, run, onDone }: Props) {
  const { t } = useTranslation();
  const dollars = useDollars();
  // `undefined`: not asked; `null`: asked, estimate unknown.
  const [cost, setCost] = useState<number | null | undefined>(undefined);
  const [working, setWorking] = useState(false);
  const ask = () => meetingCost(id).then(setCost, () => setCost(null));
  const confirm = () => {
    setWorking(true);
    run(
      () =>
        transcribeMeetingAgain(id)
          .then(onDone)
          .finally(() => {
            setWorking(false);
            setCost(undefined);
          }),
    );
  };

  if (cost === undefined)
    return (
      <button className="meetings-button meetings-end" onClick={ask}>
        {t("meetings.detail.transcribeAgain")}
      </button>
    );
  return (
    <div
      className="meetings-confirm"
      role="group"
      onKeyDown={(event) => {
        if (event.key === "Escape" && !working) setCost(undefined);
      }}
    >
      <p className="meetings-said">{t("meetings.detail.transcribeAgainAsk")}</p>
      <button className="meetings-button primary" autoFocus disabled={working} onClick={confirm}>
        {working
          ? t("meetings.detail.transcribing")
          : cost === null
            ? t("meetings.detail.transcribeAgain")
            : t("meetings.detail.transcribeAgainCost", { cost: dollars(cost) })}
      </button>
      <button className="meetings-text-button" disabled={working} onClick={() => setCost(undefined)}>
        {t("window.cancel")}
      </button>
    </div>
  );
}
