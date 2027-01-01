// What is the student's own in studyAid. The theme, the voice models and the account are Nexus's Settings.
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useId, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Navigate, useSearchParams } from "react-router";
import { LOCALE_IDS, LOCALES, type Locale } from "studyaid-client/i18n";
import { Disclosure } from "../../common/Disclosure";
import { Picker } from "../../common/Picker";
import { RadioGroup } from "../../common/RadioGroup";
import "../../settings/settings.css";
import { Capybara } from "../capybara/Capybara";
import { HoursForm } from "../curriculum/StudyHours";
import { api, keys } from "../data/client";
import { useStatus } from "../data/status";
import { designerLink } from "../lib/roadmap";
import { setSoundLevel, SOUND_LEVELS, useSoundLevel } from "../lib/sounds";
import { BreakNoticeSetting } from "./BreakNoticeSetting";
import { CapybaraName } from "./CapybaraName";
import { Logs } from "./Logs";
import { Profile } from "./Profile";
import "./settings.css";
import { YourData } from "./YourData";
import { ZoneSetting } from "./ZoneSetting";

const SAVED_MS = 2000;

export default function SettingsPage() {
  const { t } = useTranslation("settings");
  const [params] = useSearchParams();
  const { data: status } = useStatus();
  // The syllabus was here.
  if (params.get("tab") === "curriculum") return <Navigate to={designerLink(params.get("ask") ?? undefined)} replace />;
  return (
    <div className="view settings">
      <div className="view-header">
        <h1>{t("page.title")}</h1>
      </div>
      <Card title={t("studyaid.view.cards.study", { ns: "translation" })}>
        <HoursForm />
        {status?.zone && <ZoneSetting zone={status.zone} />}
      </Card>
      <Card title={t("studyaid.view.cards.general", { ns: "translation" })}>
        <LanguageSetting />
        <Sounds />
        {status && status.capybaraName !== undefined && <CapybaraName name={status.capybaraName ?? ""} />}
        <BreakNoticeSetting />
      </Card>
      <Profile />
      <YourData />
      {/* Whoever runs studyAid turned them on. */}
      {status?.debug && (
        <Disclosure lazy summary={t("page.logsTab")} summaryClassName="study-settings-title">
          <Logs />
        </Disclosure>
      )}
    </div>
  );
}

/** A group of settings, a row each. */
function Card({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section className="settings-group study-settings-card" aria-labelledby={id}>
      <h2 id={id}>{title}</h2>
      {children}
    </section>
  );
}

/** What says, for a moment, that a setting with no button was saved. */
function useSaved() {
  const { t } = useTranslation();
  // How many times since it last said nothing: each one starts the moment again.
  const [times, setTimes] = useState(0);
  useEffect(() => {
    if (!times) return;
    const timer = setTimeout(() => setTimes(0), SAVED_MS);
    return () => clearTimeout(timer);
  }, [times]);
  return {
    say: () => setTimes((before) => before + 1),
    said: (
      <span role="status" className="study-setting-saved">
        {times > 0 && t("common.saved")}
      </span>
    ),
  };
}

/** Of studyAid, and of all the agents write to the student. */
function LanguageSetting() {
  const { t, i18n } = useTranslation("settings");
  const queries = useQueryClient();
  const { say, said } = useSaved();
  const save = useMutation({
    mutationFn: api.setLanguage,
    // One after another: the last one chosen stays.
    scope: { id: "language" },
    onSuccess: async () => {
      await queries.invalidateQueries({ queryKey: keys.status });
      say();
    },
  });
  const id = useId();
  return (
    <div>
      <div className="study-setting-row">
        <label htmlFor={id}>{t("language.label")}</label>
        {said}
      </div>
      <Picker
        id={id}
        label={t("language.label")}
        value={save.isPending ? save.variables : i18n.language}
        choices={LOCALE_IDS.map((value) => ({ value, label: LOCALES[value], lang: value }))}
        onChange={(language) => save.mutate(language as Locale)}
      />
    </div>
  );
}

/** How loud the news are; choosing one plays it, and the capybara hears it: loud, it stays under the water. */
function Sounds() {
  const { t } = useTranslation("settings");
  const { say, said } = useSaved();
  const level = useSoundLevel();
  const [does, setDoes] = useState<"cover" | "uncover" | "sigh">();
  return (
    <div>
      <div className="study-setting-row">
        {t("sounds.label")}
        {said}
      </div>
      <RadioGroup
        inline
        label={t("sounds.label")}
        value={level}
        choices={SOUND_LEVELS.map((value) => ({ value, label: t(`sounds.${value}`) }))}
        onChange={(next) => {
          setDoes(next === "high" ? "cover" : level === "high" ? "uncover" : next === "off" ? "sigh" : undefined);
          setSoundLevel(next);
          say();
        }}
      />
      <Capybara scene="ears" from={does} phase={level === "high" ? "covered" : undefined} seen={!does} label="" />
    </div>
  );
}
