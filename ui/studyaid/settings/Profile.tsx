import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../../common/Button";
import { useKept } from "../../common/kept";
import { LoadError } from "../../common/LoadError";
import { Skeleton } from "../../common/Skeleton";
import { ActionError } from "../common/ActionError";
import { MarkdownField } from "../common/MarkdownField";
import { StudyMarkdown } from "../common/StudyMarkdown";
import { api, keys } from "../data/client";

/** Who the student is, as the agents read it: a document, and its editor when they change it. */
export function Profile() {
  const { t } = useTranslation(["settings", "common"]);
  const queries = useQueryClient();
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
  if (error && !data) return <LoadError message={error.message} onRetry={refetch} />;
  if (!data) return <Skeleton shape="lines" />;
  const changed = draft !== null && draft !== data.content;
  return (
    <section className="study-profile">
      <div className="view-header">
        <h2 className="study-settings-title">{t("page.profileTab")}</h2>
        {!editing && (
          <Button ref={edit} className="button button-small" onClick={() => setDraft(data.content)}>
            {t("profile.edit")}
          </Button>
        )}
      </div>
      <p className="view-message">{t("profile.hint")}</p>
      {editing ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            save.mutate(draft);
          }}
          onKeyDown={(event) => {
            if (!event.ctrlKey || event.altKey || event.key.toLowerCase() !== "s") return;
            event.preventDefault();
            if (changed && !save.isPending) save.mutate(draft);
          }}
        >
          <MarkdownField label={t("page.profileTab")} rows={16} autoFocus value={draft} onChange={setDraft} />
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
        <StudyMarkdown text={data.content} className="study-profile-text" />
      )}
    </section>
  );
}
