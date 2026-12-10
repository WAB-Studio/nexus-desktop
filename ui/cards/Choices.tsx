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
        {modules.map((module, index) => {
          const logo = logoFor(module);
          return (
            <button key={module} type="button" className="choice" onClick={() => onPick(module)}>
              {/* Its key: the bar picks it with this number (RF-04). */}
              {index < 9 && (
                <span className="choice-key mono" aria-hidden>
                  {index + 1}
                </span>
              )}
              {/* The app's logo, as in the sidebar; its name beside it names the button. */}
              {logo && <img className="card-logo" src={logo} alt="" />}
              {t(`${module}.name`, { defaultValue: module })}
            </button>
          );
        })}
      </div>
      <p className="choices-hint">{t("bar.choicesHint")}</p>
    </section>
  );
}
