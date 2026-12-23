import { useId, useLayoutEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import * as monaco from "./monaco";

type Editor = monaco.editor.IStandaloneCodeEditor;

/** What shows under a line, over a gap of its height that Monaco leaves between the lines. */
export function Note({ editor, line, children }: { editor: Editor; line: number; children: ReactNode }) {
  const id = useId();
  const [box] = useState(() => {
    const element = document.createElement("div");
    element.className = "code-note";
    return element;
  });
  useLayoutEffect(() => {
    const widget = { getId: () => id, getDomNode: () => box, getPosition: () => null };
    const gap: monaco.editor.IViewZone = {
      afterLineNumber: line,
      heightInPx: 0,
      domNode: document.createElement("div"),
      onDomNodeTop: (top) => (box.style.top = `${top}px`),
    };
    let zone = "";
    editor.addOverlayWidget(widget);
    editor.changeViewZones((zones) => (zone = zones.addZone(gap)));
    const fit = () => {
      const { contentLeft, width, verticalScrollbarWidth } = editor.getLayoutInfo();
      box.style.left = `${contentLeft}px`;
      box.style.width = `${width - contentLeft - verticalScrollbarWidth}px`;
      if (!box.offsetHeight || box.offsetHeight === gap.heightInPx) return;
      gap.heightInPx = box.offsetHeight;
      editor.changeViewZones((zones) => zones.layoutZone(zone));
    };
    fit();
    // Made outside the page, the box of its form could not take the focus by itself.
    box.querySelector("textarea")?.focus({ preventScroll: true });
    const resized = new ResizeObserver(fit);
    resized.observe(box);
    const laidOut = editor.onDidLayoutChange(fit);
    // Over it the wheel would move nothing: it is beside Monaco's text, not in it.
    const scroll = (event: WheelEvent) => {
      const before = editor.getScrollTop();
      editor.setScrollTop(before + event.deltaY);
      if (editor.getScrollTop() !== before) event.preventDefault();
    };
    box.addEventListener("wheel", scroll, { passive: false });
    return () => {
      // A form that goes with the focus in it leaves it on the code it was about.
      if (box.contains(document.activeElement)) editor.focus();
      box.removeEventListener("wheel", scroll);
      laidOut.dispose();
      resized.disconnect();
      editor.removeOverlayWidget(widget);
      editor.changeViewZones((zones) => zones.removeZone(zone));
    };
  }, [editor, line, box, id]);
  return createPortal(children, box);
}

/** The gutter's «+», on the line under the pointer. */
export function followPointer(editor: Editor, can: (line: number) => boolean, add: (line: number) => void) {
  const { GUTTER_GLYPH_MARGIN, GUTTER_LINE_NUMBERS } = monaco.editor.MouseTargetType;
  const plus = editor.createDecorationsCollection();
  editor.updateOptions({ glyphMargin: true });
  const listening = [
    editor.onMouseMove(({ target }) => {
      const line = target.position?.lineNumber;
      const options = { glyphMarginClassName: "code-add" };
      plus.set(line && can(line) ? [{ range: new monaco.Range(line, 1, line, 1), options }] : []);
    }),
    editor.onMouseLeave(() => plus.clear()),
    editor.onMouseDown(({ target }) => {
      const line = target.position?.lineNumber;
      if (line && can(line) && [GUTTER_GLYPH_MARGIN, GUTTER_LINE_NUMBERS].includes(target.type)) add(line);
    }),
  ];
  return () => {
    listening.forEach((listener) => listener.dispose());
    plus.clear();
    editor.updateOptions({ glyphMargin: false });
  };
}
