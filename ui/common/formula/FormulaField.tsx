import { lazy, Suspense, useState } from "react";
import { Skeleton } from "../Skeleton";
import { TextBox } from "../TextBox";
import "./formula.css";

export interface FormulaFieldProps {
  id?: string;
  /** LaTeX. Another one given later replaces what is in the field. */
  value: string;
  onChange: (latex: string) => void;
  readOnly?: boolean;
  /** Its accessible name. */
  label: string;
  placeholder?: string;
  /** The person's: what their comma key writes in a number, and what a copied formula has. */
  decimal: "." | ",";
  /** Of the field's own menu and keyboard: `es`. */
  language: string;
  /** The buttons that change between the formula and its LaTeX, and the name of how the LaTeX looks. */
  texts: { latex: string; formula: string; preview: string };
}

const MathField = lazy(() => import("./MathField"));
const MathPreview = lazy(() => import("./MathPreview"));

/** A formula written as it looks: `/` makes a fraction, `^` an exponent, `sqrt` a root, or with its keyboard. As LaTeX
 * too, for a long one or to paste it. MathLive loads when the first one shows. */
export function FormulaField({ texts, ...field }: FormulaFieldProps) {
  const [raw, setRaw] = useState(false);
  const { id, value, readOnly, label, placeholder } = field;
  return (
    <div className="formula">
      {raw ? (
        <>
          <TextBox
            id={id}
            grow
            rows={1}
            className="mono"
            value={value}
            readOnly={readOnly}
            aria-label={label}
            placeholder={placeholder}
            onChange={(event) => field.onChange(event.target.value)}
          />
          <Suspense>
            <MathPreview latex={value} label={texts.preview} />
          </Suspense>
        </>
      ) : (
        <Suspense fallback={<Skeleton shape="lines" count={1} />}>
          <MathField {...field} />
        </Suspense>
      )}
      {!readOnly && (
        <button type="button" className="link formula-switch" onClick={() => setRaw(!raw)}>
          {raw ? texts.formula : texts.latex}
        </button>
      )}
    </div>
  );
}
