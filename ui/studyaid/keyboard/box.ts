import { inEditor } from "../../common/code/inEditor";

export type Box = HTMLTextAreaElement | HTMLInputElement;

const TYPED = ["text", "search"];

/** A text box of studyAid the keys may write in: never one of the rest of Nexus, the code editor's, a number's or the
 * keyboard's own. */
export function asBox(target: EventTarget | null): Box | null {
  const text = target instanceof HTMLTextAreaElement || (target instanceof HTMLInputElement && TYPED.includes(target.type));
  if (!text || !target.closest(".study") || inEditor(target) || target.closest("[data-keyboard], [role=spinbutton]")) return null;
  return isOpen(target) ? target : null;
}

export const isOpen = (box: Box) => box.isConnected && !box.readOnly && !box.disabled;

/** Writes over the box's selection as typing does, so undo takes it back. `stay`: the focus stays where it is, and undo
 * is lost. */
export function writeInto(box: Box, text: string, stay = false) {
  if (!stay) {
    box.focus();
    if (document.execCommand("insertText", false, text)) return;
  }
  const start = box.selectionStart ?? box.value.length;
  box.setRangeText(text, start, box.selectionEnd ?? start, "end");
  box.dispatchEvent(new Event("input", { bubbles: true }));
}
