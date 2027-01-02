import blockIcon from "@fluentui/svg-icons/icons/person_prohibited_20_regular.svg?raw";
import reportIcon from "@fluentui/svg-icons/icons/flag_20_regular.svg?raw";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate, useParams } from "react-router";
import type { PublicProfile } from "studyaid-client/community";
import type { ApiError } from "../../api/studyaid";
import { LoadError } from "../../common/LoadError";
import { Menu } from "../../common/Menu";
import { Skeleton } from "../../common/Skeleton";
import { useConfirm } from "../../common/useConfirm";
import { api, keys } from "../data/client";
import { Cover } from "./Art";
import { Lines } from "./Lines";
import { OthersPaths } from "./PathCards";
import { TheirPond } from "./Pond";
import { ReportDialog } from "../paths/ReportDialog";
import { useBlock, useMyCommunity } from "./useCommunity";
import { TheirWeek } from "./Weeks";
import { Who } from "./Who";

/** A profile as others see it, their own included. */
export default function PersonPage() {
  const { t } = useTranslation(["community", "translation"]);
  const handle = useParams().handle!;
  const { data: person, error, refetch } = useQuery({ queryKey: keys.person(handle), queryFn: () => api.person(handle) });
  const mine = useMyCommunity().data;
  // One no longer there (they left, or a block between the two) goes, whatever was read before.
  if (!person || (error as ApiError | null)?.status === 404)
    return <div className="view">{error ? <LoadError message={error.message} onRetry={refetch} /> : <Skeleton shape="cards" />}</div>;
  return (
    <div className="view">
      <article className="profile">
        <Cover of={person} />
        <Who person={person}>{mine && mine.profile?.handle !== handle && <Actions person={person} />}</Who>
        {person.week && <TheirWeek week={person.week} />}
        {person.mastery.length > 0 && <TheirPond mastery={person.mastery} />}
        {person.lines.length > 0 && (
          <section className="profile-section">
            <h2>{t("studyaid.view.community.latest", { ns: "translation" })}</h2>
            <Lines lines={person.lines} />
          </section>
        )}
        <section className="profile-section">
          <h2>{t("community.paths")}</h2>
          {person.paths.length === 0 ? (
            <p className="view-message">{t("studyaid.view.community.noPaths", { ns: "translation" })}</p>
          ) : (
            <OthersPaths paths={person.paths.map((path) => ({ path, author: person }))} />
          )}
        </section>
      </article>
    </div>
  );
}

function Actions({ person: { handle, name } }: { person: PublicProfile }) {
  const { t } = useTranslation(["community", "paths"]);
  const navigate = useNavigate();
  const { ask, dialog } = useConfirm();
  const [reporting, setReporting] = useState(false);
  const block = useBlock(() => void navigate("/people", { replace: true }));
  return (
    <>
      <Menu
        label={t("people.actions")}
        disabled={block.isPending}
        items={[
          {
            label: t("people.block"),
            icon: blockIcon,
            onSelect: () =>
              ask({
                title: t("people.askBlock", { name }),
                description: t("people.blockMeans"),
                confirm: t("people.block"),
                onConfirm: () => block.mutate({ handle, blocked: true }),
              }),
          },
          { label: t("report.action", { ns: "paths" }), icon: reportIcon, onSelect: () => setReporting(true) },
        ]}
      />
      {dialog}
      {reporting && <ReportDialog name={name} target={{ handle }} onClose={() => setReporting(false)} />}
    </>
  );
}
