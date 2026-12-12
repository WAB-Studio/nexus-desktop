// RF-67: a click's name in the journey, never the text on screen, which can be a meeting's title, an amount or a
// person. It is the control's `data-action` (the shared controls in `ui/common` set one) and its role, plus the i18n
// key of its label when the label is one of the app's own texts; anything else is named by its class or position.
import { en, es } from "../i18n/texts";

// The controls a click names. A `data-action` on one, or on the shared control around it (a picker, a disclosure),
// names its kind.
const CONTROLS = [
  "button",
  "a[href]",
  "summary",
  "select",
  "input[type=checkbox]",
  "input[type=radio]",
  "input[type=submit]",
  "input[type=button]",
  ...["button", "link", "menuitem", "menuitemradio", "menuitemcheckbox", "switch", "tab", "option", "radio"]
    .concat(["checkbox", "treeitem"])
    .map((role) => `[role=${role}]`),
].join(",");

let texts: Map<string, string> | undefined;

/** Every text of the app, in both languages, to its key. */
function index() {
  const keys = new Map<string, string>();
  const walk = (node: object, path: string) => {
    for (const [name, value] of Object.entries(node)) {
      const key = path ? `${path}.${name}` : name;
      if (typeof value === "string") {
        if (!keys.has(value)) keys.set(value, key);
      } else if (value && typeof value === "object") walk(value, key);
    }
  };
  walk(en, "");
  walk(es, "");
  return keys;
}

const keyOf = (text: string | null | undefined) => {
  const trimmed = text?.trim();
  if (!trimmed) return undefined;
  texts ??= index();
  return texts.get(trimmed);
};

function role(control: Element) {
  const tag = control.tagName.toLowerCase();
  return (
    control.getAttribute("role") ??
    ({ a: "link", summary: "disclosure", select: "select" } as Record<string, string>)[tag] ??
    (tag === "input" ? (control as HTMLInputElement).type : tag)
  );
}

function label(control: Element) {
  const labelledBy = control
    .getAttribute("aria-labelledby")
    ?.split(" ")
    .map((id) => document.getElementById(id)?.textContent)
    .join(" ");
  const key = [control.getAttribute("aria-label"), labelledBy, control.getAttribute("title"), control.textContent]
    .map(keyOf)
    .find(Boolean);
  if (key) return key;
  // A list's row (a meeting, an account) by its place: its text is the person's.
  if (["option", "menuitem", "treeitem", "tab"].includes(role(control)) && control.parentElement)
    return `#${[...control.parentElement.children].indexOf(control) + 1}`;
  const name = control.classList[0];
  return name ? `.${name}` : "";
}

/** What a switch or a checkbox turns to: in the capture phase a native input has already flipped, a button not yet. */
function turnsTo(control: Element) {
  if (control instanceof HTMLInputElement && control.type === "checkbox") return control.checked ? "→ on" : "→ off";
  const checked = control.getAttribute("aria-checked");
  if (checked === null || control instanceof HTMLInputElement) return "";
  return checked === "true" ? "→ off" : "→ on";
}

/** The clicked control's name, or `null` when the click was on no control. */
export function actionName(target: EventTarget | null): string | null {
  if (!(target instanceof Element)) return null;
  const control = target.closest(CONTROLS);
  if (!control) return null;
  const action = control.closest("[data-action]")?.getAttribute("data-action");
  const kind = role(control);
  return [action, action === kind ? "" : kind, label(control), turnsTo(control)].filter(Boolean).join(" ");
}
