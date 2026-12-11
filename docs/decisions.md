# Decisions

The patterns the code follows, by area. Requirements (RF/RNF) are in `SPEC.md`; code rules (language, short code,
tests, i18n, tokens) are in `CLAUDE.md`. Each pattern is stated once here; when one changes, edit its line.

## Structure

- One Rust crate in `src-tauri/`. `core/` (use cases, no OS), `ports/` (traits, one file per concern), `adapters/`
  (implementations; OS code in `adapters/windows/<concern>.rs` behind `#[cfg(windows)]`), `modules/<app>/` (one per
  app), `commands/<area>.rs` (thin Tauri commands), `testing/` (test MCP and fakes).
- Ports use `async-trait` so they work as `dyn`. TimeLog's capture and selection ports are synchronous: they run on
  their own thread because UI Automation (COM) objects belong to the thread that made them.
- Pinned toolchains: `rust-toolchain.toml`, `.nvmrc`, `package-lock.json`. `.gitattributes` forces LF.
- Lists several changes extend (`COMMANDS` in `build.rs`, `generate_handler!` in `lib.rs`, `windows` crate features,
  Vite inputs) go one entry per line.
- Non-secret addresses live in `src-tauri/connections.json` (Supabase URL and publishable key, each app's base URL,
  Deepgram's). An app's MCP is `<base>/mcp`. Secrets only in the credential store (`SecretStore`, `keyring`).
- Logging goes through the `log` facade, never `eprintln!`. `logging::redact` masks bearer tokens, JWTs, long keys,
  digit runs and long quoted text as a guard, but the rule is to never log payloads, notes, transcripts or keys.

## Core and UI

- Every Tauri command lives in `commands/<area>.rs`, is listed in `build.rs` (`COMMANDS`) and `lib.rs`, and gets its
  `allow-<command>` in `capabilities/<area>.json`, which names the webviews that may call it (RNF-08). Main-window
  capabilities name the `main` webview, not the window, so embedded sites match none.
- The UI reaches Tauri only through `ui/api/<area>.ts`, with types copied by hand from Rust. Events are named by a
  constant (`modules-changed`, `inbox-changed`, …).
- Errors reach the UI as `{ code, detail }` (`serde(tag = "code", content = "detail")`); the UI translates
  `<area>.errors.<code>` with a generic fallback (`ui/api/errors.ts`). `PortError` is `unavailable`, `failed`,
  `sign_in_required` or `refused`.
- One HTML page per window (`index.html` main, `bar.html`, `meeting-prompt.html`, `tray-menu.html`), each with its own
  entry in `vite.config.ts`.
- i18n: `i18next` with one file per area, `ui/i18n/{es,en}/<area>.json`. Rust (tray, toasts) reads the same files:
  `build.rs` merges them and `i18n.rs` includes them. Card texts come from the module's file
  (`<module>.actions.<action>`, `<module>.fields.<field>`).
- A view starts from its last answer and reads again behind it (`ui/common/kept.ts`): answers are kept encrypted in
  the store's `view_cache` (512 KB per key) and in sessionStorage for F5, never in localStorage. Forgotten on
  sign-out, a range delete and a test run's end.

## Commands, cards and the outbox

- A command is `Command { id: Uuid, module, action, payload }`, named `module.action`. The `id` is the idempotency
  key end to end: the outbox, `_meta["nexus/commandId"]` on the MCP call, and the apps' own write tools.
- Each module declares a `ModuleSpec` (actions with JSON Schemas, rules, view, `enabled_by_default`, optional
  `check`) registered in `modules::registry()`. Schemas compile at start; an invalid one fails startup. `ModuleView`
  is `Web`, `Local` (studyAid), `Native` (Meetings) or `None` (Focus and Reminders: bar actions, never listed).
- A module's `check` runs after the schema on every card and on confirm (Nodex's secret detector, HomeFund's money
  model, Reminders' time in the past). Refusals are `CommandError::Refused { code, detail }` where `code` is an i18n
  key and `detail` never holds the value. Schema refusals mask the value.
- The interpreter returns `labels` beside the command: a JSON Pointer → display text map (an id's name, an amount's
  currency). Labels are display only: never validated or sent, but kept with the command for the History.
- Fields declare their card control in the schema as `"x-card"` (`money`, `options` with a read-only tool,
  `dateTime`, `secret`). The sidecar strips `x-*` keywords before Claude sees the schema.
- What blocks Save is decided in the core (`core::card_check`, command `card_problems`); the UI only asks and shows
  it, and parses typed amounts into cents.
- The outbox (`core/outbox.rs`) saves a confirmed command and sends it while the person waits. A failure marks it
  `failed` and the card keeps Retry with the same id; there is no hidden retry of user commands. App warnings are
  kept in `commands.warnings` and shown. `ModuleConnector::secret_fields` are dropped before saving, so a secret never
  reaches the History or an export.
- Background work no one waits on (TimeLog upload, meeting processing and its note, Gmail, study blocks) has its own
  retry loop and reports to `core/background.rs` (`BackgroundJobs`), which feeds the Sync view and "Retry now".
- One request flow for the bar and Home's ask field: `ui/bar/useRequest.ts` and `RequestBody`.

## Claude

- The sidecar (`sidecar/claude`, Agent SDK) speaks JSON lines over stdin/stdout. It uses the PC's installed Claude
  Code, never the SDK's bundled copy, with no built-in tools and no user settings. It is bundled with `esbuild` and
  shipped with Node as `externalBin`; both are added only by `tauri.sidecar.json`, so plain `cargo` commands don't
  need it.
- Separate process slots so nothing waits behind another: the bar (interpret), background extraction (meeting
  summaries), the meeting copilot and chat (Inbox review). Each starts on demand, keeps a warm spare Claude Code
  process, and stops after 5 minutes idle.
- The interpret reply is one structured output: one `anyOf` variant per action, plus `choices` and `answer`.
  An answer's text streams as `{ id, chunk }` lines; a command never streams. Esc sends `{ cancel: id }`.
- Claude never holds a write tool. For reads it gets Nexus's own read servers (`adapters/mcp/reads.rs`, 127.0.0.1, a
  random key per start), which list and run only tools the module declares as queries and the app marks read-only.
  App tokens stay in the core. The same servers carry `capture_screen` (RF-57) and `list_reminders`.
