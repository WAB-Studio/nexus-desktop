# Decisions

The patterns Nexus uses today. Follow them; when a change needs a new pattern, change the rule here in the same
commit. `SPEC.md` holds the requirements, `docs/flujo.md` the way of working.

## Architecture

- Pragmatic mix of hexagonal, DDD and clean. Traits (in `src-tauri/src/ports/`, one file per port, `async-trait`
  when used as `dyn`) only where the implementation changes: OS, apps, Claude, speech, storage, clock.
- One crate in `src-tauri/`: `core/` (use cases), `ports/`, `adapters/` (OS adapters in `adapters/windows/`, behind
  `#[cfg(windows)]`), `modules/<app>/`, `commands/<area>.rs`, `testing/`.
- If a mature library solves it, use it. Pinned toolchain: `rust-toolchain.toml` (1.100.1, clippy, rustfmt),
  `.nvmrc` (22), `package-lock.json`. `.gitattributes` forces LF.
- Lists several changes extend (the `windows` crate features, `COMMANDS` in `build.rs`, `generate_handler!` in
  `lib.rs`, Vite inputs) go one entry per line.
- Logging through the `log` facade, never `eprintln!`. `tauri-plugin-log` writes `nexus.log` (1 MB × 5). Never log
  payloads, notes, transcripts or keys; `logging::redact` is only the safety net. The log table (RF-67) is one
  more `tauri-plugin-log` target: `nexus_lib` lines go through a bounded channel to one writer thread
  (`log_table.rs`), never straight to the store. The UI calls commands only through `ui/api/invoke.ts`, which records
  each command's start, end and duration, and a failure's `{ code, detail }` (never its arguments), in the window's
  journey (`ui/journey/`), sent in batches with `log_ui_events`.
- Every view, action and failure is logged; no content.

## Modules and commands

- A module declares a `ModuleSpec` in `modules/<app>/` (id, actions with their JSON Schema, rules, view,
  `enabled_by_default`, optional `check`) and is registered in `modules::registry()`. HomeFund, Nodex, TimeLog and
  WordBook start on; Meetings and studyAid start off. `ModuleView::None`/`Hidden` (Focus, Reminders) keep a module
  out of the sidebar and the Apps switches.
- `Command { id: Uuid, module, action, payload }`; the typed name is `module.action`; the `id` is the idempotency key
  end to end (the apps honour it as `_meta["nexus/commandId"]`).
- Payloads are validated with `jsonschema` (schemas compiled at registration; an invalid one fails at startup), then
  the module's `check`. Refusals name the field and rule with the value masked.
- Rules files ship in `rules/<module>/` and are copied on first run to `<app config>/rules/<module>/`, the copy that
  is read and that Settings opens.
- Apps over MCP: a module declares `McpTools { actions, queries }`; `McpConnector` sends the validated payload as the
  tool's arguments (actions mirror the tool's input). One MCP session per call, 20 s timeout. 401 → refresh once,
  then `SignInRequired`; network/HTTP errors/timeouts → `Unavailable`; tool errors → `Failed`. A module that needs a
  transform wraps it (`HomeFundConnector`, `NodexConnector`). Addresses live in `src-tauri/connections.json`.
- HomeFund's money model is enforced by the schema (one action per movement kind) and by `modules/homefund/money.rs`.
  Nodex's check (`modules/nodex/privacy.rs`) refuses secrets in note text; passwords go through `save_secret`, whose
  value the outbox drops before saving the command (`ModuleConnector::secret_fields`).

## Core ↔ UI

- Tauri commands in `commands/<area>.rs`, thin. Each new command: one line in `build.rs` `COMMANDS`, one in
  `lib.rs` `generate_handler!`, and its `allow-<command>` in `capabilities/<area>.json`, which names only the
  webviews that use it (main-window capabilities name the `main` webview, never the window, so the websites inside
  it match none).
- The UI reaches Tauri only through `ui/api/<area>.ts` (types copied by hand from Rust); window operations through
  `core:window:allow-*` in the same files. Events are named by constants.
- Every command error is `{ code, detail }` (`serde(tag = "code", content = "detail")`); the UI reads it with
  `errorCode` (`ui/api/errors.ts`) and translates `<area>.errors.<code>`. No Rust text reaches the screen.
- Rules live in the core, the UI only displays: e.g. what keeps a card from saving is `core::card_check`, answered by
  `card_problems`.

