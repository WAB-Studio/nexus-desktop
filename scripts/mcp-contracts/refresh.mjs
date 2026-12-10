// The real MCP contracts of the apps the fakes stand in for (RNF-07): reads each shelf app's `tools/list` and keeps,
// for every tool `src-tauri/src/testing/fixtures.json` answers, its input schema and whether it only reads.
//
//   node scripts/mcp-contracts/refresh.mjs <shelf checkout, dependencies installed>          rewrites contracts.json
//   node scripts/mcp-contracts/refresh.mjs <shelf checkout, dependencies installed> --check  fails if it changed
//
// Descriptions and titles are left out: they are Spanish prose that changes often and isn't a contract.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const testing = resolve(here, "../../src-tauri/src/testing");
const contractsFile = join(testing, "contracts.json");
const [shelf, flag] = process.argv.slice(2);
if (!shelf) {
  console.error("usage: refresh.mjs <shelf dir> [--check]");
  process.exit(2);
}

// Every variable the apps' env schemas require, with values that reach nothing: listing tools opens no connection.
const env = {
  ...process.env,
  DATABASE_URL: "postgres://contracts:contracts@127.0.0.1:9/contracts",
  MIGRATION_DATABASE_URL: "postgres://contracts:contracts@127.0.0.1:9/contracts",
  CRON_SECRET: "contracts-contracts-contracts",
  NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:9",
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_contracts",
  NEXT_PUBLIC_SITE_URL: "http://127.0.0.1:9",
};

function withoutProse(value) {
  if (Array.isArray(value)) return value.map(withoutProse);
  if (value === null || typeof value !== "object") return value;
  // A property may be called `description` or `title`: only the schema keywords (strings) are prose.
  const kept = Object.entries(value).filter(([key, v]) => !(["description", "title"].includes(key) && typeof v === "string"));
  return Object.fromEntries(kept.map(([key, v]) => [key, withoutProse(v)]));
}

const fixtures = JSON.parse(readFileSync(join(testing, "fixtures.json"), "utf8"));
const contracts = {};
for (const [app, fixture] of Object.entries(fixtures)) {
  const listed = execFileSync(process.execPath, ["--import", "tsx", join(here, "export-app.mjs")], {
    cwd: join(shelf, "apps", app),
    env,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    stdio: ["ignore", "pipe", "inherit"],
  });
  const line = listed.split(/\r?\n/).find((l) => l.startsWith("tools/list:"));
  if (!line) throw new Error(`${app}: no tools/list in the export's output: ${listed.slice(0, 2000)}`);
  const real = new Map(JSON.parse(line.slice("tools/list:".length)).map((tool) => [tool.name, tool]));
  contracts[app] = {};
  for (const name of Object.keys(fixture.answers).sort()) {
    const tool = real.get(name);
    if (!tool) {
      console.error(`${app}: the fakes answer ${name}, which the real MCP no longer has`);
      process.exitCode = 1;
      continue;
    }
    contracts[app][name] = { readOnly: tool.annotations?.readOnlyHint === true, inputSchema: withoutProse(tool.inputSchema) };
  }
}

const text = `${JSON.stringify(contracts, null, 2)}\n`;
if (flag === "--check") {
  const committed = JSON.parse(readFileSync(contractsFile, "utf8"));
  const changed = Object.keys(contracts).flatMap((app) =>
    [...new Set([...Object.keys(contracts[app]), ...Object.keys(committed[app] ?? {})])]
      .filter((tool) => JSON.stringify(contracts[app][tool]) !== JSON.stringify(committed[app]?.[tool]))
      .map((tool) => `${app}.${tool}`),
  );
  if (changed.length > 0) {
    console.error(`The real MCP changed for: ${changed.join(", ")}.`);
    console.error("Run scripts/mcp-contracts/refresh.mjs against shelf, then update the fakes (fixtures.json) and Nexus to match.");
    process.exitCode = 1;
  } else console.log("The fakes' contracts match the real MCP.");
} else {
  writeFileSync(contractsFile, text);
  console.log(`wrote ${contractsFile}`);
}