- Conversations (Inbox review) are kept by the core and sent whole each turn (`ports::chat::Chat`); a write is a
  batch Claude proposes, written by the core only after the person's yes to the batch last shown.
- The default bar model is chosen by the eval (`SPEC.md` › Model eval) and lives in `adapters/claude/mod.rs`
  (`DEFAULT_MODEL`). Summaries offer their own model list; the copilot uses the fastest model.

## Apps and the session

- One Supabase session (emailed one-time code, GoTrue REST) signs every app MCP, TimeLog's upload, the Gmail
  webhook and the embedded sites. It refreshes before expiry; a 401 refreshes once, a second is `SignInRequired`.
- Apps are reached over MCP (`rmcp` streamable HTTP, `adapters/mcp/`). A module declares
  `McpTools { actions: [(action, tool)], queries: [tool] }`; the validated payload is the tool's arguments. One MCP
  session per call, 20 s timeout. Network, 5xx and timeouts are `Unavailable`; tool errors `Failed`. A module that
  needs a small transform wraps `McpConnector` (`HomeFundConnector`, `NodexConnector`).
- Embedded sites are child webviews (`web-<module>`) over the content area, not iframes. They open signed in by
  writing the session as the site's `@supabase/ssr` cookie with an empty refresh token, so only Nexus rotates it.
  Site webviews only navigate to `https`.
- `testing/contracts.json` is shelf's `tools/list` for every tool Nexus calls, refreshed with
  `scripts/mcp-contracts/refresh.mjs <shelf>`. Rust tests check every action mirrors its tool's input; the
  `mcp-contracts` workflow fails when shelf no longer matches.

## HomeFund

