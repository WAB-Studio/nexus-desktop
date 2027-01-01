import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { MAX_CAPYBARA_NAME } from "studyaid-client/api-bodies";
import { Button } from "../../common/Button";
import { useKept } from "../../common/kept";
import { TextField } from "../../common/TextBox";
import { ActionError } from "../common/ActionError";
import { api, keys } from "../data/client";
import { useStatus } from "../data/status";

/** Asks once what the capybara is called; afterwards it is in Settings. `onDone`: what had the focus is gone. */
export function NameIt({ onDone }: { onDone: () => void }) {
  const { t } = useTranslation(["translation", "common"]);
  const queries = useQueryClient();
  const id = useId();
  const { data: status } = useStatus();
  const [asked, setAsked] = useKept<boolean>("studyaid.capybara.asked");
  const [name, setName] = useState("");
  const save = useMutation({
    mutationFn: api.nameCapybara,
    onSuccess: async () => {
      await queries.invalidateQueries({ queryKey: keys.status });
      onDone();
    },
    meta: { inlineError: true },
  });
  // Undefined, the server does not know of names yet.
  if (asked || status?.capybaraName !== null) return null;
  return (
    <form
      className="rest-name rise"
      onSubmit={(event) => {
        event.preventDefault();
        if (name.trim()) save.mutate(name.trim());
      }}
    >
      <label htmlFor={id}>{t("studyaid.view.capybara.askName")}</label>
      <TextField id={id} autoComplete="off" maxLength={MAX_CAPYBARA_NAME} value={name} onChange={(event) => setName(event.target.value)} />
      <div className="rest-choices">
        <Button
          className="button button-ghost"
          disabled={save.isPending}
          onClick={() => {
            setAsked(true);
            onDone();
          }}
        >
          {t("studyaid.view.capybara.notNow")}
        </Button>
        <Button type="submit" className="button" disabled={!name.trim()} pending={save.isPending}>
          {t("save", { ns: "common" })}
        </Button>
      </div>
      {save.error && <ActionError>{save.error.message}</ActionError>}
    </form>
  );
}
