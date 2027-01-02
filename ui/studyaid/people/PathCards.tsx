import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import type { PathCard as Card, PersonCard } from "studyaid-client/community";
import { Button } from "../../common/Button";
import { useConnected } from "../data/connection";
import { PathCounts } from "../paths/PathCounts";
import { PathLogo } from "../paths/PathLogo";
import { useCopyPath } from "../paths/useCopyPath";
import { useMyCommunity } from "./useCommunity";

/** Paths side by side, each what others see of it. */
export const PathCards = ({ children }: { children: ReactNode }) => <ul className="path-cards rise-list">{children}</ul>;

/** `id`: others see it, and it opens. `note`: what they see instead. `by`: its author's name. `menu`: what its owner does with it. `children`: what others do. */
export function PathCard(props: { card: Omit<Card, "id" | "updatedAt">; id?: string | null; hidden?: boolean; note?: string; by?: string; menu?: ReactNode; children?: ReactNode }) {
  const { card, id, hidden, note, by, menu, children } = props;
  const { t } = useTranslation(["community", "translation"]);
  const { name, courses, logo } = card;
  return (
    <li className="panel path-card" data-hidden={hidden || undefined}>
      <div className="path-card-title">
        <PathLogo path={{ name, logo }} size="xl" />
        <div>
          <h3>{id ? <Link to={`/paths/${id}`}>{name}</Link> : name}</h3>
          {by !== undefined && <p>{t("paths.by", { name: by })}</p>}
          <p>
            <PathCounts path={card} />
          </p>
          {note && <p>{note}</p>}
          {hidden && (
            <span className="chip chip-neutral" title={t("studyaid.view.community.hiddenMeans", { ns: "translation" })}>
              {t("studyaid.view.community.hidden", { ns: "translation" })}
            </span>
          )}
        </div>
        {menu && <div className="path-card-menu">{menu}</div>}
      </div>
      <ul className="path-card-courses">
        {courses.map((course, at) => (
          <li key={at}>{course}</li>
        ))}
      </ul>
      {children && <div className="path-card-actions">{children}</div>}
    </li>
  );
}

/** Paths of the community, each to copy unless it is theirs. `named`: with its author. */
export function OthersPaths({ paths, named = false }: { paths: { path: Card; author: Pick<PersonCard, "handle" | "name"> }[]; named?: boolean }) {
  const { t } = useTranslation("paths");
  const mine = useMyCommunity().data;
  const { copy, copying, dialog } = useCopyPath();
  const connected = useConnected();
  return (
    <>
      <PathCards>
        {paths.map(({ path, author }) => (
          <PathCard key={path.id} id={path.id} card={path} by={named ? author.name : undefined}>
            {mine && mine.profile?.handle !== author.handle && (
              <Button className="button button-small button-primary" disabled={copying !== undefined || !connected} pending={copying === path.id} onClick={() => copy(path)}>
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
