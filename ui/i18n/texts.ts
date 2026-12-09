// One file per area (`es/app.json` → keys `app.*`), so each task adds its own without
// touching the others. build.rs merges the same files for Rust.
const byArea = (files: Record<string, object>) =>
  Object.fromEntries(
    Object.entries(files).map(([path, texts]) => [path.split("/").pop()!.replace(".json", ""), texts]),
  );

export const es = byArea(import.meta.glob("./es/*.json", { eager: true, import: "default" }));
export const en = byArea(import.meta.glob("./en/*.json", { eager: true, import: "default" }));
