import cameraIcon from "@fluentui/svg-icons/icons/camera_20_regular.svg?raw";
import showIcon from "@fluentui/svg-icons/icons/eye_20_regular.svg?raw";
import hideIcon from "@fluentui/svg-icons/icons/eye_off_20_regular.svg?raw";
import leaveIcon from "@fluentui/svg-icons/icons/sign_out_20_regular.svg?raw";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useSearchParams } from "react-router";
import { toast } from "sonner";
import { ART_SLOTS, type MyCommunity } from "studyaid-client/community";
import { Button } from "../../common/Button";
import { Dialog } from "../../common/Dialog";
import { Icon } from "../../common/Icon";
import { LoadError } from "../../common/LoadError";
import { Menu } from "../../common/Menu";
import { Skeleton } from "../../common/Skeleton";
import { useCurriculum, useTrackColors } from "../curriculum/useCurriculum";
import { api } from "../data/client";
import { useConnected } from "../data/connection";
import { Cover } from "./Art";
import { ArtDialog, useDrawings } from "./ArtDialog";
import { Person } from "./CommunityPage";
import { Enter } from "./Enter";
import { Lines } from "./Lines";
import { PathCard, PathCards } from "./PathCards";
import { Pond } from "./Pond";
import { ProfileForm } from "./ProfileForm";
import { useBlock, useMyChange, useMyCommunity } from "./useCommunity";
import { MyWeek } from "./Weeks";
import { Mastered, Who } from "./Who";

/** The student's own profile, which they get to through their avatar: as the others see it or would. */
export default function MePage() {
  const { data, error, refetch } = useMyCommunity();
  return (
    <div className="view">
      {data ? (
        <Mine mine={data} />
      ) : error ? (
        <LoadError message={error.message} onRetry={refetch} />
      ) : (
        <Skeleton shape="cards" count={1} />
      )}
    </div>
  );
}

function Mine({ mine }: { mine: MyCommunity }) {
  const { t } = useTranslation(["community", "translation"]);
  const [editing, setEditing] = useState(false);
  const connected = useConnected();
  // In the address: the news that a drawing is ready opens it.
  const [params, setParams] = useSearchParams();
  const slot = ART_SLOTS.find((each) => each === params.get("art"));
  const busy = useDrawings().map(({ args }) => args.slot);
  const { data: curriculum } = useCurriculum();
  const colorOf = useTrackColors();
  const color = (name: string) => colorOf(curriculum?.tracks.find((each) => each.name === name)?.id ?? "");
  const person = mine.profile ?? { ...mine.suggested, line: "", avatar: null, banner: null };
  const { name, handle, line } = person;
  const of = { ...person, paths: mine.tracks.flatMap(({ card, hidden }) => (hidden ? [] : card)) };
  return (
    <article className="profile">
      {/* The dialog over it shows the same. */}
      <Cover of={of} busy={slot ? [] : busy}>
        {mine.profile && (
          <>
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
          </>
        )}
      </Cover>
      <div className="profile-columns">
        <aside className="profile-aside">
          <Who person={person} menu={mine.in && <Leave />}>
            {mine.in ? <Link className="link" to={`/people/${handle}`}>{t("asOthers")}</Link> : <span className="chip chip-neutral">{t("studyaid.view.community.alone", { ns: "translation" })}</span>}
            <Button className="button" disabled={!connected} onClick={() => setEditing(true)}>
              {t("edit")}
            </Button>
          </Who>
          <Mastered mastery={mine.mastered} color={color} />
        </aside>
        <div className="profile-main">
          {mine.in ? <MyWeek {...mine} color={color} /> : <Enter />}
          <Pond />
          {mine.in && <Tracks tracks={mine.tracks} />}
          {mine.lines.length > 0 && (
            <section className="profile-section">
              <h2>{t("studyaid.view.community.latest", { ns: "translation" })}</h2>
              <Lines lines={mine.lines} />
            </section>
          )}
          <Blocked people={mine.blocked} />
        </div>
      </div>
      {editing && (
        <Dialog title={t("edit")} onClose={() => setEditing(false)}>
          <ProfileForm saved={{ name, handle, line }} onClose={() => setEditing(false)} />
        </Dialog>
      )}
      {slot && mine.profile && <ArtDialog key={slot} slot={slot} of={of} drawn={mine.drawn[slot]} onClose={() => setParams({}, { replace: true })} />}
    </article>
  );
}

/** Out in one press, which can be undone. */
function Leave() {
  const { t } = useTranslation(["community", "translation"]);
  const say = (key: string) => t(`studyaid.view.community.${key}`, { ns: "translation" });
  // It is no answer about their week: what was not asked is still to ask.
  const back = useMyChange(() => api.enterCommunity(false));
  const leave = useMyChange(api.leaveCommunity, {
    onDone: () => void toast.success(say("left"), { action: { label: say("undo"), onClick: () => back.mutate() }, duration: 10_000 }),
  });
  return <Menu label={t("people.actions")} disabled={leave.isPending} items={[{ label: say("leave"), icon: leaveIcon, onSelect: () => leave.mutate() }]} />;
}

/** Their paths, each of which the others see unless it is hidden. */
function Tracks({ tracks }: Pick<MyCommunity, "tracks">) {
  const { t } = useTranslation(["community", "translation"]);
  const connected = useConnected();
  const hide = useMyChange(({ track, hidden }: { track: string; hidden: boolean }) => api.hidePath(track, hidden));
  return (
    <section className="profile-section">
      <h2>{t("community.paths")}</h2>
      {tracks.length === 0 && <p className="view-message">{t("studyaid.view.community.noPaths", { ns: "translation" })}</p>}
      <PathCards>
        {tracks.map(({ track, card, hidden, path }) => (
          <PathCard
            key={track}
            id={path}
            card={card}
            hidden={hidden}
            note={!hidden && !path ? t("studyaid.view.community.onlyMastered", { ns: "translation" }) : undefined}
            menu={
              <Menu
                label={t("people.actions")}
                disabled={hide.isPending || !connected}
                items={[
                  {
                    label: t(`studyaid.view.community.${hidden ? "show" : "hide"}`, { ns: "translation" }),
                    icon: hidden ? showIcon : hideIcon,
                    onSelect: () => hide.mutate({ track, hidden: !hidden }),
                  },
                ]}
              />
            }
          />
        ))}
      </PathCards>
    </section>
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
