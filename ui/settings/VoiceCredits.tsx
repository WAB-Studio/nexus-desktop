import { useTranslation } from "react-i18next";
import { VOICES } from "studyaid-client/voices";
import { Credits } from "./Credits";

/** Of each voice studyAid may speak with, as their licences ask (RF-35). */
export default function VoiceCredits() {
  const { i18n } = useTranslation();
  const languages = new Intl.DisplayNames([i18n.language], { type: "language", languageDisplay: "standard" });
  const voices = Object.values(VOICES).map(({ name, credits }) => {
    // `en_US-joe-medium`.
    const [language, called] = name.split("-");
    return { name: `${languages.of(language.replace("_", "-"))} · ${called}`, credits };
  });
  return <Credits of={voices.toSorted((a, b) => a.name.localeCompare(b.name, i18n.language))} />;
}
