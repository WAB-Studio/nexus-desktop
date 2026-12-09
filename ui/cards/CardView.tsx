import { useTranslation } from "react-i18next";
import type { Card } from "../api/interpret";
import { Field, type Edit } from "./Field";
import "./cards.css";

interface Props {
  card: Card;
  onEdit: Edit;
  onSave: () => void;
}

// Each module names its texts in `<module>.json`: `name`, `actions.<action>`, `fields.<field>`.
export function CardView({ card, onEdit, onSave }: Props) {
  const { t } = useTranslation();
  const { module, action } = card.command;
  return (
    <section className="card" aria-label={t(`${module}.name`, { defaultValue: module })}>
      <h2 className="card-title">
        {t(`${module}.name`, { defaultValue: module })} ·{" "}
        {t(`${module}.actions.${action}`, { defaultValue: action })}
      </h2>
      <div className="card-fields">
        {card.fields.map(({ name, value }) => (
          <Field key={name} card={card} path={`/${name}`} name={name} value={value} onEdit={onEdit} onSave={onSave} />
        ))}
      </div>
      <p className="card-hint">{t("bar.hint")}</p>
    </section>
  );
}
