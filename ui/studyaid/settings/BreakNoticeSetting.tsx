import { useMutation } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { breakNotice, onBreakNotice, setBreakNotice, type BreakNotice } from "../../api/studyaidRest";
import { Picker } from "../../common/Picker";
import { Switch } from "../../common/Switch";
import { follow } from "../data/follow";
import { answered } from "../data/server";

const HOURS = Array.from({ length: 24 }, (_, hour) => ({ value: String(hour), label: `${String(hour).padStart(2, "0")}:00` }));

/** The capybara that says a break ended, and its hours: this PC's, not the student's. The notice turns it off too. */
export function BreakNoticeSetting() {
  const { t } = useTranslation("translation", { keyPrefix: "studyaid.view.rest" });
  const [notice, setNotice] = useState<BreakNotice | null>();
  useEffect(() => follow(breakNotice, onBreakNotice, setNotice), []);
  // One after another: the last one chosen stays. The core answers with what it kept.
  const save = useMutation({ mutationFn: (notice: BreakNotice) => answered(setBreakNotice(notice)), scope: { id: "break-notice" } });
  if (!notice) return null;
  const hour = (end: "from" | "to") => (
    <Picker
      label={t(end)}
      value={String(notice[end])}
      choices={HOURS}
      onChange={(value) => save.mutate({ ...notice, [end]: Number(value) })}
    />
  );
  return (
    <>
      <Switch label={t("notice")} checked={notice.on} onChange={(on) => save.mutate({ ...notice, on })} />
      {notice.on && (
        <div role="group" aria-label={t("hours")}>
          <span>{t("hours")}</span>
          <div className="study-setting-row">
            {hour("from")}
            {hour("to")}
          </div>
        </div>
      )}
    </>
  );
}
