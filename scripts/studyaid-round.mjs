// A round of tests on studyAid's screens (SPEC.md, Test plan): starts its server on fixtures from a checkout of its repo
// in WSL, signed in as a made-up student, with no Claude and a folder of its own, and the dev app with that server for
// its test runs. Both end together, and the folder goes.
//
//   node scripts/studyaid-round.mjs <studyAid's folder in WSL> [--server] [-- <options for `tauri dev`>]
//
// `--server`: only the server; it says the two variables a dev app started apart needs.
import { spawn, spawnSync } from "node:child_process";
import path from "node:path";
import { createInterface } from "node:readline";

const [checkout, ...rest] = process.argv.slice(2);
if (!checkout?.startsWith("/")) throw new Error("Usage: node scripts/studyaid-round.mjs <studyAid's folder in WSL> [--server] [-- …]");
const forTauri = rest.includes("--") ? rest.slice(rest.indexOf("--") + 1) : [];

const wsl = (...command) => ["--cd", checkout, "--exec", ...command];
// An interactive shell, where nvm puts Node; `exec`, so its pid is the server's.
const start = "echo pid: $$; exec node scripts/dev-fixtures.ts --placed --practice";
const server = spawn("wsl.exe", wsl("bash", "-lic", start), { stdio: ["ignore", "pipe", "inherit"] });
const said = {};
let app;

server.on("exit", (code) => {
  if (app) app.kill();
  // Its folder, whose name it gave: `/tmp/studyaid-fixtures-…`.
  if (/\/studyaid-fixtures-\w+$/.test(said.storage)) spawnSync("wsl.exe", ["--exec", "rm", "-rf", "--", said.storage]);
  process.exitCode ??= code ?? 1;
});
const stop = () => {
  if (said.pid) spawnSync("wsl.exe", ["--exec", "kill", said.pid]);
  else server.kill();
};
process.on("SIGINT", stop);

for await (const line of createInterface({ input: server.stdout })) {
  const [, name, value] = /^(pid|storage|address|token):\s+(\S+)$/.exec(line) ?? [];
  if (name) said[name] = value;
  else console.log(line);
  if (name !== "token") continue;
  const env = { NEXUS_STUDYAID_FIXTURES_URL: said.address, NEXUS_STUDYAID_FIXTURES_TOKEN: said.token };
  if (rest[0] === "--server") {
    for (const [variable, given] of Object.entries(env)) console.log(`$env:${variable} = '${given}'`);
    continue;
  }
  const options = ["run", "tauri:dev", "--", "--no-watch", ...forTauri];
  const cwd = path.join(import.meta.dirname, "..");
  app = spawn("npm.cmd", options, { cwd, env: { ...process.env, ...env }, stdio: "inherit", shell: true });
  app.on("exit", stop);
}
