import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import type { Origin } from "studyaid-client/community";
import { api, keys } from "../data/client";
import { unlessGone } from "./gone";
import "./paths.css";

/** Which published path something came from and who made it: a link while their profile is there. */
export function OriginLine({ name, author }: Pick<Origin, "name" | "author">) {
  const { t } = useTranslation("paths");
  const { data } = useQuery({ queryKey: keys.person(author.handle), queryFn: () => api.person(author.handle), retry: unlessGone });
  return (
    <p className="path-note">
      {t("origin", { name })} · {data ? <Link to={`/people/${author.handle}`}>{author.name}</Link> : author.name}
    </p>
  );
}
