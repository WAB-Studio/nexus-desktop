import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { MAX_CAPYBARA_NAME } from "studyaid-client/api-bodies";
import { Button } from "../../common/Button";
import { TextField } from "../../common/TextBox";
import { api, keys } from "../data/client";

/** What the student calls the capybara; empty, it has no name. */
export function CapybaraName({ name }: { name: string }) {
  const { t } = useTranslation(["translation", "common"]);
  const queries = useQueryClient();
  const id = useId();
  const box = useRef<HTMLInputElement>(null);
  // Undefined: as it is saved.
  const [draft, setDraft] = useState<string>();
  const written = (draft ?? name).trim();
  const save = useMutation({
    mutationFn: api.nameCapybara,
    onSuccess: async () => {
      await queries.invalidateQueries({ queryKey: keys.status });
      setDraft(undefined);
    },
  });
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (written === name) return;
        // The button goes once it is saved.
        box.current!.focus();
        save.mutate(written || null);
      }}
    >
      <label htmlFor={id}>{t("studyaid.view.capybara.name")}</label>
      <div className="study-setting-row">
        <TextField ref={box} id={id} autoComplete="off" maxLength={MAX_CAPYBARA_NAME} value={draft ?? name} onChange={(event) => setDraft(event.target.value)} />
        {written !== name && (
          <Button type="submit" className="button button-small" pending={save.isPending}>
            {t("save", { ns: "common" })}
          </Button>
        )}
      </div>
    </form>
  );
}
