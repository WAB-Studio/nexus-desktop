# Workflow

How work on Nexus is done, tested and released. (The file keeps its Spanish name; everything else is English.)

## Branches

- Work happens on the release-candidate branch, `rc/0.1.x` (the next version), branched from `main`. A larger
  change may get its own `feat/…` or `fix/…` branch merged into the rc branch.
- Commit messages cite the requirement codes (RF-xx, RNF-xx). Never force push.

## Running and testing locally

- The app runs with `npm run tauri:dev -- --no-watch`. Rust compiles only there: after a change the dev app is
  restarted and its output is checked for compile errors.
- Before a push, the one integrating runs `powershell -File scripts/check.ps1`: CI's checks on this PC at a low
  priority (with the cache warm, a few minutes). It doesn't start while a competitive game runs
  (Valorant, League, CS2, Fortnite, Apex…; idle games like Balatro don't count) and exits 2: then the PR's CI
  checks. A game opened midway pauses the compilers until it closes. Passed on a commit with nothing uncommitted,
  it pushes `refs/checked/<branch>` to it, and the PR's CI skips the checks for that exact commit: run it after the
  commit and before pushing the branch.
- The core's flow tests are one test program (`src-tauri/tests/flows/`, a module per file): each separate one linked
  all of Nexus again. A new flow test is a module there; only `log_privacy.rs` (it sets the process's logger),
  `chaos` and `soak` stay apart.
- Agents working in parallel never run `cargo build`, `check`, `clippy` or `test` (parallel builds exhaust the PC).
  `npx tsc --noEmit` and `npm test -- --run` are fine.
- The user tests every change in the running app before anything is pushed. Nothing untested reaches GitHub.

## Pull request

- Push the rc branch and open its PR to `main`. CI (`.github/workflows/ci.yml`) runs `npm test`, `cargo fmt
  --check`, `cargo clippy --all-targets -- -D warnings` and `cargo test`, once: no run by hand on the branch before
  the PR, and none at all when `check.ps1` marked that commit. The release build and the performance check (`perf/`) run only in the release. `mcp-contracts.yml` checks
  the fakes against shelf; `soak.yml` runs when the all-day parts change.
- Fix a red run on the same branch.

## Release

1. Merge the rc PR into `main`.
2. What is new in studyAid, if anything: up to five lines under `studyaid.view.whatsNew.versions`, newest version first, in
   its five languages.
3. On `main`, a commit "Version 0.1.x" that bumps `version` in `src-tauri/Cargo.toml` and `Cargo.lock`.
4. `gh workflow run release.yml --ref main`. It needs the repository secret `NEXUS_STUDYAID_URL` (studyAid's server, https).
   The workflow takes the Vulkan GPU pack from its cache (built again only
   for another whisper.cpp or Vulkan SDK), creates the `v0.1.x` tag and a
   draft release, builds and signs the installer, runs the performance check and publishes the release, which the
   installed apps pick up through the updater. Never push a tag by hand.
5. Start the next `rc/0.1.x` from `main`.
