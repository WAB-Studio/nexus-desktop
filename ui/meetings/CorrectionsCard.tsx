import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { meetingCorrectionsSeen, type SeenCorrection } from "../api/meetingsSettings";
import type { Line } from "./entries";

interface Props {
  id: string;
  /** The transcript as read now: a new one may show other corrections. */
  lines: Line[];
  onEdit: () => void;
}

/** Meeting Transcriber's Corrections card on the meeting (R5-10): what its transcript shows corrected, and Edit. */
export function CorrectionsCard({ id, lines, onEdit }: Props) {
  const { t } = useTranslation();
  const [seen, setSeen] = useState<SeenCorrection[]>([]);
  useEffect(() => {
    meetingCorrectionsSeen(id).then(setSeen, () => setSeen([]));
  }, [id, lines]);

  return (
    <section className="meetings-card">
      <h2 className="meetings-label">{t("meetings.review.card")}</h2>
      {seen.length === 0 ? (
        <p className="meetings-data">{t("meetings.review.noneSeen")}</p>
      ) : (
        <ul className="meetings-participants">
          {seen.map((c) => (
            <li key={`${c.wrong}→${c.right}`}>
              {`${c.wrong} → ${c.right}`}
              {c.times > 1 && <span className="meetings-data">{` ×${c.times}`}</span>}
            </li>
          ))}
        </ul>
      )}
      <button className="meetings-button meetings-end" onClick={onEdit}>
        {t("meetings.detail.edit")}
      </button>
    </section>
  );
}
