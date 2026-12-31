import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import type { PathCard as Card } from "studyaid-client/community";
import { PathLogo } from "../paths/PathLogo";

/** Paths side by side, each what others see of it. */
export const PathCards = ({ children }: { children: ReactNode }) => <ul className="path-cards rise-list">{children}</ul>;

/** `id`: published, it opens. `children`: what its author can do with it. */
export function PathCard({ card, id, children }: { card: Omit<Card, "id" | "updatedAt">; id?: string; children?: ReactNode }) {
  const { t } = useTranslation("community");
  const { name, goal, courses, topics, logo } = card;
  return (
    <li className="panel path-card" data-published={id !== undefined || undefined}>
      <div className="path-card-title">
        <PathLogo path={{ name, logo }} size="xl" />
        <div>
          <h3>{id === undefined ? name : <Link to={`/paths/${id}`}>{name}</Link>}</h3>
          <p>
            {t("paths.courses", { count: courses.length })} · {t("paths.topics", { count: topics })}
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
