import { useTranslation } from "react-i18next";
import { VOICES } from "studyaid-client/voices";
import { openLink } from "../api/links";

/** Who made each voice studyAid may speak with, under which licence and where it is, as their licences ask (RF-35). */
export default function VoiceCredits() {
  const { i18n } = useTranslation();
  const languages = new Intl.DisplayNames([i18n.language], { type: "language", languageDisplay: "standard" });
  const voices = Object.values(VOICES).map(({ name, credits }) => {
    // `en_US-joe-medium`.
    const [language, called] = name.split("-");
    return { name: `${languages.of(language.replace("_", "-"))} · ${called}`, credits };
  });
  return (
    <dl className="voice-credits">
      {voices
        .toSorted((a, b) => a.name.localeCompare(b.name, i18n.language))
        .map(({ name, credits }) => (
          <div key={name}>
            <dt>{name}</dt>
            {credits.map(({ author, licence, url }) => (
              <dd key={url}>
                {author} · {licence}
                <br />
                <a
                  href={url}
                  onClick={(event) => {
                    event.preventDefault();
                    openLink(url).catch(() => {});
                  }}
                >
                  {url}
                </a>
              </dd>
            ))}
          </div>
        ))}
    </dl>
  );
}
