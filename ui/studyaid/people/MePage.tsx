import cameraIcon from "@fluentui/svg-icons/icons/camera_20_regular.svg?raw";
import unpublishIcon from "@fluentui/svg-icons/icons/eye_off_20_regular.svg?raw";
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate, useSearchParams } from "react-router";
import { toast } from "sonner";
import { ART_SLOTS, type MyCommunity } from "studyaid-client/community";
import { Button } from "../../common/Button";
import { Dialog } from "../../common/Dialog";
import { Icon } from "../../common/Icon";
import { LoadError } from "../../common/LoadError";
import { Menu } from "../../common/Menu";
import { Skeleton } from "../../common/Skeleton";
import { useConfirm } from "../../common/useConfirm";
import { api } from "../data/client";
import { PublishPath } from "../paths/PublishPath";
import { Cover } from "./Art";
import { ArtDialog, useDrawings } from "./ArtDialog";
import { Person } from "./CommunityPage";
import { PathCard, PathCards } from "./PathCards";
import { Pond } from "./Pond";
import { Postcard } from "./Postcard";
import { ProfileForm } from "./ProfileForm";
import { useCameOut } from "./useCameOut";
import { useBlock, useMyChange, useMyCommunity } from "./useCommunity";
import { Who } from "./Who";

/** The student's own profile, which they get to through their avatar; without one, the form that makes it. */
export default function MePage() {
  const { t } = useTranslation("community");
  const { data, error, refetch } = useMyCommunity();
  const pond = <Pond instead={useCameOut(data && !!data.profile?.on)} />;
  if (data?.profile)
    return (
      <div className="view">
        <Mine mine={data} profile={data.profile} pond={pond} />
        <Blocked people={data.blocked} />
      </div>
    );
  return (
    <div className="view">
      <div className="view-header">
        <h1>{t("title")}</h1>
      </div>
      {data ? (
        <section className="panel profile-new">
          <ProfileForm isNew saved={{ ...data.suggested, line: "", on: false, mastery: false, company: false }} mastered={data.mastered} />
        </section>
      ) : error ? (
        <LoadError message={error.message} onRetry={refetch} />
      ) : (
        <Skeleton shape="cards" count={1} />
      )}
      {pond}
      {data && <Blocked people={data.blocked} />}
    </div>
  );
}

function Mine({ mine, profile, pond }: { mine: MyCommunity; profile: NonNullable<MyCommunity["profile"]>; pond: ReactNode }) {
  const { t } = useTranslation(["community", "translation"]);
  const [editing, setEditing] = useState(false);
  const [writing, setWriting] = useState(false);
  // In the address: the news that a drawing is ready opens it.
  const [params, setParams] = useSearchParams();
  const slot = ART_SLOTS.find((each) => each === params.get("art"));
  const busy = useDrawings().map(({ args }) => args.slot);
  const { name, handle, line, on, company } = profile;
  const of = { ...profile, paths: mine.tracks.flatMap(({ published }) => published ?? []) };
  return (
    <article className="profile">
      {/* The dialog over it shows the same. */}
      <Cover of={of} busy={slot ? [] : busy}>
        <Button className="button button-small cover-change-banner" onClick={() => setParams({ art: "banner" })}>
          {t("art.changeBanner")}
        </Button>
        <Button
          className="button button-small button-icon cover-change-avatar"
          aria-label={t("art.changeAvatar")}
          title={t("art.changeAvatar")}
          onClick={() => setParams({ art: "avatar" })}
        >
          <Icon svg={cameraIcon} />
        </Button>
      </Cover>
      <Who
        person={profile}
        note={on ? <Link to={`/people/${handle}`}>{t("asOthers")}</Link> : <span className="chip chip-neutral">{t("off")}</span>}
      >
        <Button className="button" onClick={() => setEditing(true)}>
          {t("edit")}
        </Button>
        <Button className="button" onClick={() => setWriting(true)}>
          {t("studyaid.view.postcard.title", { ns: "translation" })}
        </Button>
      </Who>
      {pond}
      <Tracks tracks={mine.tracks} profile={profile} />
      {editing && (
        <Dialog title={t("edit")} onClose={() => setEditing(false)}>
          <ProfileForm saved={{ name, handle, line, on, mastery: !!profile.mastery, company }} mastered={mine.mastered} onClose={() => setEditing(false)} />
        </Dialog>
      )}
      {writing && <Postcard profile={profile} tracks={mine.tracks} onClose={() => setWriting(false)} />}
      {slot && <ArtDialog key={slot} slot={slot} of={of} drawn={mine.drawn[slot]} onClose={() => setParams({}, { replace: true })} />}
    </article>
  );
}

function Tracks({ tracks, profile: { on } }: Pick<MyCommunity, "tracks"> & { profile: NonNullable<MyCommunity["profile"]> }) {
  const { t } = useTranslation("community");
  const { ask, dialog } = useConfirm();
  const navigate = useNavigate();
  const [editing, setEditing] = useState<string>();
  const unpublish = useMyChange(api.unpublishPath);
  const turnOn = useMyChange(async () => {
    // As it is now: they may have changed it since the notice.
    const { handle, name, line } = (await api.community()).profile!;
    return api.savePublicProfile({ on: true, handle, name, line });
  });
  // What they wrote for others stays as it was; the first time there is nothing.
  const publish = useMyChange((track: string) => api.publishPath(track, {}), {
    onDone: (mine, track) => {
      const card = mine.tracks.find((each) => each.track === track)?.published;
      if (!card) return;
      const first = !published.some((each) => each.track === track);
      toast.success(t(first ? "paths.published" : "paths.updated", { name: card.name }), {
        description: on ? undefined : t("paths.hidden"),
        action: on ? { label: t("paths.see"), onClick: () => void navigate(`/paths/${card.id}`) } : { label: t("paths.turnOn"), onClick: () => turnOn.mutate() },
        cancel: first ? { label: t("paths.undo"), onClick: () => unpublish.mutate(track) } : undefined,
        duration: 10_000,
      });
    },
  });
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
              <Button className="button button-small" disabled={publish.isPending} pending={publish.isPending && publish.variables === track} onClick={() => publish.mutate(track)}>
                {t("paths.update")}
              </Button>
              <Button className="button button-small" onClick={() => setEditing(track)}>
                {t("paths.edit")}
              </Button>
              <Menu
                label={t("people.actions")}
                disabled={unpublish.isPending}
                items={[
                  {
                    label: t("paths.unpublish"),
                    icon: unpublishIcon,
                    onSelect: () =>
                      ask({
                        title: t("paths.askUnpublish", { name: card.name }),
                        description: t("paths.unpublishKeeps"),
                        confirm: t("paths.unpublish"),
                        onConfirm: () => unpublish.mutate(track),
                      }),
                  },
                ]}
              />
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
                <Button className="button button-small" disabled={publish.isPending} pending={publish.isPending && publish.variables === track} onClick={() => publish.mutate(track)}>
                  {t("paths.publish")}
                </Button>
              </PathCard>
            ))}
          </PathCards>
        </section>
      )}
      {dialog}
      {editing !== undefined && <PublishPath track={editing} onClose={() => setEditing(undefined)} />}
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