## Commands, outbox and background work

- The bar's flow (`ui/bar/useRequest.ts`, shared by the floating bar and Home's ask field): phrase (and optionally one
  image or PDF) → `interpret` → card → `confirm`. Questions stream their answer; Esc cancels (`cancel_interpret`).
- Cards: `Draft { command, labels }`; labels (JSON Pointer → display name or currency) are display only, never
  validated or sent; History keeps them. A field's display is declared in its schema as `"x-card"` (`money`,
  `options`, `secret`, `dateTime`). Values the app wouldn't take stay on the card with their reason.
- The outbox (`core/outbox.rs`) saves and sends only while the person waits: `confirm` upserts the command, sends it
  once, marks any error `failed` and returns it; the card stays with Retry/Cancel or the app's reason. Nothing typed
  is queued; with Claude unavailable the phrase stays in the input.
- Background jobs (TimeLog upload, Gmail, meeting processing and notes, study blocks, backup) keep their own retry loops and
  report to `core/background.rs` (`BackgroundJobs`), shown in the Sync view.
- Background notifications go through `core::notices::Notices` (once per kind, remembered in the `notified` table).
  Every notification carries a kind from `core::notifications::KINDS`; `GatedNotifier` applies the switches and the
  tray's mute, `HeldNotifier` holds everything while a meeting records. The chain is `HeldNotifier` → `GatedNotifier`
  → `OtherScreenNotifier` → the toast: during a fullscreen game on the main screen or a recording, with a second
  screen, `other_screen.rs` shows the notification in its own `notice-<n>` window there instead (RF-69), and then
  `HeldNotifier` lets it through.

## Claude

- Nexus uses the person's Claude Code subscription through the Agent SDK sidecar (`sidecar/claude`, esbuild bundle +
  `nexus-node`), merged only by `npm run tauri:dev` / `tauri:build` (`src-tauri/tauri.sidecar.json`). JSON lines over
  stdin/stdout; separate process slots for the bar, extraction, the meetings copilot and chat; stopped after 5 min
  idle, with a warm spare.
- One model list, `claude::MODELS` (Haiku 5.5, Sonnet 5.5, Opus 5.5, Fable 5.2); defaults `DEFAULT_MODEL` and
  `EXTRACT_MODEL` (Opus 5.5), `COPILOT_MODEL` (Haiku 5.5).
- Claude never holds app tokens or write tools. Nexus serves each module's read tools on 127.0.0.1
  (`adapters/mcp/reads.rs`, a random key per start): a tool is offered only if its connector declares it a query and
  the app marks it read-only. Writes are always a card (or a review batch the person accepts) through the outbox.
- The sidecar drops `x-*` keywords from schemas before handing them to Claude Code.

## Storage and secrets

- One local store: SQLCipher (`rusqlite` with `bundled-sqlcipher-vendored-openssl`, append-only migrations in
  `adapters/store.rs`), key generated on first run and kept only in the credential store. If it can't open, Nexus
  doesn't start; never an unencrypted fallback.
- Secrets only through `SecretStore` (Windows credential store): Supabase session, Deepgram key, Gmail tokens, Google
  Drive tokens, meetings MCP key, test MCP activation. Nothing secret in files or in `settings.json`.
- Settings in `<app config>/settings.json` (`core::settings::Settings`, `serde(default)`, temp file + rename); one
  command per change, which applies and saves it.
- One sign-in: the Supabase session signs every app MCP, TimeLog's upload, the email webhook and Nodex's REST doors;
  embedded sites get it as their `@supabase/ssr` cookie with an empty refresh token.
- The main window's last answers are kept in the store's `view_cache` (`ui/common/kept.ts`, `useKept`), never in
  localStorage; forgotten on sign-out, range delete and the end of a test run.
- Nothing is collected before the privacy terms are accepted (`settings::consented`, RF-64). A new third-party
  processor (as Google Drive for the backup) bumps the terms version, so everyone accepts again.

## Backup (RF-66)

- Only what lives on this PC: the store, `settings.json` and the edited rules. Never `SecretStore` entries
  (Supabase, Deepgram, Gmail, Drive), Whisper models, the GPU pack or the view cache.
