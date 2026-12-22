import { useTranslation } from "react-i18next";
import type { HabitProposal } from "studyaid-client/habits";
import { useCurriculum } from "../curriculum/useCurriculum";
import { cadenceText } from "../lib/habits";
import { ProposalCard, type Answer } from "./ProposalCard";

/** A habit, with why: applied, it is one more of the student's. */
export function HabitProposalCard({ proposal, answer }: { proposal: HabitProposal; answer: Answer }) {
  const { t } = useTranslation(["settings", "home", "catalog"]);
  const { data } = useCurriculum();
  const { name, cadence, minutes, track, cue, study } = proposal.habit;
  const details = [
    cadenceText(cadence),
    minutes && t("habits.minutesEach", { ns: "home", minutes }),
    track && (data?.tracks.find(({ id }) => id === track)?.name ?? track),
  ];
  return (
    <ProposalCard
      heading={t("proposal.habitHeading")}
      summary={proposal.summary}
      apply={t("uiLabels.applyProposal", { ns: "catalog" })}
      answer={answer}
    >
      <div className="proposal-box">
        <p className="proposal-name">{name}</p>
        <p className="proposal-note">{details.filter(Boolean).join(" · ")}</p>
        {cue && <p className="proposal-note">{cue}</p>}
        <p className="proposal-note">{t(study ? "proposal.habitStudy" : "proposal.habitNotStudy")}</p>
      </div>
      <p className="proposal-reason">{proposal.reason}</p>
      <p className="proposal-note">{t("proposal.habitApplyHint")}</p>
    </ProposalCard>
  );
}
