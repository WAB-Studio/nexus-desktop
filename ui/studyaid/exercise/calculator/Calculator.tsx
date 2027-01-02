// The exercise's calculator, in its card: with the modules it was given, in the student's way of writing numbers. Wide
// and short: the calculation with its result as it is typed and the history under it, and the keys beside.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../../../common/Button";
import { TextField } from "../../../common/TextBox";
import { useMedia } from "../../../common/useMedia";
import { localize, type CalcError } from "../../lib/calculator";
import { exampleFor, fixFor, listSeparator, prettyExpression, roundResult, takesLists } from "../../lib/calculatorFormat";
import "./calculator.css";
import { History } from "./History";
import { Key, ModuleKeys, Pad } from "./Keys";
import { useCalculator, type CalculatorState } from "./useCalculator";

const FACES = { pad: "123", functions: "f(x)" } as const;

export default function Calculator() {
  const { t } = useTranslation("exercise");
  const calculator = useCalculator();
  const { decimal, modules, input, box, suggested } = calculator;
  const list = listSeparator(decimal);
  const [turn] = useState(() => Math.floor(Math.random() * 1000));
  const [face, setFace] = useState<keyof typeof FACES>("pad");
  const row = useRef<HTMLDivElement>(null);
  const wide = useFits(row);
  const touch = useMedia("(pointer: coarse)");
  useEffect(() => box.current!.focus(), [box]);

  return (
    <div ref={row} role="region" aria-label={t("calculator.title")} className="calc" data-calculator data-wide={wide || undefined}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          calculator.run();
        }}
      >
        <div className="calc-row">
          <TextField
            ref={box}
            className="calc-input"
            aria-label={t("calculator.input")}
            placeholder={t("calculator.placeholder", { example: prettyExpression(localize(calculator.inWords(exampleFor(modules, turn)), decimal)) })}
            autoComplete="off"
            // It has its own keys.
            inputMode={touch ? "none" : undefined}
            value={input}
            onChange={(event) => calculator.type(event.target)}
            onSelect={(event) => calculator.moved(event.currentTarget)}
            onKeyDown={(event) => {
              const step = ({ ArrowUp: 1, ArrowDown: -1 } as const)[event.key];
              if (step && !suggested.length) calculator.walk(step);
              else if (event.key === "Tab" && !event.shiftKey && suggested[0]) calculator.complete(named(suggested[0]));
              else return;
              event.preventDefault();
            }}
          />
          {modules.some(takesLists) && (
            <Key look="sign" aria-label={t("calculator.separator")} title={t("calculator.separator")} onClick={() => calculator.write(`${list} `)}>
              {list}
            </Key>
          )}
          {!wide &&
            (["pad", "functions"] as const).map((name) => (
              <Key key={name} aria-pressed={face === name} aria-label={`${FACES[name]} ${t(`calculator.${name}`)}`} title={t(`calculator.${name}`)} onClick={() => setFace(name)}>
                {FACES[name]}
              </Key>
            ))}
        </div>
        <Status calculator={calculator} />
        <History calculator={calculator} />
      </form>
      {(wide || face === "pad") && <Pad calculator={calculator} />}
      {(wide || face === "functions") && <ModuleKeys calculator={calculator} across={!wide} />}
    </div>
  );
}

const named = ({ name, call }: { name: string; call: boolean }) => (call ? `${name}(` : name);

/** Under the input: why it can't be calculated, the names it may be going for, or what it comes to so far. */
function Status({ calculator }: { calculator: CalculatorState }) {
  const { error, text, live, suggested, decimal } = calculator;
  const { t } = useTranslation("exercise");
  if (error) {
    const fix = fixFor(error, text);
    return (
      <p role="alert" className="calc-error">
        {whyNot(error)}
        {fix && (
          <Button className="button button-small" onClick={() => calculator.replace(fix.value)}>
            {t("calculator.fix", { value: fix.shown })}
          </Button>
        )}
      </p>
    );
  }
  if (suggested.length)
    return (
      <div role="group" aria-label={t("calculator.suggestions")} className="calc-suggested">
        {suggested.map((suggestion) => (
          <Key key={suggestion.name} onClick={() => calculator.complete(named(suggestion))}>
            {named(suggestion)}
          </Key>
        ))}
      </div>
    );
  const shown = live && roundResult(live.text, decimal);
  return (
    <output aria-label={t("calculator.result")} title={live?.text} className="calc-result">
      {shown && (
        <>
          <span className="calc-sign">{shown.rounded ? "≈" : "="}</span>
          {live.assigned && <span className="calc-name">{live.assigned}</span>}
          <span className="calc-value">{shown.text}</span>
        </>
      )}
    </output>
  );

  function whyNot(error: CalcError) {
    const { code } = error;
    switch (code) {
      case "separator":
        return t("calculator.errors.separator", { list: listSeparator(decimal), example: localize(calculator.inWords("mean(1, 2, 3)"), decimal) });
      case "decimalPoint":
        return t("calculator.errors.decimalPoint", { example: "0.7" });
      case "notDate":
        return t("calculator.errors.notDate", { value: error.value, example: "2026-11-18" });
      default:
        return t(`calculator.errors.${code}`, { ...error });
    }
  }
}

/** Whether everything in `row` fits side by side. Measured, since the labels change with the language and the modules;
 * what it needed the last time it didn't is remembered, and it is tried again once there is that much. */
function useFits(row: React.RefObject<HTMLDivElement | null>) {
  const [width, setWidth] = useState(0);
  const [needed, setNeeded] = useState(0);
  const fits = width >= needed;
  useLayoutEffect(() => {
    const element = row.current!;
    const observer = new ResizeObserver(() => setWidth(element.clientWidth));
    observer.observe(element);
    return () => observer.disconnect();
  }, [row]);
  useLayoutEffect(() => {
    const { scrollWidth, clientWidth } = row.current!;
    if (fits && clientWidth && scrollWidth > clientWidth + 1) setNeeded(scrollWidth);
  }, [row, fits, width]);
  return fits;
}
