// Writes `migrations.json`: the store's migrations as each released tag shipped them, read with `git show`.
// Run from the repo after tagging a release: `node src-tauri/tests/fixtures/upgrades/extract.mjs`.
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";

const STORE = "src-tauri/src/adapters/store.rs";
const MEETINGS = "src-tauri/src/adapters/meeting_store";

const show = (tag, path) => execFileSync("git", ["show", `${tag}:${path}`], { encoding: "utf8" });

// The Rust string literals and paths in `src`, in order; comments skipped.
function literals(src) {
  const out = [];
  for (let i = 0; i < src.length; ) {
    if (src.startsWith("//", i)) i = src.indexOf("\n", i);
    else if (src[i] === '"') {
      let s = "";
      for (i++; src[i] !== '"'; i++) {
        if (src[i] !== "\\") s += src[i];
        else if (src[++i] === "\n") while (/\s/.test(src[i + 1])) i++;
        else s += { n: "\n", t: "\t" }[src[i]] ?? src[i];
      }
      out.push(s);
      i++;
    } else if (src.startsWith('r#"', i)) {
      const end = src.indexOf('"#', i + 3);
      out.push(src.slice(i + 3, end));
      i = end + 2;
    } else if (src.startsWith("super::meeting_store::", i)) {
      const name = /^super::meeting_store::(\w+)/.exec(src.slice(i))[1];
      out.push({ name });
      i += name.length + 22;
    } else i++;
  }
  return out;
}

// A `pub const NAME` of the meetings store: `include_str!`, or a `pub use module::CONST as NAME`.
function meetingConst(tag, name) {
  const mod = show(tag, `${MEETINGS}/mod.rs`);
  const include = new RegExp(`pub const ${name}: &str = include_str!\\("([^"]+)"\\)`).exec(mod);
  if (include) return show(tag, `${MEETINGS}/${include[1]}`);
  const [, module, constant] = new RegExp(`pub use (\\w+)::(\\w+) as ${name};`).exec(mod);
  const src = show(tag, `${MEETINGS}/${module}.rs`);
  const start = src.indexOf(`pub const ${constant}: &str = `);
  return literals(src.slice(start, src.indexOf(";\n", src.indexOf('"', start) + 1) + 1))[0];
}

const tags = execFileSync("git", ["tag", "--list", "v*", "--sort=v:refname"], { encoding: "utf8" })
  .split("\n")
  .filter(Boolean);
const sql = [];
const versions = {};
for (const tag of tags) {
  const src = show(tag, STORE);
  const start = src.indexOf("const MIGRATIONS");
  const block = src.slice(src.indexOf("[", start), src.indexOf("\n];", start));
  versions[tag] = literals(block).map((m) => {
    const text = typeof m === "string" ? m : meetingConst(tag, m.name);
    if (!sql.includes(text)) sql.push(text);
    return sql.indexOf(text);
  });
}
writeFileSync(new URL("migrations.json", import.meta.url), JSON.stringify({ sql, versions }, null, 1) + "\n");
console.log(Object.entries(versions).map(([t, v]) => `${t}: ${v}`).join("\n"));
