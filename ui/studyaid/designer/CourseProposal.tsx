import { useTranslation } from "react-i18next";
import type { CurriculumChange, CurriculumProposal } from "studyaid-client/api";
import { coursesTouched } from "../lib/proposal";
import { Change, Fields } from "./Change";
import { CourseOutline } from "./CourseOutline";
import { announced, ProposalCard, Warning, type Answer } from "./ProposalCard";

/** A change of the syllabus: each course it touches as it would be, then the tracks and the study hours. `autoApply`: the
 * student lets the designer's changes in as they come, so one that waits says why. */
export function CourseProposalCard(props: { proposal: CurriculumProposal; autoApply: boolean; answer: Answer }) {
  const { proposal, autoApply, answer } = props;
  const { t } = useTranslation("settings");
  const { summary, diff, stale, rewrites, next, manual, held } = proposal;
  const tracks = diff.changes.filter((change) => change.kind === "track");
  const waits = held?.length ? autoApply && "proposal.held" : manual && "proposal.needsApproval";
  return (
    <ProposalCard
      heading={t("proposal.changeHeading")}
      summary={summary}
      stale={stale && t("proposal.syllabusStale")}
      apply={t("proposal.apply")}
      answer={answer}
    >
      {diff.large.length > 0 && <Warning>{t("proposal.large", { what: diff.large.join("; ") })}</Warning>}
      {coursesTouched(proposal).map((course) => (
        <CourseOutline key={course} proposal={proposal} course={course} />
      ))}
      {tracks.length > 0 && (
        <ul className="proposal-list">
          {tracks.map((change) => (
            <TrackChange key={change.ref} change={change} />
          ))}
        </ul>
      )}
      {diff.changes.map(
        (change) =>
          change.kind === "hours" && (
            <div key={change.ref}>
              <p className="proposal-reason">
                {t("proposal.hours", {
                  before: change.before ?? t("proposal.hoursUnset"),
                  after: change.after ?? t("proposal.hoursUnset"),
                })}
              </p>
              {change.reason && <p className="proposal-note">{change.reason}</p>}
            </div>
          ),
      )}
      {rewrites?.map(({ topic, name, reopens }) => (
        <p key={topic} className="proposal-note">
          {t(reopens ? "proposal.rewritesReopens" : "proposal.rewrites", { name })}
        </p>
      ))}
      {next && (
        <p className="proposal-note">
          {t(manual && !held ? "proposal.nextReview" : "proposal.next", { next: announced(next) })}
        </p>
      )}
      {waits && <p className="proposal-waits">{t(waits)}</p>}
    </ProposalCard>
  );
}

/** A track added, removed or changed (active, its goal, its kinds…), with why. */
function TrackChange({ change }: { change: Extract<CurriculumChange, { kind: "track" }> }) {
  return (
    <li className="proposal-box">
      <p className="proposal-row">
        <span className="proposal-name">{change.name}</span>
        <Change change={change.change} />
      </p>
      {change.change === "changed" && <Fields fields={change.fields} />}
      {change.reason && <p className="proposal-note">{change.reason}</p>}
    </li>
  );
}
