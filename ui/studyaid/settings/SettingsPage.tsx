// What is the student's own in studyAid. The theme, the voice models and the account are Nexus's Settings.
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useId, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Navigate, useSearchParams } from "react-router";
import { LOCALE_IDS, LOCALES, type Locale } from "studyaid-client/i18n";
import { Disclosure } from "../../common/Disclosure";
import { Picker } from "../../common/Picker";
import { api, keys } from "../data/client";
import { useStatus } from "../data/status";
import { designerLink } from "../lib/roadmap";
import { SoundSetting } from "../notifications/SoundSetting";
import { TextSizeSetting } from "../TextSizeSetting";
import { Logs } from "./Logs";
import { Profile } from "./Profile";
import "./settings.css";
import { ZoneSetting } from "./ZoneSetting";

export default function SettingsPage() {
  const { t } = useTranslation("settings");
  const [params] = useSearchParams();
  const { data: status } = useStatus();
  // The syllabus was here.
  if (params.get("tab") === "curriculum") return <Navigate to={designerLink(params.get("ask") ?? undefined)} replace />;
  return (
    <div className="view">
      <div className="view-header">
        <h1>{t("page.title")}</h1>
      </div>
      <div className="study-settings">
        <LanguageSetting />
        {status?.zone && <ZoneSetting key={status.zone} zone={status.zone} />}
        <Setting title={t("studyaid.view.textSize", { ns: "translation" })}>
          <TextSizeSetting />
        </Setting>
        <Setting title={t("sounds.label")}>
          <SoundSetting />
        </Setting>
      </div>
      <Profile />
      {/* Whoever runs studyAid turned them on. */}
      {status?.debug && (
        <Disclosure lazy summary={t("page.logsTab")} summaryClassName="study-settings-title">
          <Logs />
        </Disclosure>
      )}
    </div>
  );
}

const Setting = ({ title, children }: { title: string; children: ReactNode }) => (
  <div className="study-setting">
    <h2>{title}</h2>
    {children}
  </div>
);

/** Of studyAid, and of all the agents write to the student. */
function LanguageSetting() {
  const { t, i18n } = useTranslation("settings");
  const queries = useQueryClient();
  const save = useMutation({ mutationFn: api.setLanguage, onSuccess: () => queries.invalidateQueries({ queryKey: keys.status }) });
  const id = useId();
  return (
    <div className="study-setting">
      <label htmlFor={id}>{t("language.label")}</label>
      <Picker
        id={id}
        label={t("language.label")}
        value={i18n.language}
        choices={LOCALE_IDS.map((value) => ({ value, label: LOCALES[value], lang: value }))}
        disabled={save.isPending}
        onChange={(language) => save.mutate(language as Locale)}
      />
    </div>
  );
}
