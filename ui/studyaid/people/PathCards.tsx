import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import type { PathCard as Card, PersonCard } from "studyaid-client/community";
import { Button } from "../../common/Button";
import { PathCounts } from "../paths/PathCounts";
import { PathLogo } from "../paths/PathLogo";
import { useCopyPath } from "../paths/useCopyPath";
import { useMyCommunity } from "./useCommunity";

/** Paths side by side, each what others see of it. */
export const PathCards = ({ children }: { children: ReactNode }) => <ul className="path-cards rise-list">{children}</ul>;

/** `id`: published, it opens. `by`: its author's name. `children`: what can be done with it. */
export function PathCard({ card, id, by, children }: { card: Omit<Card, "id" | "updatedAt">; id?: string; by?: string; children?: ReactNode }) {
  const { t } = useTranslation("community");
  const { name, goal, courses, logo } = card;
  return (
    <li className="panel path-card" data-published={id !== undefined || undefined}>
      <div className="path-card-title">
        <PathLogo path={{ name, logo }} size="xl" />
        <div>
          <h3>{id === undefined ? name : <Link to={`/paths/${id}`}>{name}</Link>}</h3>
          {by !== undefined && <p>{t("paths.by", { name: by })}</p>}
          <p>
            <PathCounts path={card} />
          </p>
        </div>
      </div>
      {id !== undefined && goal && <p className="path-card-goal">{goal}</p>}
      <ul className="path-card-courses">
        {courses.map((course, at) => (
          <li key={at}>{course}</li>
        ))}
      </ul>
      {children && <div className="path-card-actions">{children}</div>}
    </li>
  );
}

/** Published paths, each to copy unless it is theirs. `named`: with its author. */
export function OthersPaths({ paths, named = false }: { paths: { path: Card; author: Pick<PersonCard, "handle" | "name"> }[]; named?: boolean }) {
  const { t } = useTranslation("paths");
  const mine = useMyCommunity().data;
  const { copy, copying, dialog } = useCopyPath();
  return (
    <>
      <PathCards>
        {paths.map(({ path, author }) => (
          <PathCard key={path.id} id={path.id} card={path} by={named ? author.name : undefined}>
            {mine && mine.profile?.handle !== author.handle && (
              <Button className="button button-small button-primary" disabled={copying !== undefined} pending={copying === path.id} onClick={() => copy(path)}>
                {t("path.adapt")}
              </Button>
            )}
          </PathCard>
        ))}
      </PathCards>
      {dialog}
    </>
  );
}
