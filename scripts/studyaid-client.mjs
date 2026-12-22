// Packs studyAid's `app/shared` (its API's types, the contract to run its agents and the texts of its screens) from a
// checkout into vendor/ and installs it, for the interface and for the sidecar: `node scripts/studyaid-client.mjs
// <studyAid's folder>`, a \\wsl.localhost one included. It builds on a copy, so the checkout is only read.
import { execSync } from "node:child_process";
import { cpSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import path from "node:path";

const checkout = process.argv[2];
if (!checkout) throw new Error("Usage: node scripts/studyaid-client.mjs <studyAid's folder>");

const nexus = path.join(import.meta.dirname, "..");
const vendor = path.join(nexus, "vendor");
// Inside Nexus, so it finds its tsc and its zod; in the folder of what is built, which git ignores.
const copy = path.join(nexus, "dist", "studyaid");
const run = (command, folder = ".") => execSync(command, { cwd: path.join(nexus, folder), stdio: "inherit" });

rmSync(copy, { recursive: true, force: true });
cpSync(path.join(checkout, "tsconfig.base.json"), path.join(copy, "tsconfig.base.json"));
cpSync(path.join(checkout, "app", "shared"), path.join(copy, "app", "shared"), {
  recursive: true,
  filter: (file) => !["node_modules", "dist"].includes(path.basename(file)),
});
rmSync(vendor, { recursive: true, force: true });
mkdirSync(vendor);
run("npm pack ./dist/studyaid/app/shared --pack-destination vendor");
rmSync(copy, { recursive: true });

const file = readdirSync(vendor)[0];
// Taken out first: the lock would refuse another file under the same version.
for (const [folder, up] of [[".", ""], ["sidecar/claude", "../../"]]) {
  run("npm uninstall studyaid-client", folder);
  run(`npm install studyaid-client@file:${up}vendor/${file}`, folder);
}
