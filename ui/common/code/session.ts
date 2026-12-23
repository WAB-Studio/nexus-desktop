import type { CodeEditorProps, CodeFile } from "./CodeEditor";
import { Echo } from "./echo";
import { languageOf } from "./languageOf";
import "./languages";
import * as monaco from "./monaco";

type Position = monaco.IPosition | monaco.IRange;

interface Open {
  model: monaco.editor.ITextModel;
  echo: Echo;
  readOnly?: boolean;
  view?: monaco.editor.ICodeEditorViewState | null;
}

/** The live half of a `CodeEditor`: Monaco's editor and a model per file. */
export class Session {
  /** By number, the first part of its models' addresses. */
  private static readonly all = new Map<number, Session>();
  private static last = 0;

  private readonly id = ++Session.last;
  private readonly files = new Map<string, Open>();
  private readonly watched: ResizeObserver;
  private readonly marks: monaco.editor.IEditorDecorationsCollection;
  private shown: string | null = null;
  private pending: { path: string; at: Position } | null = null;
  private replacing = false;
  private leaving = false;
  readonly editor: monaco.editor.IStandaloneCodeEditor;

  constructor(
    host: HTMLElement,
    private readonly props: () => CodeEditorProps,
  ) {
    const box = host.appendChild(document.createElement("div"));
    box.className = "code-box";
    // As big as a letter and a line: it tells when the text size changes.
    const measure = host.appendChild(document.createElement("span"));
    measure.className = "code-measure";
    const { fontFamily, fontSize } = getComputedStyle(measure);
    this.editor = monaco.editor.create(box, {
      model: null,
      theme: "nexus",
      fontFamily,
      minimap: { enabled: false },
      scrollBeyondLastLine: false,
      // Enter is always a new line; Tab takes the suggestion.
      acceptSuggestionOnEnter: "off",
      // At its end, or with nothing to scroll, the wheel is the page's. Only taken as it is made.
      scrollbar: { alwaysConsumeMouseWheel: false },
      tabSize: 4,
      padding: { top: 12 },
      // A list of suggestions is not cut by a small editor's edge.
      fixedOverflowWidgets: true,
      // In a shadow DOM the menu gets none of the theme's colours.
      useShadowDOM: false,
    });
    // Monaco measures the letters as it starts, maybe before their font is there.
    void document.fonts.load(`${fontSize} ${fontFamily}`).then(() => monaco.editor.remeasureFonts());

    const fit = () => {
      // Hidden, it has no size: left as it was, the scroll stays.
      if (!box.clientWidth) return;
      this.editor.updateOptions({
        fontSize: parseFloat(getComputedStyle(measure).fontSize),
        lineHeight: measure.offsetHeight,
      });
      if (this.props().grow) box.style.height = `${this.editor.getContentHeight()}px`;
      this.editor.layout();
    };
    fit();
    this.watched = new ResizeObserver(fit);
    this.watched.observe(box);
    this.watched.observe(measure);
    this.editor.onDidContentSizeChange(({ contentHeightChanged }) => contentHeightChanged && this.props().grow && fit());

    // Tab writes. After Esc, when Monaco has nothing to close with it, Tab leaves instead, until another key or the
    // focus going away.
    const leave = (leaving: boolean) => {
      this.leaving = leaving;
      this.editor.updateOptions({ tabFocusMode: leaving || this.readOnly });
    };
    host.addEventListener("keydown", (event) => {
      if (event.key === "Tab" || event.key === "Shift" || !this.editor.hasTextFocus()) return;
      leave(event.key === "Escape" && !event.defaultPrevented);
    });
    this.editor.onDidBlurEditorText(() => leave(false));

    this.marks = this.editor.createDecorationsCollection();
    Session.all.set(this.id, this);
  }

  private get readOnly() {
    return !!this.files.get(this.shown ?? "")?.readOnly;
  }

  uri(path: string) {
    return monaco.Uri.from({ scheme: "file", path: `/${this.id}/${path}` });
  }

