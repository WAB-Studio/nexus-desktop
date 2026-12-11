# Workflow

How work on Nexus is done, tested and released. (The file keeps its Spanish name; everything else is English.)

## Branches

- Work happens on the release-candidate branch, `rc/0.1.x` (the next version), branched from `main`. A larger
  change may get its own `feat/…` or `fix/…` branch merged into the rc branch.
- Commit messages cite the requirement codes (RF-xx, RNF-xx). Never force push.

## Running and testing locally

- The app runs with `npm run tauri:dev -- --no-watch`. Rust compiles only there: after a change the dev app is
  restarted and its output is checked for compile errors.
- Agents never run `cargo build`, `check`, `clippy` or `test` locally (parallel builds exhaust the PC). `npx tsc
  --noEmit` and `npm test -- --run` are fine.
- The user tests every change in the running app before anything is pushed. Nothing untested reaches GitHub.

## Pull request

- Push the rc branch and open its PR to `main`. CI (`.github/workflows/ci.yml`) runs `npm test`, `cargo fmt
  --check`, `cargo clippy --all-targets -- -D warnings`, `cargo test`, a release build and the performance check
  (`perf/`). `mcp-contracts.yml` checks the fakes against shelf; `soak.yml` runs when the all-day parts change.
- Fix a red run on the same branch.

## Release

1. Merge the rc PR into `main`.
2. On `main`, a commit "Version 0.1.x" that bumps `version` in `src-tauri/Cargo.toml` and `Cargo.lock`.
3. `gh workflow run release.yml --ref main`. The workflow builds the Vulkan GPU pack, creates the `v0.1.x` tag and a
   draft release, builds and signs the installer, runs the performance check and publishes the release, which the
   installed apps pick up through the updater. Never push a tag by hand.
4. Start the next `rc/0.1.x` from `main`.
