// The languages the editor colours. Monaco loads a grammar at its first use, showing plain text meanwhile; these are
// there from the start. JSON's comes with its own service.
import * as monaco from "monaco-editor/editor/editor.api";
import * as cpp from "monaco-editor/languages/definitions/cpp/cpp";
import * as java from "monaco-editor/languages/definitions/java/java";
import * as javascript from "monaco-editor/languages/definitions/javascript/javascript";
import * as markdown from "monaco-editor/languages/definitions/markdown/markdown";
import * as python from "monaco-editor/languages/definitions/python/python";
import * as ruby from "monaco-editor/languages/definitions/ruby/ruby";
import * as shell from "monaco-editor/languages/definitions/shell/shell";
import * as typescript from "monaco-editor/languages/definitions/typescript/typescript";
import * as xml from "monaco-editor/languages/definitions/xml/xml";
import * as yaml from "monaco-editor/languages/definitions/yaml/yaml";

const GRAMMARS = { cpp, java, javascript, markdown, python, ruby, shell, typescript, xml, yaml };

for (const [id, { conf, language }] of Object.entries(GRAMMARS)) {
  monaco.languages.register({ id });
  monaco.languages.setMonarchTokensProvider(id, language);
  monaco.languages.setLanguageConfiguration(id, conf);
}