- One action per kind of movement so the schema enforces the money model: `expense`, `income`, `transfer`
  (`record_movement`), `debt_payment`, `settle_payment`, `reminder` (`create_planned_payment`), `already_owed`
  (`create_person`). `modules/homefund/money.rs` also refuses wordings that break the model.
- Inbox decisions are commands with a deterministic id (`Uuid::new_v5(delivery, action)`), so Accept on a toast and
  in the view is one command. Edit opens the delivery as an `accept_delivery` card with a fresh id.
- Realtime is our own small Phoenix client (`adapters/supabase/realtime.rs`): one `postgres_changes` subscription to
  pending deliveries, heartbeat 25 s, backoff 5–60 s that resets after a socket that lasted a minute. A reconnect
  emits `inbox-changed` so the view reloads.
- Budgets, due payments and subscriptions are polled every 15 min from HomeFund's own reads; HomeFund does the
  detection, Nexus only compares and notifies once (`Notices`).
- Gmail: installed-app OAuth (`gmail.readonly`), one refresh token per account in the credential store. Every
  10 min each account is searched with HomeFund's bank-email query; each message is posted to HomeFund's email
  webhook with its `Message-ID` as `external_ref`, so one receipt in two mailboxes is one delivery. The client id and
  secret come from `NEXUS_GOOGLE_CLIENT_ID` / `_SECRET` at build time.

## Nodex and WordBook

- Nodex actions mirror its write tools: `note` → `write_note`, `journal` → `append_diary`, `edit` → `edit_note`,
  `save_secret`. `read_secret` is never offered (each read mails the person). A secret's missing note is created
  first under `Uuid::new_v5(command id, "write_note")`.
- `modules/nodex/privacy.rs` (ported from shelf) refuses secrets in a note's or journal's text; the refusal offers
  "Save as a secret".
- WordBook has one action, `save` → `save_word`. The selection for `Ctrl+Alt+W` is read with UI Automation's
  TextPattern, or a Ctrl+C into a snapshot-restored clipboard; the sentence is cut with Unicode sentence boundaries.
  The core hands the phrase to the bar with `bar::ask`.

## TimeLog

- The tracker samples every 5 s; away after 180 s without input; equal samples grow the open event; a silence over
  15 s is a gap. Events are stored encrypted (`activity`).
- Privacy rules (`modules/timelog/rules.rs`, ported from `timelog-sync`) run at capture and again when summarizing:
  private windows and excluded apps leave nothing, URLs lose credentials, query and fragment, terminal titles are
  dropped and Claude Code's become `Claude Code`.
- The browser-history fallback copies the history file to a temp folder and reads the copy, at most once a minute.
- The upload follows `timelog-sync`'s contract and device name (host name), per Bogotá day, capped and scaled to
  24 h. It runs at start, hourly, and 5 min after a failure. Days up to the install day (`migration.log`'s first
  line) are never uploaded, so the old uploader's fuller days aren't overwritten.

## Meetings

