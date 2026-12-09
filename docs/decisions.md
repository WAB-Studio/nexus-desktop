# Decisions

Design decisions and chosen patterns. What is here is used across all the code. The integrator adds the patterns it
chooses when merging.

| Date | Decision | Why |
| --- | --- | --- |
| 2026-12-09 | Architecture: pragmatic mix of hexagonal, DDD and clean; traits only where the implementation changes | Purist hexagonal adds layers that don't pay off |
| 2026-12-09 | If a mature library solves something, it is used instead of writing it | Less of our own code to maintain |
| 2026-12-09 | Branches as large as the task needs; the integrator standardizes | Forcing splits leaves half-done code |
| 2026-12-09 | A single crate in `src-tauri/`; `core/`, `ports/`, `modules/` (and later `adapters/`, `testing/`) are Rust modules in `src-tauri/src/`, created by the task that uses them | A multi-crate workspace doesn't pay off at this size |
| 2026-12-09 | UI in `ui/` (Vite root, output in `dist/`); subfolders `bar/`, `cards/`… are created by the task that fills them | Follows the `SPEC.md` tree |
| 2026-12-09 | Pinned versions: `rust-toolchain.toml` (1.100.1 with clippy and rustfmt), `.nvmrc` (22, like CI) and `package-lock.json` | Same compiler in every worktree and in CI; rustup installs only the version in the file |
| 2026-12-09 | `.gitattributes` with `* text=auto eol=lf` and binaries marked | No CRLF noise between workers |
| 2026-12-09 | `Command { id: Uuid, module, action, payload: Value }`; the typed name is `module.action` (`homefund.expense`); the `id` is the outbox idempotency key | One id per command so a retry doesn't duplicate |
| 2026-12-09 | Each module declares a `ModuleSpec` (id, actions with their JSON Schema, rules, view, `enabled_by_default`) in `modules/<app>/` and is registered in `modules::registry()`; it starts as `enabled_by_default` and `set_enabled` changes it | Turning on/off is a registry switch |
| 2026-12-09 | Validation with `jsonschema`; schemas are compiled on registration (an invalid one fails at startup). The card lists the fields in schema order (`serde_json` with `preserve_order`) | Nothing reaches an app without going through its schema |
| 2026-12-09 | Traits in `ports/` with `async-trait` (to use them as `dyn`): `Interpreter`, `ModuleConnector`, `Store`, `SecretStore`, `Notifier`, `Clock`; a single `PortError` (`Unavailable` → queue, `Failed`) | Parallel tasks implement against the same signatures |
| 2026-12-09 | Core↔UI by area: Tauri commands in `src-tauri/src/commands/<area>.rs` (thin, no logic) and events named by a constant (`modules-changed`); in the UI, everything goes through `ui/api/<area>.ts` with types copied by hand from Rust. A new command touches only one line in `commands/mod.rs` (if the area is new), `build.rs` (`COMMANDS`) and `lib.rs` (`generate_handler!`), one per line with a trailing comma | Each task writes in its own files; shared files only get one line |
| 2026-12-09 | Errors to the UI as `{ code, detail }` (`serde(tag, content)`); the UI translates the `code` | No fixed Rust error text reaches the screen |
| 2026-12-09 | Minimal capabilities (RNF-08): each new command is added to `COMMANDS` in `build.rs` and its `allow-<command>` to `capabilities/<area>.json`, which names the windows that use it (Tauri merges all capabilities) | No view sees a command it doesn't need, and two tasks don't edit the same JSON |
| 2026-12-09 | i18n: `i18next` + `react-i18next` with one file per area, `ui/i18n/{es,en}/<area>.json` (keys `<area>.*`, loaded with `import.meta.glob`); system language, anything but Spanish is English. Rust (tray, notifications) reads the same files: `build.rs` merges them and `i18n.rs` includes them, with `sys-locale`. Each module's display name: `<id>.name` in `<id>.json` | A single source of texts without a JSON every task edits; Vitest compares the keys |
| 2026-12-09 | Theme: `ui/theme/tokens.css` (light/dark colors by `prefers-color-scheme`, radii, shadows, spacing, typography) and `ui/theme/base.css` for the `body` | RNF-13 |
| 2026-12-09 | The app starts in the tray (menu: Quit); the `main` window exists hidden until T02/T11 decide what to show | Tauri needs a window to load the UI |
| 2026-12-09 | Rust flow tests in `src-tauri/tests/` with `tauri::async_runtime::block_on` and fakes in the same file until `testing/` exists | No extra test dependencies |
| 2026-12-09 | NSIS-only package (`bundle.targets`); T23 reviews it | MSI needs WiX and adds nothing for personal use |
| 2026-12-09 | CI runs `cargo fmt --check` and `cargo clippy --all-targets -- -D warnings` on `src-tauri`, with the default rustfmt and clippy settings; Node comes from `.nvmrc` | Parallel branches arrive with the same format and no warnings, and the integrator doesn't standardize by hand |
| 2026-12-09 | Tokens also for focus outline and border widths (`--focus-width`); no `px` outside `tokens.css` | RNF-13 |
| 2026-12-09 | By Wilson's decision: HomeFund, Nodex, TimeLog and WordBook start on; Meetings (`meetings`) and studyAid start off until turned on in Settings (`ModuleSpec.enabled_by_default`) | Heavy work (recording, starting studyAid) doesn't run unless asked for |
| 2026-12-09 | By Wilson's decision: everything in English — code, configs, commits, branch names (`task/<id>-<name>`) and documents (`SPEC.md`, `CLAUDE.md`, `docs/*.md`). Only the UI's Spanish translation (`ui/i18n/es/`) stays in Spanish | A single language for code and docs |
| 2026-12-09 | Known exceptions to the language rule: the `integracion` branch and the file names `docs/cola.md`, `docs/flujo.md` and `docs/integrador.md` keep their names | Renaming them would break CI, the remote and the references the coordinator and agents already use |
| 2026-12-09 | One HTML page per window (`ui/index.html` → `main`, `ui/bar.html` → `bar`), listed in `build.rolldownOptions.input` in `vite.config.ts`; each page has its own `main.tsx` | Each window loads only its own code |
| 2026-12-09 | The `bar` window is created hidden in `bar::setup` (frameless, always on top, no taskbar) and afterwards only shown (`center`, `show`, `set_focus`) or hidden by the UI; it never closes. The UI keeps the window as tall as its content (`setSize` from a `ResizeObserver`, `ui/api/bar.ts`) | RNF-01: the shortcut doesn't wait for a webview to load |
| 2026-12-09 | Global shortcuts with `tauri-plugin-global-shortcut`, registered once in `lib.rs`; each shortcut gets its own handler with `on_shortcut` (not a global `with_handler`), so dictation (T13) adds its own without touching the bar's. The bar's default is the constant `bar::DEFAULT_SHORTCUT`; `set_bar_shortcut(accelerator)` replaces it (T12 persists it and grants the permission) | Several tasks register shortcuts without sharing one handler |
| 2026-12-09 | The tray's left click opens the bar; its menu moved to the right click | RF-01 |
| 2026-12-09 | Window operations the UI needs (`hide`, `setSize`) are allowed with `core:window:allow-*` in the area's capability and wrapped in `ui/api/<area>.ts` like commands | The UI keeps reaching Tauri only through `ui/api/` |
| 2026-12-09 | Card texts come from each module's file: `<module>.name`, `<module>.actions.<action>`, `<module>.fields.<field>`; when missing, the card shows the raw id (`defaultValue`) | Modules add their texts without touching the bar |
| 2026-12-09 | UI flow tests run in jsdom only where needed (`// @vitest-environment jsdom` at the top of the file) with `@testing-library/react` and `mockIPC` from `@tauri-apps/api/mocks` | No global test setup; the IPC fake is Tauri's own |
