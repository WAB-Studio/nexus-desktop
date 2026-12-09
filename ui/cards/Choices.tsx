import { useTranslation } from "react-i18next";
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
        {modules.map((module) => (
          <button key={module} type="button" className="choice" onClick={() => onPick(module)}>
            {t(`${module}.name`, { defaultValue: module })}
          </button>
        ))}
      </div>
    </section>
  );
}
