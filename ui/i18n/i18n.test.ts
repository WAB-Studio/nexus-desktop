import { expect, test } from "vitest";
import en from "./en.json";
import es from "./es.json";

const keys = (tree: object, prefix = ""): string[] =>
  Object.entries(tree).flatMap(([key, value]) =>
    typeof value === "object" ? keys(value, `${prefix}${key}.`) : [`${prefix}${key}`],
  );

test("español e inglés tienen las mismas claves", () => {
  expect(keys(en).sort()).toEqual(keys(es).sort());
});
