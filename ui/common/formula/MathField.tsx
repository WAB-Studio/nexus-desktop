// KaTeX's sheet declares the faces MathLive draws with.
import "katex/dist/katex.min.css";
import { MathfieldElement, type VirtualKeyboardLayout } from "mathlive";
import { createElement, useEffect, useLayoutEffect, useRef } from "react";
import { Echo } from "../code/echo";
import { usePhone } from "../usePhone";
import type { FormulaFieldProps } from "./FormulaField";

MathfieldElement.fontsDirectory = null;
MathfieldElement.soundsDirectory = null;

/** MathLive's numbers, in as many columns as fit a phone. */
const PHONE: VirtualKeyboardLayout = {
  label: "123",
  layers: [
    {
      id: "formula-phone",
      rows: [
        [{ latex: "x", variants: ["y", "z", "t", "u", "v", "a", "b", "c"] }, "n", "[7]", "[8]", "[9]", "[/]", { label: "[backspace]", width: 1 }],
        ["[(]", "[)]", "[4]", "[5]", "[6]", "[*]", "#@^{#?}"],
        ["e", "\\pi", "[1]", "[2]", "[3]", "[-]", "\\sqrt{#0}"],
        ["[left]", "[right]", "[0]", "[.]", "[=]", "[+]", { label: "[action]", width: 1 }],
      ],
    },
  ],
};

export default function MathField(props: Omit<FormulaFieldProps, "texts">) {
  const { id, value, readOnly, label, placeholder, decimal, language } = props;
  const field = useRef<MathfieldElement>(null);
  const latest = useRef(props);
  useLayoutEffect(() => {
    latest.current = props;
  });

  // Empty until the first value reaches it.
  const echo = useRef(new Echo(""));

  // Both are every field's.
  useLayoutEffect(() => {
    MathfieldElement.decimalSeparator = decimal;
    MathfieldElement.locale = language;
  }, [decimal, language]);

  const phone = usePhone();
  useEffect(() => {
    window.mathVirtualKeyboard.layouts = phone ? [PHONE, "symbols", "alphabetic", "greek"] : "default";
  }, [phone]);

  useLayoutEffect(() => {
    const element = field.current!;
    if (echo.current.isNews(value, element.getValue("latex-unstyled"))) element.setValue(value, { silenceNotifications: true });
  }, [value]);

  useEffect(() => {
    const element = field.current!;
    element.readOnly = !!readOnly;
    element.smartFence = true;
    element.mathVirtualKeyboardPolicy = "auto";
    const input = () => {
      const latex = element.getValue("latex-unstyled");
      echo.current.tell(latex);
      latest.current.onChange(latex);
    };
    // What is pasted elsewhere, as anyone writes it (its ÷ is `-:`); the LaTeX goes beside it, for another formula.
    element.onExport = (_field, _latex, range) => element.getValue(range, "ascii-math").replace(/\s*-:\s*/g, " / ");
    // Esc starts a command by its name, where Tab only takes what is suggested: without a suggestion it ends it, so the
    // next one leaves.
    const tab = (event: KeyboardEvent) => {
      if (event.key !== "Tab" || element.mode !== "latex") return;
      event.preventDefault();
      event.stopPropagation();
      element.executeCommand(["complete", "accept-suggestion"]);
      if (element.mode === "latex") element.executeCommand(["complete", "accept-all"]);
    };
    // Its keyboard shortens the page: the field may be under it.
    const uncover = () => document.activeElement === element && element.scrollIntoView({ block: "nearest" });
    element.addEventListener("input", input);
    element.addEventListener("keydown", tab, { capture: true });
    window.mathVirtualKeyboard.addEventListener("geometrychange", uncover);
    return () => {
      element.removeEventListener("input", input);
      element.removeEventListener("keydown", tab, { capture: true });
      window.mathVirtualKeyboard.removeEventListener("geometrychange", uncover);
      // Its keyboard is over the whole window: with the screen hidden it would stay.
      if (document.activeElement === element) window.mathVirtualKeyboard.hide();
    };
  }, [readOnly]);

  return createElement("math-field", {
    ref: field,
    id,
    className: "formula-field",
    "aria-label": label,
    placeholder: placeholder && `\\text{${placeholder}}`,
  });
}
