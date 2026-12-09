import { expect, test } from "vitest";
import { en, es } from "./texts";

const keys = (tree: object, prefix = ""): string[] =>
  Object.entries(tree).flatMap(([key, value]) =>
    typeof value === "object" ? keys(value, `${prefix}${key}.`) : [`${prefix}${key}`],
  );

test("español e inglés tienen las mismas claves", () => {
  expect(keys(es)).toContain("app.name");
  expect(keys(en).sort()).toEqual(keys(es).sort());
});
