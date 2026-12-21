// studyAid speaks the student's language, not Nexus's: an i18next of its own for its view, given by an
// I18nextProvider. Never `.use(initReactI18next)` here: it would replace the one the rest of Nexus reads. Outside a
// component, import this one, never `i18next`.
import { createInstance } from "i18next";
import { useEffect } from "react";
import { CATALOGS } from "studyaid-client/catalogs";
import { CLIENT_NAMESPACES, isLocale, LOCALE_IDS, pickLocale, type Locale } from "studyaid-client/i18n";
import { en, es } from "../../i18n/texts";
import fr from "./fr.json";
import it from "./it.json";
import ru from "./ru.json";

/** Nexus's own texts, for its shared controls and the module's frame: French, Italian and Russian only have those. */
const nexus: Record<Locale, object> = { en, es, fr, it, ru };

// The last language seen, so the view does not open in another one until the server answers.
const KEY = "studyaid.language";
const remembered = localStorage.getItem(KEY);

const i18n = createInstance({
  resources: Object.fromEntries(LOCALE_IDS.map((lng) => [lng, { ...CATALOGS[lng], translation: nexus[lng] }])),
  lng: isLocale(remembered) ? remembered : pickLocale(navigator.language),
  fallbackLng: "en",
  ns: ["translation", ...CLIENT_NAMESPACES],
  defaultNS: "translation",
  initAsync: false,
  interpolation: { escapeValue: false },
});
void i18n.init();

/** Follows the student's setting; `null` until they choose: Windows' language. `undefined` while it is read. */
export function useLanguage(language: Locale | null | undefined) {
  useEffect(() => {
    if (language === undefined) return;
    if (language) localStorage.setItem(KEY, language);
    else localStorage.removeItem(KEY);
    void i18n.changeLanguage(language ?? pickLocale(navigator.language));
  }, [language]);
}

export default i18n;
