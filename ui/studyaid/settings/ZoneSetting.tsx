import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../../common/Button";
import { Picker } from "../../common/Picker";
import { api } from "../data/client";

/** Where the student's days begin and end: their goals, their habits and their reviews. It is theirs, not this PC's:
 * travelling never changes it, only choosing another and saving it. */
export function ZoneSetting({ zone }: { zone: string }) {
  const { t, i18n } = useTranslation(["settings", "common"]);
  const queries = useQueryClient();
  const id = useId();
  const picker = useRef<HTMLButtonElement>(null);
  // Undefined: as it is saved.
  const [draft, setDraft] = useState<string>();
  const chosen = draft ?? zone;
  const save = useMutation({
    mutationFn: api.setZone,
    onSuccess: async (_, saved) => {
      // Everything told by days is another.
      await queries.invalidateQueries();
      setDraft((now) => (now === saved ? undefined : now));
    },
  });
  const here = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const offset = (timeZone: string) =>
    new Intl.DateTimeFormat(i18n.language, { timeZone, timeZoneName: "shortOffset" }).formatToParts().find(({ type }) => type === "timeZoneName")!.value;
  // First, the ones it may well be; one the server took under another name is among them.
  const zones = [...new Set([zone, here, ...Intl.supportedValuesOf("timeZone")])];
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        // The button goes once it is saved.
        picker.current?.focus();
        save.mutate(chosen);
      }}
    >
      <label htmlFor={id}>{t("zone.label")}</label>
      <div className="study-setting-row">
        <Picker
          id={id}
          buttonRef={picker}
          label={t("zone.label")}
          value={chosen}
          choices={zones.map((value) => ({ value, label: `${value.replaceAll("_", " ")} · ${offset(value)}` }))}
          onChange={setDraft}
        />
        {chosen !== zone && (
          <Button type="submit" className="button button-small" pending={save.isPending}>
            {t("save", { ns: "common" })}
          </Button>
        )}
      </div>
    </form>
  );
}
