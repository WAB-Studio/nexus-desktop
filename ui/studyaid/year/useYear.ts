import { useQuery } from "@tanstack/react-query";
import { kept } from "../../common/kept";
import { api, keys } from "../data/client";

/** Which year's page this PC opened last. */
export const YEAR_OPENED = "studyaid.year.opened";

/** The year that is told: until mid January, the one before. */
const yearOf = (now: Date) => now.getFullYear() - (now.getMonth() === 0 && now.getDate() <= 15 ? 1 : 0);

const inSeason = (now: Date) => (now.getMonth() === 11 && now.getDate() >= 15) || (now.getMonth() === 0 && now.getDate() <= 15);

export function useYear(enabled = true) {
  const year = yearOf(new Date());
  return { year, ...useQuery({ queryKey: keys.year(year), queryFn: () => api.year(year), enabled }) };
}

/** The year to offer, from 15 December to 15 January, until it is opened and if there is enough to tell. */
export function useYearOffered(): number | null {
  const now = new Date();
  const offers = inSeason(now) && kept(YEAR_OPENED) !== yearOf(now);
  const { year, data } = useYear(offers);
  return offers && data?.facts ? year : null;
}
