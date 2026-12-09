import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import { en, es } from "./texts";

// Idioma del sistema (WebView2 lo hereda de Windows); lo que no sea español va en inglés.
i18n.use(initReactI18next).init({
  resources: { es: { translation: es }, en: { translation: en } },
  lng: navigator.language.split("-")[0],
  supportedLngs: ["es", "en"],
  fallbackLng: "en",
  interpolation: { escapeValue: false },
});

export default i18n;
