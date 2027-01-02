import { useTranslation } from "react-i18next";
import { QWEN_VOICES } from "studyaid-client/qwen-voices";
import { VOICES } from "studyaid-client/voices";
import { Credits, type Credited } from "./Credits";

/** Whom studyAid's sounds are owed to, as their licences ask (RF-35): what a person said, apart from what a voice made from
 * theirs says, which they never did. */
export default function VoiceCredits() {
  const { t, i18n } = useTranslation();
  const languages = new Intl.DisplayNames([i18n.language], { type: "language", languageDisplay: "standard" });
  const byName = (a: Credited, b: Credited) => a.name.localeCompare(b.name, i18n.language);
  const qwen = Object.values(QWEN_VOICES);
  /** Each source once, however many of `voices` come from it. */
  const sources = (voices: typeof qwen) => [...new Map(voices.flatMap(({ credits }) => credits).map((one) => [one.url, one])).values()];
  const ofPeople = qwen.filter(({ invented }) => !invented);
  const real = [...new Set(ofPeople.map(({ language }) => language))].map((tag) => ({
    name: languages.of(tag)!,
    credits: sources(ofPeople.filter(({ language }) => language === tag)),
  }));
  const piper = Object.values(VOICES).map(({ name, credits }) => {
    // `en_US-joe-medium`.
    const [language, called] = name.split("-");
    return { name: `${languages.of(language.replace("_", "-"))} · ${called}`, credits };
  });
  return (
    <>
      <h3 className="credits-title">{t("settings.voicesOf.recorded")}</h3>
      <p className="settings-hint">{t("settings.recordings", { from: "Lingua Libre, audio-cmn, Tatoeba" })}</p>
      <h3 className="credits-title">{t("settings.voicesOf.generated")}</h3>
      <p className="settings-hint">{t("settings.voicesOf.notSaid")}</p>
      <Credits
        of={[
          ...real.toSorted(byName),
          { name: t("settings.voicesOf.invented"), credits: sources(qwen.filter(({ invented }) => invented)) },
        ]}
      />
      <h3 className="credits-title">{t("settings.voicesOf.piper")}</h3>
      <Credits of={piper.toSorted(byName)} />
    </>
  );
}
