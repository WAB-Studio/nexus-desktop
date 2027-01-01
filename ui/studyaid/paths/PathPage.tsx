import flagIcon from "@fluentui/svg-icons/icons/flag_20_regular.svg?raw";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useParams } from "react-router";
import type { PublishedPath } from "studyaid-client/community";
import { Button } from "../../common/Button";
import { LoadError } from "../../common/LoadError";
import { Menu } from "../../common/Menu";
import { Skeleton } from "../../common/Skeleton";
import { Capybara } from "../capybara/Capybara";
import { api, keys } from "../data/client";
import { isGone, unlessGone } from "./gone";
import { PathContents } from "./PathContents";
import { PathCounts } from "./PathCounts";
import { PathLogo } from "./PathLogo";
import "./paths.css";
import { ReportDialog } from "./ReportDialog";
import { useCopyPath } from "./useCopyPath";

/** A path a student published, and the way to learn it. */
export default function PathPage() {
  const { t } = useTranslation("paths");
  const { id = "" } = useParams();
  const { data, error, refetch } = useQuery({ queryKey: keys.publishedPath(id), queryFn: () => api.publishedPath(id), retry: unlessGone });
  if (isGone(error))
    return (
      <div className="web-state">
        <Capybara scene="map" />
        <h1 className="web-title">{t("path.gone")}</h1>
      </div>
    );
  return (
    <div className="view">
      {data ? <Path key={id} path={data} /> : error ? <LoadError message={error.message} onRetry={refetch} /> : <Skeleton />}
    </div>
  );
}

function Path({ path }: { path: PublishedPath }) {
  const { t, i18n } = useTranslation("paths");
  const { id, name, author, mine, approach } = path;
  const [reporting, setReporting] = useState(false);
  const { copy, copying, dialog } = useCopyPath();
  const date = new Date(path.updatedAt).toLocaleDateString(i18n.language, { dateStyle: "medium" });
  return (
    <>
      {dialog}
      <div className="path-header">
        <PathLogo path={path} size="xl" />
        <div className="path-title">
          <h1>{name}</h1>
          <Link to={`/people/${author.handle}`}>{author.name}</Link>
        </div>
        {mine ? (
          <span className="chip chip-accent">{t("path.mine")}</span>
        ) : (
          <div className="path-actions">
            <Button className="button button-primary" pending={copying !== undefined} onClick={() => copy(path)}>
              {t("path.adapt")}
            </Button>
            <Menu label={t("path.actions")} items={[{ label: t("report.action"), icon: flagIcon, onSelect: () => setReporting(true) }]} />
          </div>
        )}
      </div>
      <div>
        {path.goal && <p className="path-goal">{path.goal}</p>}
        <p className="path-note">
          <PathCounts path={path} /> · {t("path.updated", { date })}
        </p>
      </div>
      <PathContents path={path} page />
      {approach && (
        <section className="path-approach">
          <h2>{t("path.approach")}</h2>
          <p className="path-lines">{approach}</p>
        </section>
      )}
      {reporting && <ReportDialog target={{ path: id }} name={name} onClose={() => setReporting(false)} />}
    </>
  );
}
