import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { MIN_WEEKLY } from "studyaid-client/api";
import { Button } from "../../common/Button";
import { NumberField } from "../../common/NumberField";
import { api, keys } from "../data/client";
import "../settings/settings.css";

const HOURS = { min: 0.5, max: 100, step: 0.5 };
const FIELD = "study-hours";

/** The hours a week the student has for study. A course in focus is never taken out when they go down. */
export function HoursForm() {
  const { t } = useTranslation(["settings", "common"]);
  const queries = useQueryClient();
  const { data } = useQuery({ queryKey: keys.focusBudget, queryFn: api.focusBudget });
  // Undefined: as it is saved.
  const [draft, setDraft] = useState<number | null>();
  const save = useMutation({
    mutationFn: api.setStudyHours,
    onSuccess: (budget) => {
      queries.setQueryData(keys.focusBudget, budget);
      setDraft(undefined);
      void queries.invalidateQueries({ queryKey: keys.focus });
    },
  });
  if (!data) return null;
  const hours = draft === undefined ? data.studyHours : draft;
  const valid = !Number.isNaN(hours);
  const changed = hours !== data.studyHours;
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (!valid || !changed || save.isPending) return;
        // The button goes once it is saved.
        document.getElementById(FIELD)?.focus();
        save.mutate(hours);
      }}
    >
      <label htmlFor={FIELD}>{t("curriculum.hours.label")}</label>
      <div className="study-setting-row">
        <NumberField id={FIELD} {...HOURS} value={hours} placeholder={t("curriculum.hours.unset")} onChange={setDraft} />
        {changed && (
          <Button type="submit" className="button button-small" disabled={!valid} pending={save.isPending}>
            {t("save", { ns: "common" })}
          </Button>
        )}
      </div>
    </form>
  );
}

/** Them beside the ones measured (which only inform), and what the focus holds with them. */
export function StudyHours() {
  const { t, i18n } = useTranslation("settings");
  const { data } = useQuery({ queryKey: keys.focusBudget, queryFn: api.focusBudget });
  if (!data) return null;
  const one = (number: number) => new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 1 }).format(number);
  const budget = data.budget !== null && [
    data.habitHours > 0 && t("curriculum.hours.habits", { hours: one(data.habitHours) }),
    t("curriculum.hours.budget", { budget: one(data.budget), load: one(data.load), min: MIN_WEEKLY }),
    data.load > data.budget && t("curriculum.hours.over"),
  ];
  return (
    <div className="syllabus-hours">
      <HoursForm />
      <p className="syllabus-note">
        {[
          data.measuredHours === null
            ? t("curriculum.hours.notMeasured")
            : t("curriculum.hours.measured", { hours: one(data.measuredHours), minutes: data.minutesPerExercise }),
          ...(budget || [t("curriculum.hours.default", { count: data.defaultTracks })]),
        ]
          .filter(Boolean)
          .join(" ")}
      </p>
    </div>
  );
}
