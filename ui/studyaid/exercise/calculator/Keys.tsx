import backIcon from "@fluentui/svg-icons/icons/backspace_20_regular.svg?raw";
import type { ComponentProps, CSSProperties } from "react";
import { useTranslation } from "react-i18next";
import type { CalculatorKey } from "studyaid-client/calculator";
import { Button } from "../../../common/Button";
import { Icon } from "../../../common/Icon";
import { keySpan, keysOf, padKeyAllowed } from "../../lib/calculatorFormat";
import type { CalculatorState } from "./useCalculator";

const PAD = ["(", ")", "%", "back", "7", "8", "9", "÷", "4", "5", "6", "×", "1", "2", "3", "−", "0", "decimal", "equals", "+"] as const;

/** Pressed with the mouse, the input keeps the focus, and with it the cursor where the key writes. */
export const Key = ({ look, className = "", ...rest }: ComponentProps<typeof Button> & { look?: "digit" | "sign" | "equals" }) => (
  <Button {...rest} className={`calc-key ${className}`} data-look={look} onMouseDown={(event) => event.preventDefault()} />
);

export function Pad({ calculator }: { calculator: CalculatorState }) {
  const { decimal, modules, write, back, run } = calculator;
  const { t } = useTranslation("exercise");
  return (
    <div role="group" aria-label={t("calculator.pad")} className="calc-pad">
      {PAD.map((key) => {
        if (key === "back")
          return (
            <Key key={key} look="sign" aria-label={t("calculator.delete")} title={t("calculator.delete")} onClick={back}>
              <Icon svg={backIcon} />
            </Key>
          );
        if (key === "equals")
          return (
            <Key key={key} look="equals" aria-label={t("calculator.equals")} title={t("calculator.equals")} onClick={run}>
              =
            </Key>
          );
        const sign = key === "decimal" ? decimal : key;
        // One the modules don't read stays in its place, off: the pad is the same in every exercise.
        const off = key !== "decimal" && !padKeyAllowed(key, modules);
        return (
          <Key
            key={key}
            look={/[\d.,]/.test(sign) ? "digit" : "sign"}
            // Its title still says why.
            aria-disabled={off || undefined}
            title={off ? t("calculator.errors.notAllowed", { name: key }) : undefined}
            onClick={off ? undefined : () => write(sign)}
          >
            {sign}
          </Key>
        );
      })}
    </div>
  );
}

/** What the exercise's modules add, each module's keys together: beside the pad down its rows, or alone across. */
export function ModuleKeys({ calculator, across }: { calculator: CalculatorState; across?: boolean }) {
  const { t } = useTranslation(["exercise", "catalog"]);
  const labelOf = (key: CalculatorKey) => ("symbol" in key ? key.symbol : t(`calculatorKeys.${key.word}`, { ns: "catalog" }));
  return (
    <div role="group" aria-label={t("calculator.functions")} className="calc-functions" data-across={across || undefined}>
      {keysOf(calculator.modules).map(({ module, keys }) => (
        <div key={module} className="calc-module">
          {keys.map((key) => {
            const label = labelOf(key);
            const written = calculator.inWords(key.insert);
            return (
              <Key
                key={key.insert}
                title={`${t(`calculatorModules.${module}`, { ns: "catalog" })} · ${written.trim()}`}
                style={{ "--span": keySpan(label) } as CSSProperties}
                onClick={() => calculator.write(written)}
              >
                {label}
              </Key>
            );
          })}
        </div>
      ))}
    </div>
  );
}
