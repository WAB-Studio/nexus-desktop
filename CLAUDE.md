# Nexus Desktop

Desktop app (Tauri 2: Rust core, React + TypeScript UI) that brings together HomeFund, Nodex, TimeLog, WordBook,
Meetings and studyAid.

## The document rules

- `SPEC.md` is the source of truth. If a request clashes with it, ask.
- `docs/decisions.md` has the patterns already chosen: use them.
- Cite the requirement code (RF-xx, RNF-xx) in commits and PRs.

## Language

- Everything in English: code (identifiers, file names, comments, test names, error and log messages), configs,
  commit messages, branch names and documents (`SPEC.md`, `CLAUDE.md`, `docs/*.md`).
- The only Spanish is the UI's Spanish translation in `ui/i18n/es/`.

## Short code

- Files under ~400 lines, one responsibility per module.
- The minimum that meets the requirement: no abstractions, options or features nobody asked for.
- If a mature library solves it, use it instead of writing it ourselves.
- No unused dependencies. Dead code is deleted.
- Comments only on the important parts (a non-obvious decision, an odd case). Don't comment what the code already
  says.

## Tests: few

- Only the fundamental flows from the `SPEC.md` test plan. No tests per component or per function.
- `cargo test` for the core, Vitest for the UI; with the fake interpreter, never real Claude.

## Architecture

A pragmatic mix of hexagonal, DDD and clean, not purist hexagonal:

- The domain and the use cases don't depend on Windows, the apps or Claude.
- Traits only where the implementation needs to change (operating system, apps, Claude, speech, storage),
  not a layer for everything.
- Each app is a module that declares its actions, schemas, rules and view.
- The UI only displays and sends commands; no business logic.

## UI

- No text written directly in a component: everything goes to `ui/i18n` (Spanish and English).
- No hand-written color, radius, shadow or spacing: everything is a token from `ui/theme/tokens.css`.
