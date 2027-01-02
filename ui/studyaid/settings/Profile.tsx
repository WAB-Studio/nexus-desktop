import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useId, useRef } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../../common/Button";
import { Disclosure } from "../../common/Disclosure";
import { useKept } from "../../common/kept";
import { LoadError } from "../../common/LoadError";
import { Skeleton } from "../../common/Skeleton";
import { ActionError } from "../common/ActionError";
import { MarkdownField } from "../common/MarkdownField";
import { StudyMarkdown } from "../common/StudyMarkdown";
import { api, keys } from "../data/client";
import { useConnected } from "../data/connection";

/** Who the student is, as the agents read it: a document, and its editor when they change it. */
export function Profile() {
  const { t } = useTranslation(["settings", "common"]);
  const queries = useQueryClient();
  const title = useId();
  const { data, error, refetch } = useQuery({ queryKey: keys.profile, queryFn: api.profile });
  /** What is being written; `null`, it is read. */
  const [draft, setDraft] = useKept<string | null>("studyaid.profile");
  const save = useMutation({
    mutationFn: api.saveProfile,
    onSuccess: (saved) => {
      queries.setQueryData(keys.profile, saved);
      setDraft(null);
    },
    meta: { inlineError: true },
  });
  const editing = draft !== null;
  const edit = useRef<HTMLButtonElement>(null);
  const edited = useRef(editing);
  useEffect(() => {
    // The editor's buttons, one of which had the focus, are gone.
    if (edited.current && !editing) edit.current?.focus();
    edited.current = editing;
  }, [editing]);
  const connected = useConnected();
  const changed = connected && data !== undefined && editing && draft !== data.content;
  const heading = <h2 id={title}>{t("page.profileTab")}</h2>;
  return (
    <section className="settings-group study-profile" aria-labelledby={title}>
      {(editing || (error && !data)) && heading}
      {error && !data ? (
        <LoadError message={error.message} onRetry={refetch} />
      ) : editing ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            save.mutate(draft);
          }}
          onKeyDown={(event) => {
            if (!(event.ctrlKey || event.metaKey) || event.altKey || event.key.toLowerCase() !== "s") return;
            event.preventDefault();
            if (changed && !save.isPending) save.mutate(draft);
          }}
        >
          <MarkdownField place="profile" label={t("page.profileTab")} rows={16} autoFocus value={draft} onChange={setDraft} />
          {save.error && <ActionError>{save.error.message}</ActionError>}
          <div className="study-setting-row">
            <Button type="submit" className="button button-primary" disabled={!changed} pending={save.isPending}>
              {t("save", { ns: "common" })}
            </Button>
            <Button
              className="button"
              disabled={save.isPending}
              onClick={() => {
                save.reset();
                setDraft(null);
              }}
            >
              {t("cancel", { ns: "common" })}
            </Button>
            {changed && <span className="view-message">{t("documentEditor.unsaved")}</span>}
          </div>
        </form>
      ) : (
        <>
          <Disclosure lazy summary={heading}>
            {data ? <StudyMarkdown text={data.content} className="study-profile-text" /> : <Skeleton shape="lines" />}
          </Disclosure>
          <Button ref={edit} className="button button-small" disabled={!data || !connected} onClick={() => setDraft(data!.content)}>
            {t("profile.edit")}
          </Button>
        </>
      )}
    </section>
  );
}