- A copy is `nexus-YYYY-MM-DD.age`: an `age` (X25519) encrypted zip with `manifest.json` (format, app version, date,
  store migration, temporary store key), `store.db`, `settings.json` and `rules/`. `store.db` is exported hot with
  `sqlcipher_export` into a copy under a fresh random key; the store is never plaintext on disk.
- Keys: 32 random bytes, shown once as a 24-word `bip39` phrase (wordlist per UI language). Only the public key is
  kept, in `settings.json`; the phrase and the private key are stored nowhere. "Change phrase" makes a new key; old
  copies keep the old one.
- Meeting audio (off by default) is incremental: one `audio/<meeting id>.flac.age` per meeting, tracked in
  `backup_audio`; audio of a deleted meeting is deleted from Drive on the next run.
- Daily, a background job in `BackgroundJobs`; it never runs while a meeting records. Copies older than 28 days are
  deleted from the folder «Nexus — respaldo».
- Restore stages first: decrypt to a temp dir, check the manifest, only then replace store, settings and rules,
  rekey the store to this PC's key and restart. Any failure (a wrong phrase included) leaves everything as it was.
- Drive behind the `BackupDrive` port; test mode uses a fake Drive (`drive_down` scenario).
- Commands in `commands/backup.rs`: `backup_status`, `backup_connect`, `backup_activate`, `backup_confirm`,
  `backup_now`, `backup_set_audio`, `backup_copies`, `backup_restore`, `backup_disconnect`; event `backup-changed`.

## Google

- One Google OAuth client (`NEXUS_GOOGLE_CLIENT_ID`/`SECRET`) for every build, Gmail and Drive alike: `drive.file`
  only sees files created by that client, so a copy made by one build must be readable by the next.
- Drive asks only `drive.file`, with `include_granted_scopes` and the Gmail account as `login_hint`.
- Separate tokens per Google scope in `SecretStore`: Gmail's per account, Drive's on their own.
- Disconnecting Gmail or Drive only deletes the local tokens; never call Google's revoke, which would drop both grants
  of the shared client. Copies stay in Drive.

## Security

- Updates (`tauri-plugin-updater`): signed, endpoint and installer only from `https://github.com/WAB-Studio/...`; a
  signature without its version, or with another version, is refused (`tests/updater.rs`). Installs quietly by
  itself; waits while a meeting records.
- CSP for Nexus's pages: scripts only from `'self'`, no whole schemes, no `*`.
- Websites (`web-<module>` child webviews) stay only on their own https origin (or the Supabase project's);
  studyAid only on its exact `http://127.0.0.1:<port>`. Anything else opens in the default browser (http, https,
  mailto only). Only `web-studyaid` has a capability, and only for its dictation (`tests/webview_capabilities.rs`).
- Local servers (meetings/reminders MCP on 47615, read servers, test MCP) bind 127.0.0.1, need
  `Authorization: Bearer <key>` (`adapters/bearer.rs`, constant-time) and refuse any request with `Origin`.

## Windows and shell

- One HTML page per window (`index.html` → `main`, `bar.html` → `bar`, `meeting-prompt.html`, `notice.html` →
  `notice-<n>`), each listed in `vite.config.ts`.
- `bar` is created hidden at start and only shown/hidden; after Enter it is a working card that a stray click
  doesn't cancel. `main` is created when opened and destroyed when closed (nothing at rest, RNF-02).
  `meeting-prompt` exists only while it has something to show and never takes the focus.
- Watching other apps' windows without polling: one shell hook (`adapters/windows/shell_hook.rs`, a hidden window on
  its own thread) and checks on the window it names; the Slack notice (RF-68) is the first.
- Sidebar (`ui/window/entries.ts`): Home, Inbox, History, Sync, then the enabled apps, Settings at the foot;
  Ctrl+B toggles full ↔ rail. Native views are one centered column (`--page-max-width`). F6 moves between the
  sidebar and the content, also out of a website.
- Settings tabs: General, Account, Apps, Claude, Voice, Focus, System. Meetings' own settings live behind the gear in
  the Meetings view (General, Transcription, Summaries, People and labels, Storage).
- Home: one column of full-width cards in a fixed order: Recording (only while recording), Inbox, Reminders,
  Daybook. Each card is `.panel` + `.panel-header` + `.item` rows or one `.view-message`.
- App zoom: 10 % steps (50–200 %) per app, kept in `settings.json`.

## UI controls

