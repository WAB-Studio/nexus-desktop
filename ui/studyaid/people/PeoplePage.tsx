import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import type { PersonCard } from "studyaid-client/community";
import { LoadError } from "../../common/LoadError";
import { Skeleton } from "../../common/Skeleton";
import { api, keys } from "../data/client";
import { Avatar } from "./Art";

/** Whoever shows their profile. */
export default function PeoplePage() {
  const { t } = useTranslation("community");
  const { data, error, refetch } = useQuery({ queryKey: keys.people, queryFn: api.people });
  return (
    <div className="view">
      <div className="view-header">
        <h1>{t("people.title")}</h1>
      </div>
      {!data && (error ? <LoadError message={error.message} onRetry={refetch} /> : <Skeleton shape="cards" />)}
      {data?.length === 0 && <p className="view-message">{t("people.none")}</p>}
      {data && data.length > 0 && (
        <ul className="people-list rise-list">
          {data.map((person) => (
            <li key={person.handle}>
              <Link to={`/people/${person.handle}`} className="panel person">
                <Person person={person} />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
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
