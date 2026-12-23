// F12 and Ctrl+click across an editor's files. TypeScript and JavaScript have Monaco's own service; the rest, the line
// search of definitions.ts.
import { DEFINITION_LANGUAGES, findDefinitions } from "./definitions";
import * as monaco from "./monaco";
import { Session } from "./session";

for (const language of DEFINITION_LANGUAGES) {
  monaco.languages.registerDefinitionProvider(language, {
    provideDefinition(model, position) {
      const word = model.getWordAtPosition(position)?.word;
      const here = Session.find(model.uri);
      if (!word || !here) return [];
      return findDefinitions(here.session.texts(language), word, language, here.path).map(({ path, line, column }) => ({
        uri: here.session.uri(path),
        range: new monaco.Range(line, column, line, column + word.length),
      }));
    },
  });
}

monaco.editor.registerEditorOpener({
  openCodeEditor(source, uri, at) {
    const target = Session.find(uri);
    // In the file on screen Monaco goes there itself, if nobody else takes it.
    if (!target || source.getModel()?.uri.toString() === uri.toString()) return false;
    target.session.open(target.path, at);
    return true;
  },
});
