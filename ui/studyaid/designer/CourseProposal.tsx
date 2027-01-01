import { useTranslation } from "react-i18next";
import type { CurriculumChange, CurriculumProposal } from "studyaid-client/api";
import { courseKey } from "studyaid-client/programs";
import { Disclosure } from "../../common/Disclosure";
import { coursesTouched } from "../lib/proposal";
import { courseName } from "../lib/roadmap";
import { AdaptedPath } from "../paths/AdaptedPath";
import { Change, Fields } from "./Change";
import { CourseOutline } from "./CourseOutline";
import { announced, ProposalCard, Warning, type Answer } from "./ProposalCard";

/** A change of the syllabus: each course it touches as it would be, then the tracks and the study hours. One that adapts a
 * published path shows what it did with each of its topics, and the courses folded. `autoApply`: the
 * student lets the designer's changes in as they come, so one that waits says why. */
export function CourseProposalCard(props: { proposal: CurriculumProposal; autoApply: boolean; answer: Answer }) {
  const { proposal, autoApply, answer } = props;
  const { t } = useTranslation(["settings", "paths"]);
  const { summary, diff, stale, rewrites, rewriteManual, next, manual, held, adaptation } = proposal;
  const tracks = diff.changes.filter((change) => change.kind === "track");
  const own = adaptation ? "paths:adapted.waits" : manual && !held?.length && "proposal.needsApproval";
  const waits = held?.length && autoApply ? "proposal.held" : own;
  const outlines = coursesTouched(proposal).map((course) => <CourseOutline key={course} proposal={proposal} course={course} />);
  return (
    <ProposalCard
      heading={t(adaptation ? "paths:adapted.heading" : "proposal.changeHeading")}
      summary={summary}
      stale={stale && t("proposal.syllabusStale")}
      apply={t("proposal.apply")}
      answer={answer}
    >
      {diff.large.length > 0 && <Warning>{t("proposal.large", { what: diff.large.join("; ") })}</Warning>}
      {adaptation ? <AdaptedPath {...adaptation} /> : outlines}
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
      {adaptation && (
        <Disclosure lazy summary={t("paths:adapted.whole")} summaryClassName="proposal-note">
          <div className="proposal-whole">{outlines}</div>
        </Disclosure>
      )}
      {rewrites?.map(({ topic, name, reopens }) => (
        <p key={topic} className="proposal-note">
          {t(reopens ? "proposal.rewritesReopens" : "proposal.rewrites", { name })}
        </p>
      ))}
      {rewriteManual?.map((key) => {
        const course = proposal.curriculum.courses.find((each) => courseKey(each) === key);
        return (
          <p key={key} className="proposal-note">
            {t("proposal.rewriteManual", { name: course ? courseName(course, proposal.curriculum) : key })}
          </p>
        );
      })}
      {next && (
        <p className="proposal-note">
          {t(manual && !held && !adaptation ? "proposal.nextReview" : "proposal.next", { next: announced(next) })}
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
