import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { PersonWithPaths, StudyingNow } from "studyaid-client/community";
import { useMedia } from "../../common/useMedia";
import { Capybara } from "../capybara/Capybara";
import { useUnseen } from "../capybara/useUnseen";
import { api, keys } from "../data/client";
import { initials, sourceOf } from "./Art";
import { useMyCommunity } from "./useCommunity";
import "./water.css";

const POLL_MS = 30_000;
const SEATS = 6;
const HEADS = 3;

/** The community's water: a head comes up for each path not seen yet, and then those who are studying now float in it. */
export function River({ people }: { people: PersonWithPaths[] | undefined }) {
  const me = useMyCommunity().data?.profile;
  const fresh = useUnseen(
    "paths",
    useMemo(() => me !== undefined ? people?.filter(({ handle }) => handle !== me?.handle).flatMap(({ paths }) => paths.map(({ id }) => id)) : undefined, [people, me]),
  );
  const [met, setMet] = useState(false);
  const together = !!me?.on && me.company;
  const { data } = useQuery({ queryKey: keys.studying, queryFn: api.studying, enabled: together, refetchInterval: POLL_MS });
  // What was read before they turned it off stays in the cache.
  const studying = (together && data) || [];
  if (fresh.length > 0 && !met) return <Capybara scene="heads" count={Math.min(HEADS, fresh.length)} onEnd={() => setMet(true)} />;
  return studying.length > 0 && <Together people={studying} />;
}

/** Each keeps their seat while they stay. */
function Together({ people }: { people: StudyingNow[] }) {
  const { t, i18n } = useTranslation();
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
  const names = new Intl.ListFormat(i18n.language).format(people.map(({ name }) => name));
  return (
    <div className="river">
      <Capybara scene="together" of={{ seats: sat, arriving: motionless ? [] : arriving }} phase="float" label="" />
      <p>{t("studyaid.view.studying", { names, count: people.length })}</p>
    </div>
  );
}
