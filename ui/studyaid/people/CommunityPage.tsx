import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import type { PersonCard, PersonWithPaths } from "studyaid-client/community";
import { LoadError } from "../../common/LoadError";
import { Skeleton } from "../../common/Skeleton";
import { api, keys } from "../data/client";
import { Avatar } from "./Art";
import { OthersPaths } from "./PathCards";
import { River } from "./River";

/** What the students show each other: the paths they publish, the newest first, and who they are. */
export default function CommunityPage() {
  const { t } = useTranslation("community");
  const { data, error, refetch } = useQuery({ queryKey: keys.people, queryFn: api.people });
  return (
    <div className="view">
      <div className="view-header">
        <h1>{t("community.title")}</h1>
      </div>
      <River people={data} />
      {data ? <People people={data} /> : error ? <LoadError message={error.message} onRetry={refetch} /> : <Skeleton shape="cards" />}
    </div>
  );
}

function People({ people }: { people: PersonWithPaths[] }) {
  const { t } = useTranslation("community");
  if (people.length === 0) return <p className="view-message">{t("people.none")}</p>;
  const paths = people
    .flatMap(({ handle, name, paths }) => paths.map((path) => ({ path, author: { handle, name } })))
    .sort((a, b) => b.path.updatedAt.localeCompare(a.path.updatedAt));
  return (
    <>
      <section className="profile-section">
        <h2>{t("community.paths")}</h2>
        {paths.length === 0 ? <p className="view-message">{t("community.none")}</p> : <OthersPaths paths={paths} named />}
      </section>
      <section className="profile-section">
        <h2>{t("people.title")}</h2>
        <ul className="people-list rise-list">
          {people.map((person) => (
            <li key={person.handle}>
              <Link to={`/people/${person.handle}`} className="panel person">
                <Person person={person} />
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}

/** Someone in a list. */
export const Person = ({ person: { name, handle, line, avatar } }: { person: PersonCard }) => (
  <>
    <Avatar name={name} avatar={avatar} />
    <span className="person-text">
      <span className="person-name">{name}</span>
      <span className="person-handle">@{handle}</span>
      {line && <span className="person-line">{line}</span>}
    </span>
  </>
);
