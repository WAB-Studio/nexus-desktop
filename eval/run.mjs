// Model eval (SPEC §3, T20): every phrase in `phrases/*.json` goes through the real sidecar protocol, with the
// app's own prompt, rules and schemas (`cargo run --example eval_modules`) and the apps' read-only tools answered
// from `fixtures.json`. Uses the PC's Claude Code session; it is not part of any test suite.
//
//   npm run build:sidecar
//   node eval/run.mjs [--model <id>]... [--only <file or text>]... [--pause <ms>] [--workers <n>] [--modules <file>]
//                     [--claude <folder>] [--regrade]
//
// A phrase may carry `image` (a path under `eval/`, e.g. `receipts/x.png`): it goes to the sidecar as base64.
// `--claude` puts a folder with another `claude.exe` first on the sidecar's PATH (the SDK needs a recent one).
// `--modules` reads a saved `eval_modules` output instead of compiling it (on a PC where Rust must not build).
// `--workers` runs that many sidecars side by side, each one phrase at a time, as the bar does.
//
// Writes each reply to `eval/out/<model>.json` and prints accuracy, latency and the failures.
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { delimiter, extname } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { startFakeApps } from "./fake-apps.mjs";
import { grade } from "./grade.mjs";

const here = new URL(".", import.meta.url);
const { values: args } = parseArgs({
  options: {
    model: { type: "string", multiple: true, default: ["claude-haiku-5-5", "claude-sonnet-5-5", "claude-opus-5-5"] },
    only: { type: "string", multiple: true },
    // Time between phrases, as when a person types: the sidecar warms the next Claude Code process meanwhile.
    pause: { type: "string", default: "3000" },
    workers: { type: "string", default: "1" },
    modules: { type: "string" },
    claude: { type: "string" },
    // Grades the saved replies again against the current phrases, without asking Claude.
    regrade: { type: "boolean" },
  },
});

const phrases = readdirSync(new URL("phrases/", here))
  .filter((file) => file.endsWith(".json"))
  .flatMap((file) =>
    JSON.parse(readFileSync(new URL(`phrases/${file}`, here))).map((p) => ({ ...p, file })),
  )
  .filter((p) => !args.only || args.only.some((only) => p.file.includes(only) || p.text.includes(only) || p.image?.includes(only)));

const mediaTypes = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".pdf": "application/pdf" };
const imageOf = (path) => ({ mediaType: mediaTypes[extname(path)], data: readFileSync(new URL(path, here)).toString("base64") });

if (args.regrade) {
  for (const model of args.model) regrade(model);
  process.exit();
}

const app = JSON.parse(
  args.modules
    ? readFileSync(args.modules)
    : execFileSync("cargo", ["run", "--quiet", "--example", "eval_modules"], {
        cwd: new URL("../src-tauri/", here),
        stdio: ["ignore", "pipe", "ignore"],
        maxBuffer: 1 << 24,
      }),
);
const fixtures = JSON.parse(readFileSync(new URL("fixtures.json", here)));
const apps = await startFakeApps(fixtures, app.readTools);
const mcpServers = Object.entries(app.readTools).map(([name, readTools]) => ({
  name,
  url: `${apps.base}/${name}/mcp`,
  token: "eval",
  readTools,
}));

mkdirSync(new URL("out/", here), { recursive: true });
for (const model of args.model) await runModel(model);
apps.close();

async function runModel(model) {
  const results = new Array(phrases.length);
  let next = 0;
  const worker = async () => {
    const sidecar = startSidecar();
    while (next < phrases.length) {
      const id = next++;
      const phrase = phrases[id];
      const started = performance.now();
      const outcome = await sidecar.ask({
        id,
        text: phrase.text,
        model,
        modules: app.modules,
        current: phrase.current ?? null,
        mcpServers,
        picked: false,
        language: "es",
      });
      const ms = Math.round(performance.now() - started);
      const problems = grade(phrase, outcome);
      results[id] = { file: phrase.file, text: phrase.text, expect: phrase.expect, ms, problems, outcome };
      process.stderr.write(`${problems.length ? "x" : "."}`);
      await new Promise((resolve) => setTimeout(resolve, Number(args.pause)));
    }
    sidecar.close();
  };
  await Promise.all(Array.from({ length: Number(args.workers) }, worker));
  writeFileSync(new URL(`out/${model}.json`, here), JSON.stringify(results, null, 2));
  report(model, results);
}

function startSidecar() {
  const sidecar = spawn(process.execPath, [fileURLToPath(new URL("../sidecar/claude/dist/sidecar.mjs", here))], {
    stdio: ["pipe", "pipe", "ignore"],
    env: args.claude ? { ...process.env, PATH: `${args.claude}${delimiter}${process.env.PATH}` } : process.env,
  });
  const pending = new Map();
  createInterface({ input: sidecar.stdout }).on("line", (line) => {
    const response = JSON.parse(line);
    pending.get(response.id)?.(response);
  });
  return {
    ask: (request) =>
      new Promise((resolve) => {
        pending.set(request.id, resolve);
        sidecar.stdin.write(`${JSON.stringify(request)}\n`);
      }),
    close: () => sidecar.stdin.end(),
  };
}

function regrade(model) {
  const saved = JSON.parse(readFileSync(new URL(`out/${model}.json`, here)));
  const results = phrases.flatMap((phrase) => {
    const result = saved.find((r) => r.file === phrase.file && r.text === phrase.text && r.image === phrase.image);
    return result ? [{ ...result, expect: phrase.expect, problems: grade(phrase, result.outcome) }] : [];
  });
  writeFileSync(new URL(`out/${model}.json`, here), JSON.stringify(results, null, 2));
  report(model, results);
}

function report(model, results) {
  const ok = results.filter((r) => !r.problems.length).length;
  const times = results.map((r) => r.ms).sort((a, b) => a - b);
  const at = (q) => (times[Math.ceil(q * times.length) - 1] / 1000).toFixed(1);
  const mean = (times.reduce((sum, t) => sum + t, 0) / times.length / 1000).toFixed(1);
  console.log(`\n## ${model}: ${ok}/${results.length} (${((100 * ok) / results.length).toFixed(1)} %), mean ${mean} s, p50 ${at(0.5)} s, p95 ${at(0.95)} s`);
  for (const r of results.filter((r) => r.problems.length)) {
    console.log(`- [${r.file}] ${r.image ? `(${r.image}) ` : ""}${r.text}\n    ${r.problems.join("\n    ")}`);
  }
}
