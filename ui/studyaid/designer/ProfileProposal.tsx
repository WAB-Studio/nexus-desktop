import { useQuery } from "@tanstack/react-query";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ProfileProposal } from "studyaid-client/api";
import { TabPanel, Tabs } from "../../common/Tabs";
import { TextDiff } from "../common/Diff";
import { StudyMarkdown } from "../common/StudyMarkdown";
import { api, keys } from "../data/client";
import { announced, ProposalCard, type Answer } from "./ProposalCard";

/** The student's profile as it would be: applying it replaces the one they have. */
export function ProfileProposalCard({ proposal, answer }: { proposal: ProfileProposal; answer: Answer }) {
  const { t } = useTranslation("settings");
  const { summary, content, stale, next } = proposal;
  return (
    <ProposalCard
      heading={t("proposal.profileHeading")}
      summary={summary}
      stale={stale && t("proposal.profileStale")}
      apply={t("proposal.apply")}
      answer={answer}
    >
      <ProfileChanges content={content} />
      <p className="proposal-note">{t("proposal.profileApplyHint")}</p>
      {next && <p className="proposal-note">{t("proposal.next", { next: announced(next) })}</p>}
    </ProposalCard>
  );
}

/** What changes in it, or the whole new text; only that while the present one isn't known. */
function ProfileChanges({ content }: { content: string }) {
  const { t } = useTranslation("settings");
  const id = useId();
  const [view, setView] = useState("changes");
  const before = useQuery({ queryKey: keys.profile, queryFn: api.profile }).data?.content;
  const whole = <StudyMarkdown text={content} />;
  if (before === undefined)
    return (
      <div className="proposal-text" tabIndex={0}>
        {whole}
      </div>
    );
  return (
    <div className="proposal-views">
      <Tabs
        id={id}
        label={t("proposal.profileLabel")}
        look="segmented"
        value={view}
        onChange={setView}
        tabs={[
          { value: "changes", label: t("proposal.changes") },
          { value: "full", label: t("proposal.fullText") },
        ]}
      />
      <TabPanel tabs={id} value="changes" shown={view === "changes"} className="proposal-text">
        <TextDiff before={before} after={content} />
      </TabPanel>
      <TabPanel tabs={id} value="full" shown={view === "full"} className="proposal-text">
        {whole}
      </TabPanel>
    </div>
  );
}
