import { useQuery } from "@tanstack/react-query";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { MAX_PUBLIC_GOAL, type PathDraft } from "studyaid-client/community";
import { Button } from "../../common/Button";
import { Dialog } from "../../common/Dialog";
import { LoadError } from "../../common/LoadError";
import { Skeleton } from "../../common/Skeleton";
import { TextBox } from "../../common/TextBox";
import { ActionError } from "../common/ActionError";
import { api, keys } from "../data/client";
import { isGone, unlessGone } from "./gone";
import { PathContents } from "./PathContents";
import { PathCounts } from "./PathCounts";
import { PathLogo } from "./PathLogo";
import { useMyChange } from "../people/useCommunity";
import "./paths.css";

/** What is there only once the dialog has loaded. */
const focus = (control: HTMLElement | null) => control?.focus();

/** What a published path says to others: its goal and how it is worked, with all that they see. Saving takes it as it is now. */
export function PublishPath({ track, onClose }: { track: string; onClose: () => void }) {
  const { t } = useTranslation(["paths", "common"]);
  // Read anew each time it opens: what shows is what is published.
  const draft = useQuery({ queryKey: keys.pathDraft(track), queryFn: () => api.pathDraft(track), retry: unlessGone, gcTime: 0 });
  const [written, setWritten] = useState<string>();
  const goal = written ?? draft.data?.goal ?? "";
  const [chosen, setChosen] = useState<boolean>();
  const approach = chosen ?? draft.data?.approachShown ?? false;
  const publish = useMyChange(() => api.publishPath(track, { goal, approach }), { inline: true, onDone: onClose });
  return (
    <Dialog
      title={t("publish.title")}
      description={draft.data && t("publish.never")}
      size="wide"
      onClose={onClose}
      actions={
        draft.data && (
          <>
            <Button className="button" onClick={onClose}>
              {t("common:cancel")}
            </Button>
            <Button className="button button-primary" pending={publish.isPending} onClick={() => publish.mutate()}>
              {t("publish.save")}
            </Button>
          </>
        )
      }
    >
      {draft.data ? (
        <div className="path-form">
          <Goal value={goal} onChange={setWritten} />
          <Preview draft={draft.data} />
          {draft.data.approach && <Approach text={draft.data.approach} included={approach} onChange={setChosen} />}
          {publish.error && <ActionError>{publish.error.message}</ActionError>}
        </div>
      ) : draft.error ? (
        <LoadError message={draft.error.message} onRetry={isGone(draft.error) ? undefined : draft.refetch} />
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
  const { t } = useTranslation("paths");
  const id = useId();
  return (
    <section className="path-preview" aria-labelledby={id}>
      <h3 id={id}>{t("publish.preview")}</h3>
      <p className="path-summary">
        <PathLogo path={draft} size="lg" />
        <span>
          {draft.name}
          <span className="path-note">
            <PathCounts path={draft} />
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