- Audio: per recording, `app` (the others: system loopback or a program's process loopback) and `mic`, mono 16-bit
  16 kHz in 60 s WAV chunks under `<app data>/meetings/<id>/`, header updated every ~100 ms so a cut loses at most
  that. Gaps over 200 ms are written as silence so channels stay aligned. `manifest.json` is the crash-safe state.
- Data: Meeting Transcriber's tables and FTS5 index in the encrypted store (`adapters/meeting_store/schema.sql`),
  same names and columns, ids uppercase and instants in MT's format, so MT rows copy over with plain SQL
  (`tools/mt-migration`). Behind the `MeetingStore` and `MeetingLibrary` ports.
- States: `Detected → Asking → Recording → Processing → Ready`, each holding only what exists in it.
- Detection every 3 s while Meetings is on: a known app's process tree with an active mic session; a browser only
  with a `Meet - …` window. The prompt times out after 30 s as "Not now".
- Processing: each channel whole in one Deepgram pre-recorded request (so voices keep one numbering), as FLAC
  (`flac.rs`), results cached beside the audio. Overlapping meetings are processed together for RF-29. Claude's
  extraction follows MT's instructions (`summary.rs`); a citation of a missing turn drops the item. Retries back off
  30 s to 30 min.
- Terminology corrections are applied when read, never written into turns.
- Live captions and copilot: one Deepgram streaming socket, both channels interleaved (`multichannel`), diarization
  on the others' channel only, endpointing 300 ms (100 ms with `multi`). Lines of the same voice within 3.5 s join.
  Deepgram streaming was measured far more accurate than local Whisper streaming on Spanish meetings, so it stays.
  The copilot makes one Claude call per candidate line, answering `SKIP` or the suggestion.
- The recording notification (`notification.rs`) shows only while the main window is minimized or closed.
- Meetings' own settings live behind the gear in the Meetings view (`ui/meetings/settingsLink.ts`); Meetings has its
  own scoped look, `.theme-meetings` in `tokens.css`.
- The local MCP (`adapters/mcp/local.rs`, 127.0.0.1:47615) needs `Authorization: Bearer <key>` (the `meetings-mcp-key`
  in the credential store) and refuses any request with `Origin` (`adapters/bearer.rs`, shared with the test MCP).

## studyAid

- Found through its shortcut script, started in WSL with its own scripts and opened through `/api/unlock`; stopped
  when its view is left for 10 min, when the window closes and when Nexus quits. A web Nexus didn't start is never
  given the key.
- Voice: only `web-studyaid` gets `studyaid_start_dictation` / `_stop_dictation`, exposed as `window.nexus.dictation`.
- Study sessions go to TimeLog's `log_block` through the outbox with `uuid_v5(study namespace, session id)`. Goals
  are read only while studyAid runs and the last reading is kept in the store.

## Focus mode and reminders

- Focus looks at processes every 1.5 s while on (Toolhelp snapshot, path only for new pids). Websites are blocked
  with a PAC script on 127.0.0.1 set through WinInet's per-user proxy, because a per-user install can't write browser
  policies or the hosts file. Nexus never replaces the person's own proxy and clears only its own.
- Reminders are a module whose actions go through the card and outbox; the command id is the reminder's id. One timer
  sleeps until the next due one, capped at 30 s so a sleep/wake recomputes. A reminder is shown, then marked rung.

## Voice

- Dictation: `SpeechToText` port, whisper-rs on the CPU. Ctrl+Space is registered only while the bar has focus.
  Language is Spanish or English: transcribe in one, ask Whisper which is likelier, redo only if it's the other.
  Models are `q8_0` files from Hugging Face, checked by size and SHA-256, loaded on use and released 60 s after.
  A transcription that takes over 30 s ends with an error.
- `.cargo/config.toml` sets CMake's MSVC Release flags (whisper.cpp ran unoptimized without them) and
  `GGML_NATIVE=OFF` (code that runs on any AVX2 CPU).
- GPU pack: `whisper-server` built with Vulkan in CI (`whisper-vulkan.yml`), its SHA-256 and size embedded at build
  time (`NEXUS_WHISPER_VULKAN_SHA256` / `_SIZE`), run inside a kill-on-close Job Object. Any failure falls back to the
  CPU for the session.
- Hey Nexus: openWakeWord's pipeline on `tract-onnx` (`src-tauri/src/wake/`), models under `resources/wake/`. The
  personal verifier is a logistic regression on the embeddings, examples kept encrypted. Training prompts are one
  data file, `resources/wake/prompts.json`.

## Notifications

- Every notification goes through the `Notifier` port. In front of the Windows toast adapter: `GatedNotifier`
  (kinds switched off and the tray's mute, `core::notifications::KINDS`), then `HeldNotifier` (held while a meeting
  records). A new kind is one line in `KINDS` plus its label.
- Background conditions are notified once per kind through `core::notices::Notices`, remembered in the store so a
  restart never repeats them. Toast buttons come back as the `notification-action` event, by prefix.

## Settings and storage

- Settings are a typed struct in `<app config>/settings.json` (`serde(default)`), written through a temp file and
  rename; each change has its own command. Nothing secret in it. Start with Windows lives only in the Run key.
- Local store: SQLCipher (`rusqlite`, vendored static OpenSSL) with append-only migrations in `adapters/store.rs`.
  The key is 32 random bytes in the credential store (`store-key`). If the store can't open, Nexus doesn't start.
- Rules files ship in `rules/<module>/` (embedded) and are copied once to `<app config>/rules/`, which is what Claude
  reads; Settings edits that copy and can restore the default.
- A range export or delete (RF-42) covers commands, meetings and TimeLog activity in one transaction
  (`adapters/data_range.rs`), then `VACUUM`.
- Theme is applied by the core with `AppHandle::set_theme`, so every webview's `prefers-color-scheme` follows it and
  `tokens.css` keeps one media query.

## Windows and look

- The bar window is created hidden at start and only shown or hidden (RNF-01). The main window is created when
  opened and destroyed when closed (RNF-02). Start with Windows passes `--autostart` and stays in the tray.
- F6 and Ctrl+B inside a website are taken from WebView2's `AcceleratorKeyPressed`, so no site keeps the keyboard.
- App zoom uses WebView2's zoom keys, turned into 10 % steps and saved per app. Site bounds go to the core in
  physical pixels.
- Icons are `@fluentui/svg-icons` imported `?raw`, sized and colored by tokens. Fonts are bundled (OFL).
- `ui/theme/tokens.test.ts` checks AA contrast for the token pairs in both themes and in Meetings' scope.
- No hex, `px` or `rem` outside `tokens.css`, except the visually-hidden `1px` pattern and `@media`/`@container`
  queries, where `var()` can't go.

## UI controls

- UI text names things; empty states are one direct line (`CLAUDE.md`).
- Shared controls in `ui/common`: `Picker` (never a native select), `Switch` (on/off), `RadioGroup` (2–5 choices),
  `.check` for tick lists, `ShortcutRecorder` for shortcuts, `Tree`/`TreePicker` for folders and labels, `Button`.
- Long lists and transcripts render through `@tanstack/react-virtual`. Markdown renders with `react-markdown`, raw
  HTML skipped; links open through `open_link` (`http`, `https`, `mailto` only).

## Testing and test mode

- Rust flow tests live in `src-tauri/tests/`, one flow per file, sharing fakes in `tests/common/mod.rs`. UI tests run
  in jsdom only where needed, with `mockIPC`.
- Test mode switches URLs, not code: `McpServers::use_fakes` points every module, Claude's read servers and TimeLog's
  upload at the fakes (`testing/fakes`, answering from `fixtures.json` in the real shapes). A module with no fake
  fails rather than reaching a real app.
- While the test MCP runs, background sync is paused behind a lock, only the run's own recordings are processed, and
  everything the run saved (commands, meetings, reminders, Inbox notes, view cache) is deleted when it ends and on
  the next start. The meeting copilot uses a canned fake, never real Claude.
- The test MCP's activation (key, port, scenario, expiry) is kept only in the credential store, so it survives an
  update; the tools touch only Nexus's own windows.
- Performance is its own crate, `perf/`, run against a release build; the soak (`src-tauri/tests/soak/`) simulates
  an 8-hour day and fails on growth.

## Build, release and updates

- NSIS is the only package, per-user install. Its hook `src-tauri/installer/migration.nsh` runs once on the first
  install: stops ActivityWatch, its uploader and Meeting Transcriber and turns off their autostart, writing
  `migration.log`. Nothing is uninstalled.
- The version lives only in `src-tauri/Cargo.toml`.
- CI and releases build OpenSSL once and cache it (`.github/actions/openssl`).
- Updates: `tauri-plugin-updater` reads `latest.json` from the latest GitHub Release, checked 30 s after start and
  every 6 h, installed quietly (NSIS `/S`) and reopened; a recording delays it. Nexus also refuses an installer URL
  that isn't GitHub over https and a signature without the signed version (`src-tauri/tests/updater.rs`).
