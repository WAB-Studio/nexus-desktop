import { useTranslation } from "react-i18next";
import { QWEN_VOICES } from "studyaid-client/qwen-voices";
import { VOICES } from "studyaid-client/voices";
import { Credits } from "./Credits";

/** Of each voice studyAid may speak with, as their licences ask (RF-35). */
export default function VoiceCredits() {
  const { t, i18n } = useTranslation();
  const languages = new Intl.DisplayNames([i18n.language], { type: "language", languageDisplay: "standard" });
  const voices = Object.values(VOICES).map(({ name, credits }) => {
    // `en_US-joe-medium`.
    const [language, called] = name.split("-");
    return { name: `${languages.of(language.replace("_", "-"))} · ${called}`, credits };
  });
  // Nobody else's: a clip of ours each, by region and all under the same terms.
  const regions = [...new Set(Object.values(QWEN_VOICES).map(({ language }) => language))].map((tag) => languages.of(tag));
  const licences = [...new Set(Object.values(QWEN_VOICES).map(({ licence }) => licence))];
  return (
    <>
      <p className="settings-hint">
        Qwen · {regions.join(", ")} · {licences.join(" · ")}
      </p>
      <p className="settings-hint">{t("settings.recordings", { from: "Lingua Libre, audio-cmn, Tatoeba" })}</p>
      <Credits of={voices.toSorted((a, b) => a.name.localeCompare(b.name, i18n.language))} />
    </>
  );
}
