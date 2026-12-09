// Un archivo por área (`es/app.json` → claves `app.*`), así cada tarea agrega el suyo sin
// tocar los de otras. build.rs junta los mismos archivos para Rust.
const byArea = (files: Record<string, object>) =>
  Object.fromEntries(
    Object.entries(files).map(([path, texts]) => [path.split("/").pop()!.replace(".json", ""), texts]),
  );

export const es = byArea(import.meta.glob("./es/*.json", { eager: true, import: "default" }));
export const en = byArea(import.meta.glob("./en/*.json", { eager: true, import: "default" }));
