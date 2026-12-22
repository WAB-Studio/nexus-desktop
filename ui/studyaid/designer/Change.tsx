import { useTranslation } from "react-i18next";
import type { CurriculumChange, FieldChange } from "studyaid-client/api";
import { ValueDiff } from "../common/Diff";
import { dataUri } from "../curriculum/CourseLogo";
import { showValue } from "../lib/proposal";
import "./designer.css";

export type Mark = Extract<CurriculumChange, { kind: "track" }>["change"];

const CHIPS: Record<Mark, string> = { added: "chip-ok", removed: "chip-fail", changed: "chip-neutral" };

/** Whether something comes, goes or changes. */
export function Change({ change }: { change: Mark }) {
  const { t } = useTranslation("settings");
  return <span className={`chip ${CHIPS[change]}`}>{t(`proposal.mark.${change}`)}</span>;
}

/** What changes in one thing, field by field. */
export function Fields({ fields }: { fields: FieldChange[] }) {
  if (fields.length === 0) return null;
  return (
    <ul className="proposal-fields">
      {fields.map((field) => (
        <li key={field.field}>
          <code>{field.field}</code> <Value change={field} />
        </li>
      ))}
    </ul>
  );
}

/** A logo as its picture, each on the background it is for; anything else as text. */
function Value({ change: { field, before, after } }: { change: FieldChange }) {
  if (field !== "logo" && field !== "logoDark") return <ValueDiff before={showValue(before)} after={showValue(after)} />;
  const logo = (svg: unknown) =>
    typeof svg === "string" ? <img className="proposal-logo" data-dark={field === "logoDark" || undefined} src={dataUri(svg)} alt="" /> : "—";
  return (
    <>
      {logo(before)} → {logo(after)}
    </>
  );
}
