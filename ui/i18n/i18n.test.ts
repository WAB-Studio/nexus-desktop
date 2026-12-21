import { expect, test } from "vitest";
import fr from "../studyaid/i18n/fr.json";
import it from "../studyaid/i18n/it.json";
import ru from "../studyaid/i18n/ru.json";
import { en, es } from "./texts";

const keys = (tree: object, prefix = ""): string[] =>
  Object.entries(tree).flatMap(([key, value]) =>
    typeof value === "object" ? keys(value, `${prefix}${key}.`) : [`${prefix}${key}`],
  );

test("Spanish and English have the same keys", () => {
  expect(keys(es)).toContain("app.name");
  expect(keys(en).sort()).toEqual(keys(es).sort());
});

test("studyAid's view has the shared controls' texts and its own in French, Italian and Russian", () => {
  // A language has the plural forms it needs.
  const texts = (tree: object) => [...new Set(keys(tree).map((key) => key.replace(/_(one|few|many|other)$/, "")))].sort();
  const { common, studyaid } = en as unknown as typeof fr;
  const expected = texts({ common, studyaid: { name: studyaid.name, view: studyaid.view } });
  for (const language of [fr, it, ru]) expect(texts(language)).toEqual(expected);
});
