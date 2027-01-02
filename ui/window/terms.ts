// RF-64: the values the Terms fill in, in one place: the provider, its contact for data requests and notices, and
// the governing law and courts.
export const TERMS_VALUES = {
  provider: "WAB Studio",
  contact: "nietoc0595@gmail.com",
  law: { en: "the Republic of Colombia", es: "la República de Colombia" },
  courts: { en: "the Republic of Colombia", es: "la República de Colombia" },
};

/** The interpolation values for the Terms in `language`. */
export const termsValues = (language: string) => {
  const lang = language === "es" ? "es" : "en";
  return { ...TERMS_VALUES, law: TERMS_VALUES.law[lang], courts: TERMS_VALUES.courts[lang] };
};

/** The version of the Terms in this build, for a client without the core, which has it in Nexus (`core/consent.rs`). */
export const POLICY_VERSION = 9;