Every control comes from `ui/common`; never a native or one-off control. A fix to a control is made in its shared
component and reaches every instance.

| Need | Use |
| --- | --- |
| Button (with busy state) | `Button` (`Spinner`, `Saving`) |
| Icon | `Icon` with a `@fluentui/svg-icons` `?raw` import |
| Drop-down, long list of choices | `Picker` (never `<select>`) |
| On/off setting | `Switch` (name left, toggle right, the row toggles; never a checkbox) |
| One of 2–5 choices | `RadioGroup` |
| Ticking items in a list | native checkbox with the `.check` class |
| Date | `DateField` (own text box in the UI language's order + `Calendar`) |
| Date and time | `DateTimeField` |
| Show more | `Disclosure` (never a bare `<details>`) |
| Copy to clipboard | `Copy`, or `useCopy` where the copy isn't a button |
| Download with progress | `DownloadProgress` (percent and Cancel) |
| Folder or label tree | `Tree`, `TreePicker` |
| Image or PDF attached to a phrase | `AttachmentTile` (`useAttachment`) |
| Keyboard shortcut | `ShortcutRecorder` |
| Loading | `Skeleton` (only past 150 ms and only when nothing was kept) |

- No `<select>`, `type="date"`, `type="time"`, `type="datetime-local"` or native radio/checkbox look anywhere: they
  follow Windows' theme and locale, not the app's.
- Pop-ups (Picker lists, the calendar, menus) stack with `--z-popover`. In the bar a Picker's list opens in the flow
  (`.bar .picker-list`), since the window is only as tall as its content.
- The bar's window is as tall as its content up to 60 % of the work area (`fitBarTo`); past it only `.bar-body`
  scrolls, and `.bar` never outgrows the window, so nothing renders outside its background.
- Long lists and transcripts render through `@tanstack/react-virtual`. Markdown through `ui/markdown/Markdown.tsx`
  (react-markdown, no raw HTML); links open in the default browser through `open_link`.

## UI text

- No text written in a component: everything is in `ui/i18n/{es,en}/<area>.json` (keys `<area>.*`). Vitest compares
  the keys of both languages. Rust reads the same files for the tray and notifications. Module texts:
  `<module>.name`, `<module>.actions.<action>`, `<module>.fields.<field>`.
- Text names things, it never describes them. Titles are names ("Inbox", "Decisions", "Storage"), never a sentence
  about what the screen holds.
- No explanatory line under a title, a switch or a field; no hint lines on cards ("Press a number", "Ctrl+Enter
  saves").
- Empty states are one short direct line, no period: "Your Inbox is empty".
- Placeholders are a name or a short question ("Correction", "Search meetings", "What do you want to do?"), never an
  example value.
- Errors, confirmations and longer help may explain.

## Theme

- Every color, radius, shadow, spacing, border width, focus width, pop-up layer and font is a token in
  `ui/theme/tokens.css`; no `px` or hex outside it (media queries and the 1 px visually-hidden pattern excepted).
- One warm-grey family with a sage accent for both themes, following Windows' light/dark or Settings' theme
  (`AppHandle::set_theme`; one `prefers-color-scheme` query in `tokens.css`). A custom accent overrides
  `--color-accent`. Inter for text, Space Grotesk for headings, JetBrains Mono for amounts and times (bundled, OFL).
- Pages are opaque. Meetings (the view and the prompt window) redeclare tokens under `.theme-meetings` with Meeting
  Transcriber's look; derived (`color-mix`) tokens must be redeclared there too.
- `ui/theme/tokens.test.ts` checks AA contrast for both themes, Meetings' included.

## Meetings

- Storage is Meeting Transcriber's data model (its meeting tables and FTS5 index, same names and types) in the
  SQLCipher store behind `MeetingStore` and `MeetingLibrary`; ids uppercase, instants as `yyyy-MM-ddTHH:mm:ss.fffZ`.
  MT meetings move over by copying rows (`SPEC.md` › Meetings data).
- Recording: two channels (0 the others: one program or all audio; 1 the mic, or none), mono 16-bit 16 kHz WAV chunks
  of 60 s under `<app data>/meetings/<id>/` with `manifest.json` as the crash-safe state. Never records without a
  click (RF-27); up to two recordings from the view at once.
- While a recording runs and the main window is minimized or closed, each recording shows as a notification card in
  `meeting-prompt` (`modules/meetings/notification.rs`), switchable in Meetings ⚙ › General.
- Final transcription: each channel whole in one Deepgram pre-recorded request as FLAC (`modules/meetings/flac.rs`),
  never split; the answer is kept and never paid twice. After a meeting: `automatic`, `transcribe_only`, `ask`
  (with Deepgram's estimate) or `nothing`.
- Live captions: one Deepgram stream, both channels (`multichannel`), diarized for the others; lines of the same voice
  within 3.5 s join. Copilot (RF-44) uses Haiku on the live transcript in its own sidecar slot.
- Summaries use MT's extraction prompt (`modules/meetings/summary.rs`); a citation of a missing turn is mended or
  dropped. The Nodex note is built in Rust and sent through the outbox with the meeting's id; "Sync to Nodex" off
  sends nothing. A note in Nodex's trash or gone is never written again by itself (`docs/contracts/nodex-trash.md`).
- Test recordings never reach real services and the person's never reach the fakes.

## Voice

- Dictation: whisper-rs on the CPU with 8-bit `q8_0` models (`small` by default), downloaded to `<app data>/whisper/`
  through a `.part` file checked by size and SHA-256, loaded on use and released after 60 s. Spanish first, English
  only if Whisper says so. Downloads can be cancelled.
- The bar's dictation is live (`dictation/live.rs`): `small` on the CPU re-transcribes the uncommitted audio about
  once a second; past 10 s it commits the words before the quietest 300 ms and goes on from there, so a pass never
  covers more than ~10 s. The end of speech is 0.8 s under the room's noise floor (`dictation/endpoint.rs`), not a
  fixed level. A voice session survives a blur; only Esc or × (`cancel_dictation`) ends it.
- `.cargo/config.toml` sets CMake's MSVC Release flags (`/O2`) and `GGML_NATIVE=OFF`; without them a release build's
  whisper.cpp is unoptimized or uses CPU features other PCs lack.
- GPU pack (RF-58): `whisper-server` built with Vulkan by `.github/workflows/whisper-vulkan.yml`, attached to every
  release; the app embeds its SHA-256 and size (`NEXUS_WHISPER_VULKAN_*`). Used only with a GPU of ≥ 6 GB
  (`large-v3-turbo`), in a kill-on-close Job Object; any failure falls back to the CPU for the session.
- Hey Nexus: openWakeWord models on `tract-onnx`, off by default, with a personal verifier trained from the person's
  takes, stored encrypted.

## Testing

- Few tests: the `SPEC.md` test plan's flows only. Rust flow tests in `src-tauri/tests/` (shared fakes in
  `tests/common/mod.rs`, one flow per file); UI tests with Vitest, jsdom only where needed, `mockIPC`. Never real
  Claude.
- Test MCP (`src-tauri/src/testing/`, RNF-07): 127.0.0.1, a new key per activation, off after 6 h, survives restarts.
  Test mode points every module at local fakes and pauses background sync; a run leaves nothing behind.
- The fakes follow the real MCPs' contracts (`testing/contracts.json`, refreshed by
  `scripts/mcp-contracts/refresh.mjs`); CI's `mcp-contracts` workflow fails when shelf drifts.
- Performance (`perf/`, RNF-01/02/03) runs on every PR and before a release is published. Soak
  (`src-tauri/tests/soak/`, `soak.yml`) runs when what runs all day changes. The model eval (`eval/`) is a script,
  never part of the tests.

## Build, CI and release

- Agents don't compile Rust locally; it compiles through the running `npm run tauri:dev -- --no-watch` (see
  `docs/flujo.md`). CI runs `npm test`, `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings` and
  `cargo test` on every PR, plus the release build and the performance check.
- CI and releases take a prebuilt static OpenSSL from `.github/actions/openssl`. The Rust cache key is `v3-rust`
  (bump the prefix when cached build output goes stale, as with the `/O2` fix).
- The version lives only in `src-tauri/Cargo.toml`. Release: `release.yml`, run by hand on `main`; it builds the GPU
  pack, creates the `v<version>` tag and a draft release, builds and signs the NSIS installer with updater
  artifacts, runs the performance check and only then publishes. It refuses a version already released.
- NSIS is the only package, per-user install. `src-tauri/installer/migration.nsh` turns off ActivityWatch, the
  TimeLog uploader and Meeting Transcriber once, on the first install.
