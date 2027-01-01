import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import type { PersonCard, PersonWithPaths } from "studyaid-client/community";
import { LoadError } from "../../common/LoadError";
import { Skeleton } from "../../common/Skeleton";
import { api, keys } from "../data/client";
import { Avatar } from "./Art";
import { Enter } from "./Enter";
import { Lines } from "./Lines";
import { OthersPaths } from "./PathCards";
import { useCommunityNews, useMyCommunity } from "./useCommunity";

/** What those who are in the community do, learn and share; for who is out, the way in. */
export default function CommunityPage() {
  const { t } = useTranslation("community");
  const { data: mine, error, refetch } = useMyCommunity();
  return (
    <div className="view">
      <div className="view-header">
        <h1>{t("community.title")}</h1>
      </div>
      {mine ? mine.in ? <Inside /> : <Enter tracks={mine.tracks} /> : error ? <LoadError message={error.message} onRetry={refetch} /> : <Skeleton shape="cards" />}
    </div>
  );
}

function Inside() {
  const { t } = useTranslation("translation", { keyPrefix: "studyaid.view.community" });
  const news = useCommunityNews(true);
  const people = useQuery({ queryKey: keys.people, queryFn: api.people });
  const wrong = [news, people].find(({ error, data }) => error && !data);
  if (wrong) return <LoadError message={wrong.error!.message} onRetry={wrong.refetch} />;
  if (!news.data || !people.data) return <Skeleton shape="cards" />;
  return (
    <>
      <section className="profile-section">
        <h2>{t("latest")}</h2>
        {news.data.lines.length === 0 ? <p className="view-message">{t("nothing")}</p> : <Lines {...news.data} />}
      </section>
      <People people={people.data} />
    </>
  );
}

function People({ people }: { people: PersonWithPaths[] }) {
  const { t } = useTranslation(["community", "translation"]);
  const paths = people
    .flatMap(({ handle, name, paths }) => paths.map((path) => ({ path, author: { handle, name } })))
    .sort((a, b) => b.path.updatedAt.localeCompare(a.path.updatedAt));
  return (
    <>
      <section className="profile-section">
        <h2>{t("community.paths")}</h2>
        {paths.length === 0 ? <p className="view-message">{t("studyaid.view.community.noPaths", { ns: "translation" })}</p> : <OthersPaths paths={paths} named />}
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