  /** Whose a model is, and which file. */
  static find(uri: monaco.Uri) {
    const [, id, ...path] = uri.path.split("/");
    const session = Session.all.get(Number(id));
    return session && { session, path: path.join("/") };
  }

  /** The files as they are now, then the one to show. */
  show(files: CodeFile[], path: string | null) {
    for (const file of files) this.give(file);
    const file = files.find((file) => file.path === path);
    if ((file?.path ?? null) !== this.shown) this.change(file?.path ?? null);
    const kept = new Set(files.map((file) => file.path));
    for (const [path, { model }] of this.files) {
      if (kept.has(path)) continue;
      model.dispose();
      this.files.delete(path);
    }
    this.editor.updateOptions({
      readOnly: this.readOnly,
      domReadOnly: this.readOnly,
      tabFocusMode: this.leaving || this.readOnly,
      wordWrap: this.editor.getModel()?.getLanguageId() === "markdown" ? "on" : "off",
      // Monaco's own least is 5.
      lineNumbersMinChars: Math.max(5, ...(file?.lines ?? []).map(({ number }) => number.length)),
      lineNumbers: file?.lines ? (line) => file.lines![line - 1]?.number ?? "" : "on",
    });
    this.marks.set(
      (file?.lines ?? []).flatMap(({ mark }, i) => {
        if (!mark) return [];
        const options = { isWholeLine: true, className: `code-${mark}`, linesDecorationsClassName: `code-sign-${mark}` };
        return [{ range: new monaco.Range(i + 1, 1, i + 1, 1), options }];
      }),
    );
  }

  private give({ path, text, version, language, readOnly }: CodeFile) {
    const open = this.files.get(path);
    if (!open) {
      const model = monaco.editor.createModel(text, language ?? languageOf(path), this.uri(path));
      // On Windows a text with no line end yet would get Windows' own.
      if (!text.includes("\r\n")) model.setEOL(monaco.editor.EndOfLineSequence.LF);
      const entry: Open = { model, echo: new Echo(text, version), readOnly };
      model.onDidChangeContent(() => {
        if (this.replacing || entry.readOnly) return;
        const text = model.getValue();
        entry.echo.tell(text);
        this.props().onChange?.(path, text);
      });
      this.files.set(path, entry);
      return;
    }
    open.readOnly = readOnly;
    if (!open.echo.isNews(text, open.model.getValue(), version)) return;
    this.replacing = true;
    open.model.pushStackElement();
    open.model.pushEditOperations([], [{ range: open.model.getFullModelRange(), text }], () => null);
    open.model.pushStackElement();
    this.replacing = false;
  }

  private change(path: string | null) {
    const before = this.files.get(this.shown ?? "");
    if (before) before.view = this.editor.saveViewState();
    this.shown = path;
    const now = this.files.get(path ?? "");
    this.editor.setModel(now?.model ?? null);
    if (now?.view) this.editor.restoreViewState(now.view);
    if (this.pending && this.pending.path === path) this.reveal(this.pending.at);
    this.pending = null;
  }

  private reveal(at: Position) {
    const range = monaco.Range.isIRange(at) ? at : monaco.Range.fromPositions(at);
    this.editor.setSelection(range);
    this.editor.revealRangeInCenter(range);
    this.editor.focus();
  }

  /** The files in a language, as they are now. */
  texts(language: string) {
    return [...this.files]
      .filter(([, { model }]) => model.getLanguageId() === language)
      .map(([path, { model }]) => ({ path, text: model.getValue() }));
  }

  /** Asks for another file; once it shows, the cursor goes to `at`. */
  open(path: string, at: Position | undefined) {
    if (at) this.pending = { path, at };
    this.props().onOpen?.(path);
  }

  dispose() {
    Session.all.delete(this.id);
    this.watched.disconnect();
    this.editor.dispose();
    for (const { model } of this.files.values()) model.dispose();
  }
}
