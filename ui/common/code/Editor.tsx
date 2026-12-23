import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { CodeEditorProps } from "./CodeEditor";
import "./code.css";
import "./goToDefinition";
import { useLasting } from "./lasting";
import * as monaco from "./monaco";
import { followPointer, Note } from "./Notes";
import { Session } from "./session";
import { followTheme } from "./theme";

const { CtrlCmd, Shift } = monaco.KeyMod;
const { Enter, KeyA } = monaco.KeyCode;

export default function Editor(props: CodeEditorProps) {
  const { label, hint, files, path, notes, onSelection, grow } = props;
  const latest = useRef(props);
  useLayoutEffect(() => {
    latest.current = props;
  });
  const [host, session] = useLasting((element) => new Session(element, () => latest.current));
  const editor = session?.editor;
  // The notes wait until Monaco shows their file.
  const [shown, setShown] = useState<string | null>(null);

  useLayoutEffect(() => followTheme(host.current!), [host]);
  useLayoutEffect(() => {
    if (!session) return;
    session.show(files, path);
    setShown(path);
  }, [session, files, path]);
  useLayoutEffect(() => {
    editor?.updateOptions({
      ariaLabel: `${label}. ${hint}`,
      // As tall as its code there is nothing to scroll in it: the wheel is the page's.
      scrollbar: { handleMouseWheel: !grow, vertical: grow ? "hidden" : "auto" },
      overviewRulerLanes: grow ? 0 : 3,
      hideCursorInOverviewRuler: grow,
      overviewRulerBorder: false,
    });
  }, [editor, label, hint, grow]);

  const ask = onSelection?.label;
  useEffect(() => {
    if (!editor || !ask) return;
    const action = editor.addAction({
      id: "nexus.selection",
      label: ask,
      keybindings: [CtrlCmd | Shift | KeyA],
      keybindingContext: "editorTextFocus",
      precondition: "editorHasSelection",
      contextMenuGroupId: "navigation",
      contextMenuOrder: 0,
      run() {
        const model = editor.getModel();
        const range = editor.getSelection();
        const { path, onSelection } = latest.current;
        if (!model || !range || !path) return;
        const { startLineNumber: from, endLineNumber, endColumn } = range;
        // One that ends before a line's first letter doesn't have that line.
        const to = endColumn === 1 && endLineNumber > from ? endLineNumber - 1 : endLineNumber;
        onSelection?.run({ path, language: model.getLanguageId(), text: model.getValueInRange(range), from, to });
      },
    });
    return () => action.dispose();
  }, [editor, ask]);

  const add = notes?.add?.label;
  useEffect(() => {
    if (!editor || !add) return;
    const can = (line: number) => latest.current.notes?.add?.can?.(line) ?? true;
    const run = (line: number) => latest.current.notes?.add?.run(line);
    const unfollow = followPointer(editor, can, run);
    const action = editor.addAction({
      id: "nexus.note",
      label: add,
      keybindings: [Enter],
      keybindingContext: "editorTextFocus && editorReadonly",
      contextMenuGroupId: "navigation",
      contextMenuOrder: 0,
      run() {
        const line = editor.getPosition()?.lineNumber;
        if (line && can(line)) run(line);
      },
    });
    return () => {
      unfollow();
      action.dispose();
    };
  }, [editor, add]);

  return (
    <>
      <nexus-lasting ref={host} className={grow ? "code code-grow" : "code"} />
      {editor &&
        shown === path &&
        notes?.under.map(({ key, line, content }) => (
          <Note key={`${path} ${key}`} editor={editor} line={line}>
            {content}
          </Note>
        ))}
    </>
  );
}
