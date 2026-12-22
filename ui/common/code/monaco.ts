// Monaco with only what the app uses: its editor, ten grammars, and the services of TypeScript and JSON. Its workers
// are files of the app: without `getWorker` it would start them from a blob, which the CSP refuses.
import "monaco-editor/features/register.all";
import "monaco-editor/languages/features/json/register";
import EditorWorker from "monaco-editor/editor/editor.worker?worker";
import JsonWorker from "monaco-editor/language/json/json.worker?worker";
import TsWorker from "monaco-editor/language/typescript/ts.worker?worker";
import { editor } from "monaco-editor/editor/editor.api";
import { javascriptDefaults, typescriptDefaults } from "monaco-editor/languages/features/typescript/register";
import { openLink } from "../../api/links";

self.MonacoEnvironment = {
  getWorker(_id, label) {
    if (label === "json") return new JsonWorker();
    if (label === "typescript" || label === "javascript") return new TsWorker();
    return new EditorWorker();
  },
};

// The libraries the files import are not here: every type error would be noise.
for (const defaults of [typescriptDefaults, javascriptDefaults]) {
  defaults.setDiagnosticsOptions({ noSemanticValidation: true });
}

// Ctrl+click on an address in the code.
editor.registerLinkOpener({
  open(uri) {
    openLink(uri.toString(true)).catch(() => {});
    return true;
  },
});

export * from "monaco-editor/editor/editor.api";
