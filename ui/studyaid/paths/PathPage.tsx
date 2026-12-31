import flagIcon from "@fluentui/svg-icons/icons/flag_20_regular.svg?raw";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate, useParams } from "react-router";
import type { PublishedPath } from "studyaid-client/community";
import { Button } from "../../common/Button";
import { LoadError } from "../../common/LoadError";
import { Menu } from "../../common/Menu";
import { Skeleton } from "../../common/Skeleton";
import { useConfirm } from "../../common/useConfirm";
import { ActionError } from "../common/ActionError";
import { api, keys } from "../data/client";
import { designerLink } from "../lib/roadmap";
import { isGone, unlessGone } from "./gone";
import { PathContents } from "./PathContents";
import { PathLogo } from "./PathLogo";
import "./paths.css";
import { ReportDialog } from "./ReportDialog";

/** A path a student published, and the way to learn it. */
export default function PathPage() {
  const { t } = useTranslation("paths");
  const { id = "" } = useParams();
  const { data, error, refetch } = useQuery({ queryKey: keys.publishedPath(id), queryFn: () => api.publishedPath(id), retry: unlessGone });
  if (isGone(error))
    return (
      <div className="web-state">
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
  const { t, i18n } = useTranslation(["paths", "settings"]);
  const { id, name, author, mine, approach } = path;
  const [reporting, setReporting] = useState(false);
  const queries = useQueryClient();
  const navigate = useNavigate();
  const confirm = useConfirm();
  const adapt = useMutation({
    mutationFn: api.adaptPath,
    meta: { inlineError: true },
    onSuccess: () => {
      void queries.invalidateQueries({ queryKey: keys.curriculumAgent });
      void navigate(designerLink());
    },
  });
  const ask = () =>
    confirm.ask({
      title: t("path.adaptTitle", { name }),
      description: t("path.adaptDescription"),
      confirm: t("path.adaptConfirm"),
      onConfirm: () => adapt.mutate(id),
    });
  const facts = [
    t("path.courses", { count: path.courses.length }),
    t("settings:proposal.topics", { count: path.topics }),
    t("path.updated", { date: new Date(path.updatedAt).toLocaleDateString(i18n.language, { dateStyle: "medium" }) }),
  ];
  return (
    <>
      {confirm.dialog}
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
            <Button className="button button-primary" pending={adapt.isPending} onClick={ask}>
              {t("path.adapt")}
            </Button>
            <Menu label={t("path.actions")} items={[{ label: t("report.action"), icon: flagIcon, onSelect: () => setReporting(true) }]} />
          </div>
        )}
      </div>
      {adapt.error && <ActionError>{adapt.error.message}</ActionError>}
      <div>
        <p className="path-goal">{path.goal}</p>
        <p className="path-note">{facts.join(" · ")}</p>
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
