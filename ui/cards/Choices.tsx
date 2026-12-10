import { useTranslation } from "react-i18next";
import { logoFor } from "../window/icons";
import "./cards.css";

interface Props {
  modules: string[];
  onPick: (module: string) => void;
}

// RF-04: Claude wasn't sure which module; the user picks one.
export function Choices({ modules, onPick }: Props) {
  const { t } = useTranslation();
  return (
    <section className="card" aria-label={t("bar.choices")}>
      <h2 className="card-title">{t("bar.choices")}</h2>
      <div className="choices">
        {modules.map((module) => {
          const logo = logoFor(module);
          return (
            <button key={module} type="button" className="choice" onClick={() => onPick(module)}>
              {/* The app's logo, as in the sidebar; its name beside it names the button. */}
              {logo && <img className="choice-logo" src={logo} alt="" />}
              {t(`${module}.name`, { defaultValue: module })}
            </button>
          );
        })}
      </div>
    </section>
  );
}
