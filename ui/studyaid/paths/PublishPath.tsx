import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { MAX_PUBLIC_GOAL, type PathDraft } from "studyaid-client/community";
import { Button } from "../../common/Button";
import { Dialog } from "../../common/Dialog";
import { useKept } from "../../common/kept";
import { LoadError } from "../../common/LoadError";
import { Skeleton } from "../../common/Skeleton";
import { TextBox } from "../../common/TextBox";
import { ActionError } from "../common/ActionError";
import { api, keys } from "../data/client";
import { isGone, unlessGone } from "./gone";
import { PathContents } from "./PathContents";
import { PathLogo } from "./PathLogo";
import "./paths.css";

/** What is there only once the dialog has loaded. */
const focus = (control: HTMLElement | null) => control?.focus();

/** Publishes a track, or takes a new copy of a published one, after showing all that others will see of it. */
export function PublishPath({ track, onClose }: { track: string; onClose: () => void }) {
  const { t } = useTranslation(["paths", "common"]);
  const queries = useQueryClient();
  const me = useQuery({ queryKey: keys.myCommunity, queryFn: api.community });
  // Read anew each time it opens: what shows is what is published.
  const draft = useQuery({ queryKey: keys.pathDraft(track), queryFn: () => api.pathDraft(track), retry: unlessGone, gcTime: 0 });
  const [written, setWritten] = useKept<string>(`studyaid.publish.${track}`);
  const goal = written ?? draft.data?.goal ?? "";
  const [chosen, setChosen] = useState<boolean>();
  const approach = chosen ?? draft.data?.approachShown ?? false;
  const publish = useMutation({
    mutationFn: () => api.publishPath(track, { goal, approach }),
    meta: { inlineError: true },
    onSuccess: (mine) => {
      queries.setQueryData(keys.myCommunity, mine);
      void queries.invalidateQueries({ queryKey: keys.community });
      onClose();
    },
  });

  const failed = [me, draft].find((query) => query.error && !query.data);
  const profileless = me.data?.profile === null;
  const ready = me.data?.profile && draft.data;
  const update = me.data?.tracks.some((each) => each.track === track && each.published);
  return (
    <Dialog
      title={t(update ? "publish.updateTitle" : "publish.title")}
      description={profileless ? t("publish.needsProfile") : ready && t("publish.never")}
      size={profileless ? "default" : "wide"}
      onClose={onClose}
      actions={
        profileless ? (
          <Link ref={focus} className="button button-primary" to="/me" onClick={onClose}>
            {t("publish.makeProfile")}
          </Link>
        ) : (
          ready && (
            <>
              <Button className="button" onClick={onClose}>
                {t("common:cancel")}
              </Button>
              <Button className="button button-primary" disabled={!goal.trim()} pending={publish.isPending} onClick={() => publish.mutate()}>
                {t(update ? "publish.update" : "publish.submit")}
              </Button>
            </>
          )
        )
      }
    >
      {profileless ? null : ready ? (
        <div className="path-form">
          {!me.data!.profile!.on && <p className="path-note">{t("publish.profileOff")}</p>}
          <Goal value={goal} onChange={setWritten} />
          <Preview draft={ready} />
          {ready.approach && <Approach text={ready.approach} included={approach} onChange={setChosen} />}
          {publish.error && <ActionError>{publish.error.message}</ActionError>}
        </div>
      ) : failed ? (
        <LoadError message={failed.error!.message} onRetry={isGone(failed.error) ? undefined : failed.refetch} />
      ) : (
        <Skeleton />
      )}
    </Dialog>
  );
}

function Goal({ value, onChange }: { value: string; onChange: (goal: string) => void }) {
  const { t } = useTranslation("paths");
  const id = useId();
  return (
    <div className="path-field">
      <label htmlFor={id}>{t("publish.goal")}</label>
      <TextBox
        ref={focus}
        id={id}
        grow
        rows={2}
        value={value}
        maxLength={MAX_PUBLIC_GOAL}
        placeholder={t("publish.goalQuestion")}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  );
}

function Preview({ draft }: { draft: PathDraft }) {
  const { t } = useTranslation(["paths", "settings"]);
  const id = useId();
  return (
    <section className="path-preview" aria-labelledby={id}>
      <h3 id={id}>{t("publish.preview")}</h3>
      <p className="path-summary">
        <PathLogo path={draft} size="lg" />
        <span>
          {draft.name}
          <span className="path-note">
            {t("path.courses", { count: draft.courses.length })} · {t("settings:proposal.topics", { count: draft.topics })}
          </span>
        </span>
      </p>
      <PathContents path={draft} />
    </section>
  );
}

/** How the track is worked, whole, and whether it goes too. */
function Approach({ text, included, onChange }: { text: string; included: boolean; onChange: (included: boolean) => void }) {
  const { t } = useTranslation("paths");
  const id = useId();
  return (
    <div className="path-field">
      <label className="path-check">
        <input type="checkbox" className="check" checked={included} aria-describedby={id} onChange={(event) => onChange(event.target.checked)} />
        {t("publish.approach")}
      </label>
      <p id={id} className="path-note">
        {t("publish.approachNote")}
      </p>
      <p className="path-lines path-quote">{text}</p>
    </div>
  );
}
