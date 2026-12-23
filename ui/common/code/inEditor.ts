/** Whether something is a code editor's own, not a box in a note under one of its lines. */
export const inEditor = (element: Element) => element.closest(".monaco-editor, .code-note")?.matches(".monaco-editor") ?? false;
