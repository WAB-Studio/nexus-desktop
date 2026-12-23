import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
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
  const [chosen, setChosen] = useState(zone);
  // Everything told by days is another.
  const save = useMutation({ mutationFn: api.setZone, onSuccess: () => queries.invalidateQueries() });
  const here = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const offset = (timeZone: string) =>
    new Intl.DateTimeFormat(i18n.language, { timeZone, timeZoneName: "shortOffset" }).formatToParts().find(({ type }) => type === "timeZoneName")!.value;
  // First, the ones it may well be; one the server took under another name is among them.
  const zones = [...new Set([zone, here, ...Intl.supportedValuesOf("timeZone")])];
  return (
    <form
      className="study-setting"
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate(chosen);
      }}
    >
      <label htmlFor={id}>{t("zone.label")}</label>
      <div className="study-setting-row">
        <Picker
          id={id}
          label={t("zone.label")}
          value={chosen}
          choices={zones.map((value) => ({ value, label: `${value.replaceAll("_", " ")} · ${offset(value)}` }))}
          disabled={save.isPending}
          onChange={setChosen}
        />
        {chosen !== zone && (
          <Button type="submit" className="button button-small button-primary" pending={save.isPending}>
            {t("save", { ns: "common" })}
          </Button>
        )}
      </div>
    </form>
  );
}
