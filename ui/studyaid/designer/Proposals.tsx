import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { CurriculumAgentState } from "studyaid-client/api";
import { api, keys } from "../data/client";
import { CourseProposalCard } from "./CourseProposal";
import { HabitProposalCard } from "./HabitProposal";
import { ProfileProposalCard } from "./ProfileProposal";
import type { Answer } from "./ProposalCard";

/** What waits for the student's answer. Nothing can be answered while the designer works: it may still change it. */
export function Proposals(props: {
  state: CurriculumAgentState;
  busy: boolean;
  /** Reads the designer's state again. */
  refresh: () => Promise<unknown>;
  /** The card that had the focus is gone. */
  onAnswered: () => void;
}) {
  const { state, busy, refresh, onAnswered } = props;
  const { proposal, profileProposal, habitProposal, autoApply } = state;
  const queries = useQueryClient();
  const done = async () => {
    await refresh();
    if (document.activeElement === document.body) onAnswered();
  };

  const profile = useAnswer(profileProposal, busy, done, api.dismissProfileProposal, async (id) =>
    queries.setQueryData(keys.profile, await api.applyProfileProposal(id)),
  );
  const habit = useAnswer(habitProposal, busy, done, api.dismissHabitProposal, async (id) =>
    queries.setQueryData(keys.habits, await api.applyHabitProposal(id)),
  );
  const course = useAnswer(proposal, busy, done, api.dismissCurriculumProposal, async (id) => {
    await api.applyCurriculumProposal(id);
    await Promise.all([keys.curriculum, keys.weekly].map((queryKey) => queries.invalidateQueries({ queryKey })));
  });

  return (
    <>
      {profileProposal && <ProfileProposalCard key={profileProposal.id} proposal={profileProposal} answer={profile} />}
      {habitProposal && <HabitProposalCard key={habitProposal.id} proposal={habitProposal} answer={habit} />}
      {proposal && <CourseProposalCard key={proposal.id} proposal={proposal} autoApply={autoApply} answer={course} />}
    </>
  );
}

type Act = (id: string) => Promise<unknown>;

function useAnswer(proposal: { id: string } | null, busy: boolean, done: () => Promise<void>, dismiss: Act, apply: Act): Answer {
  const applying = useMutation({ mutationFn: apply, onSuccess: done });
  const dismissing = useMutation({ mutationFn: dismiss, onSuccess: done });
  return {
    disabled: busy || applying.isPending || dismissing.isPending,
    onApply: () => applying.mutate(proposal!.id),
    onDismiss: () => dismissing.mutate(proposal!.id),
  };
}
