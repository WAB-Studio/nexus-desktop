import { useEffect, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { listAccounts, saveRecipient, type Account, type RecipientKind } from "../api/inbox";
import { Button } from "../common/Button";
import { Picker } from "../common/Picker";
import { useAction } from "../common/useAction";

const KINDS: RecipientKind[] = ["person", "payee", "own_account"];

interface Props {
  number: string;
  /** Runs the save, so the Inbox shows its errors and reloads. */
  onSave: (save: () => Promise<unknown>) => Promise<unknown>;
}

// RF-12: a number the message names that HomeFund doesn't know yet, saved once with what it is.
export function RecipientForm({ number, onSave }: Props) {
  const { t } = useTranslation();
  const id = useId();
  const [name, setName] = useState("");
  const [kind, setKind] = useState<RecipientKind>("person");
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [accountId, setAccountId] = useState("");
  const saving = useAction(onSave);

  useEffect(() => {
    if (kind === "own_account" && accounts.length === 0) listAccounts().then(setAccounts, () => {});
  }, [kind, accounts.length]);

  const ready = name.trim() !== "" && (kind !== "own_account" || accountId !== "");

  return (
    <form
      className="inbox-actions"
      onSubmit={(event) => {
        event.preventDefault();
        if (!ready) return;
        const recipient = { identifier: number, name: name.trim(), kind };
        void saving.run(() => saveRecipient(kind === "own_account" ? { ...recipient, accountId } : recipient));
      }}
    >
      <p className="delivery-line">{t("inbox.recipient.unknown", { number })}</p>
      <input
        className="inbox-field"
        aria-label={t("inbox.recipient.name")}
        placeholder={t("inbox.recipient.name")}
        value={name}
        onChange={(event) => setName(event.target.value)}
      />
      <label htmlFor={`${id}-kind`} className="delivery-line">
        {t("inbox.recipient.kind")}
      </label>
      <Picker
        id={`${id}-kind`}
        label={t("inbox.recipient.kind")}
        value={kind}
        onChange={(value) => setKind(value as RecipientKind)}
        choices={KINDS.map((value) => ({ value, label: t(`inbox.recipient.kinds.${value}`) }))}
      />
      {kind === "own_account" && (
        <Picker
          label={t("inbox.recipient.account")}
          value={accountId}
          onChange={setAccountId}
          choices={accounts.map((account) => ({ value: account.id, label: account.name }))}
        />
      )}
      <Button type="submit" className="inbox-button" disabled={!ready} pending={saving.pending}>
        {t("inbox.recipient.save")}
      </Button>

    </form>
  );
}
