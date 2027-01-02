import blockIcon from "@fluentui/svg-icons/icons/person_prohibited_20_regular.svg?raw";
import reportIcon from "@fluentui/svg-icons/icons/flag_20_regular.svg?raw";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate, useParams } from "react-router";
import type { PublicProfile } from "studyaid-client/community";
import { LoadError } from "../../common/LoadError";
import { Menu } from "../../common/Menu";
import { Skeleton } from "../../common/Skeleton";
import { useConfirm } from "../../common/useConfirm";
import { api, keys } from "../data/client";
import { useConnected } from "../data/connection";
import type { ApiError } from "../data/server";
import { colorAt } from "../lib/trackColor";
import { Cover } from "./Art";
import { Lines } from "./Lines";
import { OthersPaths } from "./PathCards";
import { ReportDialog } from "../paths/ReportDialog";
import { useBlock, useMyCommunity, useStudying } from "./useCommunity";
import { TheirWeek } from "./Weeks";
import { Mastered, Who } from "./Who";

/** A profile as others see it, their own included. */
export default function PersonPage() {
  const { t } = useTranslation(["community", "translation"]);
  const handle = useParams().handle!;
  const { data: person, error, refetch } = useQuery({ queryKey: keys.person(handle), queryFn: () => api.person(handle) });
  const mine = useMyCommunity().data;
  const studying = useStudying().data?.some((each) => each.handle === handle);
  // One no longer there (they left, or a block between the two) goes, whatever was read before.
  if (!person || (error as ApiError | null)?.status === 404)
    return <div className="view">{error ? <LoadError message={error.message} onRetry={refetch} /> : <Skeleton shape="cards" />}</div>;
  // The same for a track wherever it is, by its place in their week.
  const tracks = [...new Set([...(person.week?.tracks ?? []), ...person.mastery].map(({ name }) => name))];
  const color = (track: string) => colorAt(tracks.indexOf(track));
  return (
    <div className="view">
      <article className="profile">
        <Cover of={person} />
        <div className="profile-columns">
          <aside className="profile-aside">
            <Who person={person} menu={mine && mine.profile?.handle !== handle && <Actions person={person} />}>
              {studying && <p className="person-studying">{t("studyaid.view.community.studying", { ns: "translation" })}</p>}
            </Who>
            <Mastered mastery={person.mastery} color={color} />
          </aside>
          <div className="profile-main">
            {person.week && <TheirWeek week={person.week} color={color} scene />}
            <section className="profile-section">
              <h2>{t("community.paths")}</h2>
              {person.paths.length === 0 ? (
                <p className="view-message">{t("studyaid.view.community.noPaths", { ns: "translation" })}</p>
              ) : (
                <OthersPaths paths={person.paths.map((path) => ({ path, author: person }))} />
              )}
            </section>
            {person.lines.length > 0 && (
              <section className="profile-section">
                <h2>{t("studyaid.view.community.latest", { ns: "translation" })}</h2>
                <Lines lines={person.lines} />
              </section>
            )}
          </div>
        </div>
      </article>
    </div>
  );
}

function Actions({ person: { handle, name } }: { person: PublicProfile }) {
  const { t } = useTranslation(["community", "paths"]);
  const navigate = useNavigate();
  const { ask, dialog } = useConfirm();
  const [reporting, setReporting] = useState(false);
  const connected = useConnected();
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
          { label: t("report.action", { ns: "paths" }), icon: reportIcon, disabled: !connected, onSelect: () => setReporting(true) },
        ]}
      />
      {dialog}
      {reporting && <ReportDialog name={name} target={{ handle }} onClose={() => setReporting(false)} />}
    </>
  );
}
