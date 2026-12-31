import cameraIcon from "@fluentui/svg-icons/icons/camera_20_regular.svg?raw";
import peopleIcon from "@fluentui/svg-icons/icons/people_20_regular.svg?raw";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import type { ArtSlot, MyCommunity } from "studyaid-client/community";
import { Button } from "../../common/Button";
import { Dialog } from "../../common/Dialog";
import { Icon } from "../../common/Icon";
import { LoadError } from "../../common/LoadError";
import { Skeleton } from "../../common/Skeleton";
import { useConfirm } from "../../common/useConfirm";
import { api } from "../data/client";
import { PublishPath } from "../paths/PublishPath";
import { Cover } from "./Art";
import { ArtDialog } from "./ArtDialog";
import { PathCard, PathCards } from "./PathCards";
import { Person } from "./PeoplePage";
import { ProfileForm } from "./ProfileForm";
import { useBlock, useMyChange, useMyCommunity } from "./useCommunity";
import { Who } from "./Who";

/** The student's own profile, which they get to through their avatar; without one, the form that makes it. */
export default function MePage() {
  const { t } = useTranslation("community");
  const { data, error, refetch } = useMyCommunity();
  if (data?.profile)
    return (
      <div className="view">
        <Mine mine={data} profile={data.profile} />
        <Blocked people={data.blocked} />
      </div>
    );
  return (
    <div className="view">
      <div className="view-header">
        <h1>{t("title")}</h1>
        <PeopleLink />
      </div>
      {data ? (
        <section className="panel profile-new">
          <ProfileForm isNew saved={{ ...data.suggested, line: "", on: false }} />
        </section>
      ) : error ? (
        <LoadError message={error.message} onRetry={refetch} />
      ) : (
        <Skeleton shape="cards" count={1} />
      )}
      {data && <Blocked people={data.blocked} />}
    </div>
  );
}

function PeopleLink() {
  const { t } = useTranslation("community");
  return (
    <Link to="/people" className="button">
      <Icon svg={peopleIcon} />
      {t("people.title")}
    </Link>
  );
}

function Mine({ mine, profile }: { mine: MyCommunity; profile: NonNullable<MyCommunity["profile"]> }) {
  const { t } = useTranslation("community");
  const [changing, setChanging] = useState<ArtSlot | "text">();
  const close = () => setChanging(undefined);
  const { name, handle, line, on } = profile;
  const of = { ...profile, paths: mine.tracks.flatMap(({ published }) => published ?? []) };
  return (
    <article className="profile">
      <Cover of={of}>
        <Button className="button button-small cover-change-banner" onClick={() => setChanging("banner")}>
          {t("art.changeBanner")}
        </Button>
        <Button
          className="button button-small button-icon cover-change-avatar"
          aria-label={t("art.changeAvatar")}
          title={t("art.changeAvatar")}
          onClick={() => setChanging("avatar")}
        >
          <Icon svg={cameraIcon} />
        </Button>
      </Cover>
      <Who
        person={profile}
        note={on ? <Link to={`/people/${handle}`}>{t("asOthers")}</Link> : <span className="chip chip-neutral">{t("off")}</span>}
      >
        <PeopleLink />
        <Button className="button" onClick={() => setChanging("text")}>
          {t("edit")}
        </Button>
      </Who>
      <Tracks tracks={mine.tracks} />
      {changing === "text" && (
        <Dialog title={t("edit")} onClose={close}>
          <ProfileForm saved={{ name, handle, line, on }} onClose={close} />
        </Dialog>
      )}
      {changing && changing !== "text" && <ArtDialog key={changing} slot={changing} of={of} onClose={close} />}
    </article>
  );
}

function Tracks({ tracks }: Pick<MyCommunity, "tracks">) {
  const { t } = useTranslation("community");
  const { ask, dialog } = useConfirm();
  const [publishing, setPublishing] = useState<string>();
  const unpublish = useMyChange(api.unpublishPath);
  const published = tracks.flatMap(({ track, published }) => (published ? [{ track, card: published }] : []));
  const others = tracks.filter((track) => !track.published);
  return (
    <>
      <section className="profile-section">
        <h2>{t("paths.heading")}</h2>
        {published.length === 0 && <p className="view-message">{t("paths.none")}</p>}
        <PathCards>
          {published.map(({ track, card }) => (
            <PathCard key={track} id={card.id} card={card}>
              <Button className="button button-small" onClick={() => setPublishing(track)}>
                {t("paths.update")}
              </Button>
              <Button
                className="button button-small"
                pending={unpublish.isPending && unpublish.variables === track}
                onClick={() =>
                  ask({
                    title: t("paths.askUnpublish", { name: card.name }),
                    description: t("paths.unpublishKeeps"),
                    confirm: t("paths.unpublish"),
                    onConfirm: () => unpublish.mutate(track),
                  })
                }
              >
                {t("paths.unpublish")}
              </Button>
            </PathCard>
          ))}
        </PathCards>
      </section>
      {others.length > 0 && (
        <section className="profile-section">
          <h2>{t("paths.unpublished")}</h2>
          <PathCards>
            {others.map(({ track, card }) => (
              <PathCard key={track} card={card}>
                <Button className="button button-small" onClick={() => setPublishing(track)}>
                  {t("paths.publish")}
                </Button>
              </PathCard>
            ))}
          </PathCards>
        </section>
      )}
      {dialog}
      {publishing !== undefined && <PublishPath track={publishing} onClose={() => setPublishing(undefined)} />}
    </>
  );
}

function Blocked({ people }: { people: MyCommunity["blocked"] }) {
  const { t } = useTranslation("community");
  const unblock = useBlock();
  if (people.length === 0) return null;
  return (
    <section className="profile-section">
      <h2>{t("people.blocked")}</h2>
      <ul className="panel blocked-list">
        {people.map((person) => (
          <li key={person.handle} className="person">
            <Person person={person} />
            <Button
              className="button button-small"
              aria-label={t("people.unblockName", { name: person.name })}
              pending={unblock.isPending && unblock.variables.handle === person.handle}
              onClick={() => unblock.mutate({ handle: person.handle, blocked: false })}
            >
              {t("people.unblock")}
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
