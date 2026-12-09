import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import { en, es } from "./texts";

// System language (WebView2 inherits it from Windows); anything but Spanish is English.
i18n.use(initReactI18next).init({
  resources: { es: { translation: es }, en: { translation: en } },
  lng: navigator.language.split("-")[0],
  supportedLngs: ["es", "en"],
  fallbackLng: "en",
  interpolation: { escapeValue: false },
});

export default i18n;
