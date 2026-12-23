import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";

// Its Chinese one is Windows' (letters.ts); the other two the canvas never takes from here.
const LEFT_OUT = ["Assistant", "Liberation", "Xiaolai"];

const files = (folder: string) =>
  Object.fromEntries(
    readdirSync(folder, { recursive: true, encoding: "utf8" })
      .map((file) => file.replaceAll("\\", "/"))
      .filter((file) => file.endsWith(".woff2") && !LEFT_OUT.includes(file.split("/")[0]))
      .map((file) => [file, readFileSync(join(folder, file)).length]),
  );

test("the app has the fonts of the Excalidraw it is built with: another version's names would draw with none", () => {
  const excalidraw = dirname(createRequire(import.meta.url).resolve("@excalidraw/excalidraw"));
  const ours = fileURLToPath(new URL("../../public/excalidraw/fonts", import.meta.url));
  expect(files(ours)).toEqual(files(join(excalidraw, "../prod/fonts")));
});
