import { useMemo, useState } from "react";
import type { CurriculumProposal } from "studyaid-client/api";
import { courseKey } from "studyaid-client/programs";
import { Capybara } from "../capybara/Capybara";
import { useUnseen } from "../capybara/useUnseen";

/** Over the proposal of a new course, once it comes and the designer says no more: a stone for each of its units or, when
 * it is another student's path, the book they pass. */
export function CourseCame({ proposal, busy }: { proposal: CurriculumProposal | null; busy: boolean }) {
  const id = proposal?.id;
  const fresh = useUnseen("proposals", useMemo(() => (id ? [id] : []), [id])).length > 0;
  // The designer may say more with the same proposal waiting: it does not come again.
  const [came, setCame] = useState<string>();
  if (!proposal || !fresh || busy) return null;
  const { adaptation, diff, curriculum } = proposal;
  const added = diff.changes.flatMap((change) => (change.kind === "course" && change.change === "added" ? change.course : []));
  const units = curriculum.courses.filter((course) => added.includes(courseKey(course))).flatMap((course) => course.units).length;
  if (!adaptation && units === 0) return null;
  const once = { seen: came === id, onEnd: () => setCame(id) };
  return (
    <div className="capybara-beside">
      {adaptation ? <Capybara scene="book" {...once} /> : <Capybara scene="stones" count={Math.min(8, Math.max(2, units))} {...once} />}
    </div>
  );
}
