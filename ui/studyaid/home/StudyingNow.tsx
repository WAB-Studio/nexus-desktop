import { useQuery } from "@tanstack/react-query";
import { useEffect, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import type { StudyingNow as Person } from "studyaid-client/community";
import { useMedia } from "../../common/useMedia";
import { Capybara } from "../capybara/Capybara";
import { api, keys } from "../data/client";
import { Avatar, initials, sourceOf } from "../people/Art";
import { useMyCommunity } from "../people/useCommunity";
import "../people/water.css";

const POLL_MS = 30_000;
const SEATS = 6;

/** The others of the community who are at an exercise now; nothing while there are none. */
export function StudyingNow() {
  const { t } = useTranslation("translation", { keyPrefix: "studyaid.view.community" });
  const id = useId();
  const isIn = !!useMyCommunity().data?.in;
  const { data: people } = useQuery({ queryKey: keys.studying, queryFn: api.studying, enabled: isIn, refetchInterval: POLL_MS });
  if (!isIn || !people?.length) return null;
  return (
    <section className="panel studying" aria-labelledby={id}>
      <div className="panel-header">
        <h2 id={id}>{t("studying")}</h2>
      </div>
      <Together people={people} />
      <ul>
        {people.map(({ handle, name, avatar }) => (
          <li key={handle}>
            <Link to={`/people/${handle}`} className="person">
              <Avatar name={name} avatar={avatar} />
              <span className="person-text">
                <span className="person-name">{name}</span>
                <span className="person-handle">{t("atExercise")}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Each keeps their seat in the river while they stay. */
function Together({ people }: { people: Person[] }) {
  const [seats, setSeats] = useState<(string | null)[]>(() => people.slice(0, SEATS).map(({ handle }) => handle));
  const [arriving, setArriving] = useState<number[]>([]);
  const motionless = useMedia("(prefers-reduced-motion: reduce)");
  // Back from another view, they are all there.
  useEffect(() => () => setArriving([]), []);
  const here = seats.map((handle) => (people.some((person) => person.handle === handle) ? handle : null));
  const waiting = people.filter(({ handle }) => !here.includes(handle)).map(({ handle }) => handle);
  const next = Array.from({ length: SEATS }, (_, i) => here[i] ?? waiting.shift() ?? null);
  if (next.some((handle, i) => handle !== (seats[i] ?? null))) {
    setSeats(next);
    setArriving(next.flatMap((handle, i) => (handle && handle !== seats[i] ? [i] : [])));
  }
  const sat = next.map((handle) => {
    const person = people.find((each) => each.handle === handle);
    return person ? { picture: sourceOf("avatar", person.avatar), initials: initials(person.name) } : null;
  });
  return <Capybara scene="together" of={{ seats: sat, arriving: motionless ? [] : arriving }} phase="float" priority={-1} label="" />;
}
