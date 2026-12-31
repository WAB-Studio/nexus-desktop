import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import type { Origin } from "studyaid-client/community";
import "./paths.css";

/** Which published path something came from and who made it: a link while their profile is there. */
export function OriginLine({ name, author }: Pick<Origin, "name" | "author">) {
  const { t } = useTranslation("paths");
  return (
    <p className="path-note">
      {t("origin", { name })} · {author.handle === null ? author.name : <Link to={`/people/${author.handle}`}>{author.name}</Link>}
    </p>
  );
}
