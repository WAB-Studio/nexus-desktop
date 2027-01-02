// All the student has in studyAid: a copy of it, and its deletion. Their account is Nexus's Settings.
import { useMutation, useQuery } from "@tanstack/react-query";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import { deleteData, exportData } from "../../api/studyaid";
import { Button } from "../../common/Button";
import { Dialog } from "../../common/Dialog";
import { forgetKept } from "../../common/kept";
import { LoadError } from "../../common/LoadError";
import { Skeleton } from "../../common/Skeleton";
import { TextField } from "../../common/TextBox";
import { ActionError } from "../common/ActionError";
import { api, keys } from "../data/client";
import { answered, type ApiError } from "../data/server";
import { forgetTabs } from "../exercise/center/useCenter";
import { startOver } from "../routes";

export function YourData() {
  const { t } = useTranslation("account");
  const id = useId();
  const [deleting, setDeleting] = useState(false);
  return (
    <section className="settings-group study-settings-card" aria-labelledby={id}>
      <h2 id={id}>{t("title")}</h2>
      <CopyOfAll />
      <div>
        <span>{t("delete.label")}</span>
        <Button className="button button-small button-danger" onClick={() => setDeleting(true)}>
          {t("delete.open")}
        </Button>
      </div>
      {deleting && <DeleteAll onClose={() => setDeleting(false)} />}
    </section>
  );
}

/** A row, in the card and before deleting. */
function CopyOfAll() {
  const { t } = useTranslation("account");
  const copy = useMutation({ mutationFn: () => answered(exportData()), meta: { inlineError: true } });
  const error = copy.error as ApiError | null;
  return (
    <div className="study-copy">
      <div className="study-setting-row">
        {t("copy.label")}
        <span role="status" className="study-setting-saved">
          {copy.data && t("copy.saved")}
        </span>
      </div>
      <div className="study-setting-row">
        <Button className="button button-small" pending={copy.isPending} onClick={() => copy.mutate()}>
          {t("copy.download")}
        </Button>
        {error && <ActionError>{error.code === "failed" ? t("copy.failed") : error.message}</ActionError>}
      </div>
    </div>
  );
}

const GOES = ["study", "unsent", "published"] as const;
const STAYS = ["nexus", "backups", "adapted", "others"] as const;

function DeleteAll({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation(["account", "common"]);
  const id = useId();
  const navigate = useNavigate();
  const [written, setWritten] = useState("");
  const account = useQuery({ queryKey: keys.account, queryFn: api.account });
  const confirm = account.data?.confirm;
  const remove = useMutation({
    mutationFn: (written: string) => answered(deleteData(written)),
    // On its own: the server is gone from under this screen by then.
    onSuccess: () => {
      forgetKept();
      forgetTabs();
      startOver(navigate);
      toast.success(t("delete.done"));
    },
    meta: { inlineError: true },
  });
  // As the server compares them.
  const right = confirm !== undefined && written.trim().normalize() === confirm.trim().normalize();
  const close = () => !remove.isPending && onClose();
  return (
    <Dialog
      title={t("delete.title")}
      onClose={close}
      actions={
        <>
          <Button className="button" disabled={remove.isPending} onClick={close}>
            {t("cancel", { ns: "common" })}
          </Button>
          <Button type="submit" form={id} className="button button-danger" disabled={!right} pending={remove.isPending}>
            {t("delete.confirm")}
          </Button>
        </>
      }
    >
      <form
        id={id}
        className="study-delete"
        onSubmit={(event) => {
          event.preventDefault();
          if (right) remove.mutate(written);
        }}
      >
        <h3>{t("delete.goes")}</h3>
        <ul>
          {GOES.map((what) => (
            <li key={what}>{t(`delete.goesItems.${what}`)}</li>
          ))}
        </ul>
        <h3>{t("delete.stays")}</h3>
        <ul>
          {STAYS.map((what) => (
            <li key={what}>{t(`delete.staysItems.${what}`)}</li>
          ))}
        </ul>
        <CopyOfAll />
        {account.error ? (
          <LoadError message={account.error.message} onRetry={account.refetch} />
        ) : confirm === undefined ? (
          <Skeleton shape="lines" count={2} />
        ) : (
          <label>
            {t("delete.write", { confirm })}
            <TextField autoComplete="off" value={written} onChange={(event) => setWritten(event.target.value)} />
          </label>
        )}
        {remove.error && <ActionError>{remove.error.message}</ActionError>}
      </form>
    </Dialog>
  );
}
