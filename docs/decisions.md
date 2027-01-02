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
- The sidecar's stderr is only counted and classified (`adapters/claude/stderr.rs`), except its own `nexus-log: `
  lines (`sidecar/claude/src/run-log.ts`): per run, the MCP servers with their status, the MCP tools Claude Code
  sees, each tool it calls and how the run ended, names only. The screen frame (RF-57) logs held, handed over,
  refused and dropped with the reason, never the image. Each PC tool call (RF-71 to RF-73) logs its tool and
  outcome (`pc: open candidates`), and each PC card its action and outcome, never a name, title or text.
- Code that isn't async waits for async through `adapters::wait`, never `block_on`, which clippy refuses: on a thread of the
  runtime, where a synchronous command runs, it panics, and a panic closes Nexus.

## Modules and commands

- A module declares a `ModuleSpec` in `modules/<app>/` (id, actions with their JSON Schema, rules, view,
  `enabled_by_default`, optional `check`) and is registered in `modules::registry()`. HomeFund, Nodex, TimeLog and
  WordBook start on; Meetings and studyAid start off. `ModuleView::None`/`Hidden` (Focus, Reminders, PC) keep a
  module out of the sidebar and the Apps switches. A module whose card is done on this PC (Focus, Reminders, PC,
  Meetings' recording from the bar) has a plain `ModuleConnector` that acts locally.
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
- No command runs on the main thread: a sync command is `#[tauri::command(async)]` (Tauri's thread pool), an
  `async fn` stays as is. The main thread only draws and pumps messages, so nothing a command waits for can freeze
  the window.
- A lock is never held across a call that waits for another thread (a tray or window call from off the main thread,
  a channel, a join) or for Windows (COM, audio devices, the network): copy what is needed, let the lock go, then
  call. Holding the tray's badges across `set_tooltip` hung the window mid-recording.
- What Windows can announce is listened to, not polled: the default audio devices come from
  `IMMNotificationClient` (`adapters/windows/audio_defaults.rs`).
- The UI reaches Tauri only through `ui/api/<area>.ts` (types copied by hand from Rust); window operations through
  `core:window:allow-*` in the same files. Events are named by constants.
- Every command error is `{ code, detail }` (`serde(tag = "code", content = "detail")`); the UI reads it with
  `errorCode` (`ui/api/errors.ts`) and translates `<area>.errors.<code>`. No Rust text reaches the screen.
- Rules live in the core, the UI only displays: e.g. what keeps a card from saving is `core::card_check`, answered by
  `card_problems`.

## Commands, outbox and background work

- The bar's flow (`ui/bar/useRequest.ts`, shared by the floating bar and Home's ask field): phrase (and optionally one
  image or PDF, and one long pasted text, both from `ui/common/useAttachment.ts`) → `interpret` → card → `confirm`.
  The pasted text travels as its own `pasted` argument and the core appends it to the phrase as a delimited block
  with numbered lines (`core::pasted`); the phrase limit applies only to what is typed. A correction of a card that
  came with a pasted text sends it again. Questions stream their answer; Esc cancels (`cancel_interpret`). While
  Claude thinks, the line switches every 30 s between "Thinking…" and "This is taking a little longer…".
- Text quoted from the pasted text is never re-written by Claude: a field given as `body_lines` (line ranges,
  1-based, inclusive) is copied word for word into `body` by `core::pasted::resolve` in `propose`, before the schema,
  the module's check and the card; a bad range is refused (`bar.errors.pasted_lines`, `bar.errors.no_pasted`).
  `body_lines` never reaches the card, the History or the app (Nodex's `note` and each note of `notes`).
- Cards: `Draft { command, labels }`; labels (JSON Pointer → display name or currency) are display only, never
  validated or sent; History keeps them. A field's display is declared in its schema as `"x-card"` (`money`,
  `options`, `secret`, `dateTime`, `batch`). Values the app wouldn't take stay on the card with their reason.
- One card for several writes (RF-70, Nodex's `notes`): one action whose payload is a list (`x-card` `batch`, each
  item folded with a ✕), never several cards. On Enter the connector's `parts` splits it and `Outbox::confirm_card`
  sends one command per item, each its own History row with an id derived from the card's and the item's name: the
  first alone (so a folder they share is created once), the rest up to 4 at a time; a part that fails doesn't stop
  the rest, refusals are reported in the card's order, and a Retry skips the parts already sent.
- The outbox (`core/outbox.rs`) saves and sends only while the person waits: `confirm` upserts the command, sends it
  once, marks any error `failed` and returns it; the card stays with Retry/Cancel or the app's reason. Nothing typed
  is queued; with Claude unavailable the phrase stays in the input.
- Background jobs (TimeLog upload, Gmail, meeting processing and notes, study blocks, backup, studyAid's pending work) keep
  their own retry loops and report to `core/background.rs` (`BackgroundJobs`), shown in the Sync view. The gate is held for a
  try, never for a job that lasts. studyAid's server starts its own pending work: that job only says whether it is asked.
- Background notifications go through `core::notices::Notices` (once per kind, remembered in the `notified` table).
  Every notification carries a kind from `core::notifications::KINDS`; `GatedNotifier` applies the switches and the
  tray's mute, `HeldNotifier` holds everything while a meeting records. The chain is `HeldNotifier` → `GatedNotifier`
  → `OtherScreenNotifier` → the toast: during a fullscreen game on the main screen or a recording, with a second
  screen, `other_screen.rs` shows the notification in its own `notice-<n>` window there instead (RF-69), and then
  `HeldNotifier` lets it through.

## Claude

- Nexus uses the person's Claude Code subscription through the Agent SDK sidecar (`sidecar/claude`, esbuild bundle +
  `nexus-node`), merged only by `npm run tauri:dev` / `tauri:build` (`src-tauri/tauri.sidecar.json`). JSON lines over
  stdin/stdout; separate process slots for the bar, extraction, the meetings copilot, chat and Claude Code itself;
  stopped after 5 min idle, with a warm spare.
- studyAid's agents run in a bundle and a process of their own (`sidecar/claude/src/studyaid/`, `dist/studyaid.mjs`): a
  line per task, several at once, with the server's tools, files and session through the core's proxy.
  `adapters/claude/runner.rs` runs that process: a task always ends with a result, also when the process dies, and
  studyAid's server is who reads it. The slots above answer one request at a time; this one never waits. A session
  that stays on this PC is of one flow, whose end deletes it; what was left behind goes at a later start of the process. It
  also says whose Claude this is (`whose`, `claude auth status`), as a hash: the email never leaves the sidecar.
- `adapters/studyaid/proxy.rs` is that proxy, on 127.0.0.1 with a key of its own: bytes as they come, no limit of time (Claude
  Code has its own), the student's token put on the way, and only the tools, the SDK sessions and the pictures.
- Models are Claude Code's aliases (`haiku`, `sonnet`, `opus`, `fable`), never versions written by hand, which went
  stale: `adapters/claude/code.rs` has the families and reads what each means today from the SDK's `supportedModels()`,
  which spends nothing. Defaults: `DEFAULT_MODEL` and `EXTRACT_MODEL` (`opus`), `COPILOT_MODEL` (`haiku`). The eval checks
  a new version after it arrives instead of choosing it before. Every model picker is `ui/settings/ClaudeModel.tsx`.
- Claude Code updates itself only while it is open in a terminal, not when the SDK runs it, so a PC that uses it only
  through Nexus stays behind: `claude_code.rs` runs `claude update` through the sidecar, in a fifth slot.
- Claude never holds app tokens or write tools. Nexus serves each module's read tools on 127.0.0.1
  (`adapters/mcp/reads.rs`, a random key per start): a tool is offered only if its connector declares it a query and
  the app marks it read-only. Writes are always a card (or a review batch the person accepts) through the outbox.
- The PC and Nexus's own views (RF-71 to RF-73) are one more local server, `pc` (`adapters/mcp/pc.rs`), offered with
  every phrase like the screen's: what is harmless and undoable happens at once (open, minimize/maximize/restore/move a
  window, media, the clipboard, opening a view); what needs the person's yes is the `pc` module's card (close a window,
  lock, sleep, type into another app) and Meetings' `start_recording`/`stop_recording`. The Windows side is the
  `Computer` port (`ports/pc.rs`, `adapters/windows/{pc,launcher,window_control}.rs`), with `testing::pc::FakeComputer`
  in tests and while the test MCP is on. "The window in front" is the one remembered when the bar shows.
- RF-74: the sidecar sends each tool Claude calls for a bar phrase as a `step` line; the core emits it as
  `claude-step` and the thinking line names it from `bar.steps.*` (`ui/bar/steps.ts`). Only tool names reach it, plus
  what `open` opens; nothing of it is logged.
- The sidecar drops `x-*` keywords from schemas before handing them to Claude Code.
- A bar request is given 90 s (`REPLY_TIMEOUT`); one with a pasted text (its `<pasted>` block in the phrase) 5 min
  (`PASTED_TIMEOUT`). Past that, Claude counts as unavailable and the bar keeps the phrase and the attachments.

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
- studyAid's unsent work (RF-34) is in `studyaid_files`, `studyaid_texts` and `studyaid_time`, by the account's id: an edit is
  answered once it is there, a large file's as a change over its whole text. Signing out keeps it for that account, which
  sends it when it is back; it is never shown or sent for another. The test run's goes with the run.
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
  signature without its version, or with another version, is refused (`tests/flows/updater.rs`). When one installs
  by itself is one question in one place, `can_close` (`updater.rs`), asked every 5 s while one is here: Nexus is in the
  tray, nothing is under way and nobody is using studyAid, here or on a phone. No idle time, no reasons with waits of their own.
- A start looks for an update while the rest gets ready, and the window waits for the answer. studyAid's pending work and
  Claude Code's update wait for `updater::settled`, so that they are not what an update would cut: until then the worker asks
  for nothing, which the server takes for a blip.
- The installer runs in passive mode, with its progress in sight, as nothing of Nexus is there meanwhile; from the tray it
  gets `/S` and shows nothing. Where the new version opens goes in its arguments: the last one says (`stays_in_tray`).
- CSP for Nexus's pages: scripts only from `'self'`, no whole schemes, no `*`.
- Websites (`web-<module>` child webviews) stay only on their own https origin (or the Supabase project's). Anything
  else opens in the default browser (http, https, mailto only). None has a capability
  (`tests/flows/webview_capabilities.rs`).
- A new tab from a website never makes a popup: another app's own address loads in place.
- studyAid's token goes only to the address its `Backend` was built with (`Address`, made by `api` and `mcp`), never through a
  redirect. That address is not in the repo: `NEXUS_STUDYAID_URL`, given to the build, https only in a release. What it answers
  is never logged. Its sounds and pictures come through `studyaid-media://`, which only Nexus's own page may ask.
- Local servers (meetings/reminders MCP on 47615, read servers, test MCP) bind 127.0.0.1, need
  `Authorization: Bearer <key>` (`adapters/bearer.rs`, constant-time) and refuse any request with `Origin`.

## Windows and shell

- One HTML page per window (`index.html` → `main`, `bar.html` → `bar`, `meeting-prompt.html`, `notice.html` →
  `notice-<n>`, `studyaid-draw.html` → `studyaid-draw`), each listed in `vite.config.ts`.
- `bar` is created hidden at start and only shown/hidden; after Enter it is a working card that a stray click
  doesn't cancel. `main` is created when opened and destroyed when closed (nothing at rest, RNF-02).
  `meeting-prompt` exists only while it has something to show and never takes the focus.
- A picture of a page that must not show is asked of its webview (`adapters/windows/webview_picture.rs`): WebView2 draws a
  hidden window's page for it, however tall. `PrintWindow` (`desktop::screenshot`) needs the window on screen.
- Watching other apps' windows without polling: one shell hook (`adapters/windows/shell_hook.rs`, a hidden window on
  its own thread) and checks on the window it names; the Slack notice (RF-68) is the first.
- Sidebar (`ui/window/entries.ts`): Home, Inbox, History, Sync, then the enabled apps, Settings at the foot;
  Ctrl+B toggles full ↔ rail. Native views are one centered column (`--page-max-width`). F6 moves between the
  sidebar and the content, also out of a website.
- Settings tabs: General, Account, Apps, Claude, Voice, Focus, System. Meetings' own settings live behind the gear in
  the Meetings view (General, Transcription, Summaries, People and labels, Storage).
- Home: one column of full-width cards in a fixed order: Recording (only while recording), Inbox, Reminders,
  Daybook. Each card is `.panel` + `.panel-header` + `.item` rows or one `.view-message`.
- App zoom: 10 % steps (50–200 %) per app, kept in `settings.json`; only the websites' webviews get
  `zoom_hotkeys_enabled(true)`. Every Nexus window keeps WebView2's zoom off (Tauri's default, explicit on
  `main`), so Nexus's own UI never zooms, but studyAid: `ui/studyaid/zoom.ts` zooms the main webview while it is on
  screen, since CSS `zoom` misplaces the editors' pointer, and the sidebar undoes it.
- `ui/window/WebBar.tsx` is the one line above a website: its zoom with Reset; at 100 % it renders nothing. Every
  command it sends needs its `allow-*` in `capabilities/window.json`.
- A native view is unmounted when another entry is chosen, except those of `keptViews` (`ui/window/entries.ts`,
  studyAid): mounted at their first opening, then only hidden with React's `<Activity>`.
- A shortcut on `window` leaves alone a key press a field already used (`event.defaultPrevented`): Ctrl+B is also bold.
- The opener plugin runs with `open_js_links_on_click(false)`: its link script would catch every `target="_blank"`
  click in every webview and send it to a command no website may call. A website's new tab goes through its
  webview's new-window handler; Nexus's own UI opens links through its commands.
- Quitting is held in one place (`quit.rs`): it asks while a submission or a close of studyAid's runs, then waits 10 s at
  most for a command being sent and for studyAid's files. An update's restart can't be held: it waits before installing.

## UI controls

Every control comes from `ui/common`; never a native or one-off control. A fix to a control is made in its shared
component and reaches every instance.

| Need | Use |
| --- | --- |
| Button (with busy state) | `Button` (`Spinner`, `Saving`); a view's look by class: `.button` with `-primary`, `-ghost`, `-danger`, `-small`, `-icon`, also on a link; `aria-pressed` or `aria-expanded` show it on |
| Icon | `Icon` with a `@fluentui/svg-icons` `?raw` import |
| Drop-down, long list of choices | `Picker` (never `<select>`) |
| Actions of a row or a view | `Menu`, the "⋯" button; Meetings still has its own `MoreMenu` |
| On/off setting | `Switch` (name left, toggle right, the row toggles; never a checkbox) |
| One of 2–5 choices | `RadioGroup` (`inline` on a line; a choice may be several lines, and marked right or wrong) |
| Ticking items in a list | native checkbox with the `.check` class |
| Text | `TextField` (one line), `TextBox` (several); `fit` as wide as the answer, `grow` as tall as the text |
| Number | `NumberField` (never `type="number"`): empty is `null`, not a number it takes is `NaN` |
| Place along a length | `Slider` |
| Date | `DateField` (own text box in the UI language's order + `Calendar`) |
| Date and time | `DateTimeField` |
| Show more | `Disclosure` (never a bare `<details>`) |
| Tabs | `Tabs` with a `TabPanel` each (`keep` leaves it mounted); `look="segmented"` for views of one thing |
| Panes the person sizes | `SplitPanes` |
| Tool beside the work | `FloatingCard`; it stays in the nearest positioned box |
| Status, type or count beside a name | `.chip` with `-ok`, `-wait`, `-fail`, `-neutral`, `-outline`, `-accent`, `-count` |
| Copy to clipboard | `Copy`, or `useCopy` where the copy isn't a button |
| Download with progress | `DownloadProgress` (percent and Cancel) |
| Something said aloud in studyAid | `Take` (`ui/studyaid/voice`): three tries at most, never «wrong» and never locked; `Dictated` only for typing by voice |
| Folder or label tree | `Tree`, `TreePicker` |
| Code to read or write, with its files, definitions and notes under lines | `CodeEditor` (`ui/common/code`, Monaco) |
| Drawing | `Canvas` (`ui/common/canvas`, Excalidraw) |
| Formula | `FormulaField` (`ui/common/formula`, MathLive) |
| Block wider than its column (code, a table) | `Wide` (`ui/markdown`): it scrolls, by keyboard too |
| Image or PDF attached to a phrase | `AttachmentTile` (`useAttachment`) |
| Keyboard shortcut | `ShortcutRecorder` |
| Dialog | `Dialog`, open while it is mounted (`title`, `description`, `size`, `actions`, `onClose`) |
| Question before an action | `useConfirm` (`ask`, `dialog`); a plain yes or no beside its button: `Discard` |
| What could not be read | `LoadError`, with Try again |
| Loading | `Skeleton` (only past 150 ms and only when nothing was kept) |

- No `<select>`, `type="date"`, `type="time"`, `type="datetime-local"` or native radio/checkbox look anywhere: they
  follow Windows' theme and locale, not the app's.
- What opens over the page is in the browser's top layer: a dialog, and a Picker's list or a menu through `usePopup`,
  placed by `.popup` beside its control, up or down as it fits. Never a portal: written where it opens, it keeps its
  view's theme and language. The calendar and a floating card stack with `--z-popover` over `--z-card`. In the bar a
  Picker's list opens in the flow (`.bar .picker-list`), since the window is only as tall as its content.
- Esc closes the top one only: whoever uses it prevents its default and stops it there.
- Tests that open a dialog call `standInForLayers()` first: jsdom has none.
- The bar's window is as tall as its content up to 60 % of the work area (`fitBarTo`); past it only `.bar-body`
  scrolls, and `.bar` never outgrows the window, so nothing renders outside its background.
- Long lists and transcripts render through `@tanstack/react-virtual`. Markdown through `ui/markdown/Markdown.tsx`
  (react-markdown, no raw HTML); links open in the default browser through `open_link`. What is read at length (tables,
  maths, code in colours, diagrams) through `RichMarkdown`, whose only raw HTML is a drawing (`<svg>`), cleaned tag by tag
  (`ui/markdown/svg.ts`).

## UI text

- No text written in a component: everything is in `ui/i18n/{es,en}/<area>.json` (keys `<area>.*`). Vitest compares
  the keys of both languages. Rust reads the same files for the tray and notifications. Module texts:
  `<module>.name`, `<module>.actions.<action>`, `<module>.fields.<field>`.
- Text names things, it never describes them. Titles are names ("Inbox", "Decisions", "Storage"), never a sentence
  about what the screen holds.
- No explanatory line under a title, a switch or a field; no hint lines on cards ("Press a number", "Ctrl+Enter
  saves"). The one exception: the way into studyAid's community (`people/Enter.tsx`) says what the others will see.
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

## studyAid

- `modules/studyaid/runtime.rs` says whether there is a server to talk to: the module on, the terms accepted and a session. When
  it changes, all that was with the last one ends (its work, streams, a recording, the voices' downloads), and what runs all day
  waits on `runtime::watch`. Signing out also deletes what was read, heard and said of that account; its unsent work stays.
  Deleting their data (`runtime::delete_data`) takes the unsent work too.
- What the student writes (`saves.rs`, `unsent.rs`, `drafts.rs`): one request at a time per file, made over the version it was
  opened at. One the server refuses is told and kept, never tried again by itself, until it is edited or discarded, which asks
  the server nothing; one another PC also saved waits for the student to choose.
- `ui/studyaid/` is its view, built on what no other view of Nexus uses: TanStack Query (`data/`), React Router in
  memory (`routes.tsx`, the one table of its screens) and studyAid's own package. All of it, and each heavy library
  (Monaco, Mermaid, KaTeX, MathLive, mathjs, Excalidraw), loads with the view that needs it: nothing in the first load
  imports from `ui/studyaid/`, nor `ui/api/studyaid.ts`.
- `studyaid-client` (`vendor/`, refreshed with `scripts/studyaid-client.mjs`) is the server's contract: the API's types,
  the flows and the texts in five languages. Nothing of it is copied by hand. A module with zod schemas is imported
  with `import type` unless its schemas are used.
- Hidden, a screen's effects are undone and run again when it is back, so no timer, shortcut or listener goes on, and
  whatever an effect builds it must be able to build again (an editor, from its model). What must go on while hidden
  (news, the link) is in `data/live.tsx`, above the `<Activity>`.
- Its screens speak to a platform (`ui/studyaid/platform.ts`), which has two: Nexus's core (`ui/api/studyaid*.ts`, given by
  `StudyAidView.tsx`) and the browser (`ui/web/studyaid.ts`, given by `ui/web/StudyAidPage.tsx`). Each entry gives its own once,
  and no screen asks which it is: what one does not have is absent in it (`openSettings`, `breaks`), and what depends on the
  device is asked of the device (its width, `pointer: coarse`). What is the same in both is written once above it, in
  `ui/studyaid/data/`. What only a window has (zoom, its bar, the test MCP, the journey of views) is in `StudyAidView.tsx`.
- `data/server.ts` is the way to the server: `url` builds every address, encoding each value and keeping the shape the
  journey logs. A failure is an `ApiError`: `message` is for the student (the server answers in their language, so it is shown
  as it comes) and only `code` is logged. A platform rejects with `{ code, detail }`, the same codes in both.
- Whether anything can be asked now is one question, `useConnected` (`data/connection.tsx`): Nexus, a computer itself, always
  can; the web needs one of the student's there whose Claude works. What records, answers or asks goes inside `Asks`, which
  turns every control in it off; and the web's `server` sends nothing that changes something meanwhile, but for what
  `data/client.ts` marks `always`.
- Nexus is two things to studyAid's server, which know nothing of each other. As a **computer** it takes work
  (`modules/studyaid/worker.rs`): one question always open, each item fetched by its id, done by the module that does it,
  which does not know who asks, and its result returned until the server has it. As a **screen** it starts, follows and stops
  flows (`ui/studyaid/data/flows.ts`), whichever computer does them: the core knows none but by the name of those that
  depend on this PC, which the server says (`cut_by_quitting`, and what an update waits for).
- The computer's id is the installation's (`studyaid.computer`), the same at every start: it is with the secrets and not in
  `settings.json` nor in the store, which a backup takes to another PC, and two with one id would cut each other's work.
  In a copied Windows two have it: the server answers only its newest question, and the one refused (409) takes a new one.
  Quitting says goodbye, and a Nexus that starts again has nothing in hand: either way what it had is given up at once.
- What needs an agent is a flow: `useFlow` where a screen shows it (it finds the one that runs, from any PC), `flowValue`
  where only its answer matters. One that waits for a computer that does not answer says so in one line above every screen
  (`Unanswered`).
- The link (`modules/studyaid/news.rs`) is down only when the server does not answer. Its news alone failing leaves it up,
  with `news` false, and it tries again; meanwhile what shows is asked for every 15 s, and when they come back everything is
  asked again, as after a cut.
- What an agent looks at before the student (`preview_blocks`, `save_logos`) is drawn by `ui/studyaid/draw/` with the
  screens' own components, in a window that never shows (`modules/studyaid/draw.rs`): the page loads anew for each, one at a
  time, and the window closes after 2 min. What the agent wrote may hold anything: a logo is only ever an `<img>`.
- What another student shows (`people/Art.tsx`: avatar, banner, a path's logo) is checked with the server's own rules and is
  only ever an `<img>`; one that does not pass is not drawn. An image of theirs is always drawn again before it is sent
  (`people/cropImage.ts`), which drops where it was taken.
- A chat with an agent (the tutor, the course designer) is made of `ui/studyaid/chat/`: `useTurn` follows the turn that
  runs, whoever started it, and `ChatLog`, `Bubble`, `LiveReply`, `Composer` and `QuoteChips` draw it. What is typed is
  the screen's, kept with `useKept`, and leaves the box only once the server has it.
- A run of the tests or a command belongs to the window (`exercise/tests/runs.ts`): a screen hidden or left finds it as it
  is. What it prints is drawn ten times a second at most, and the server is asked to stop it.
- A file of an exercise replaces what an editor has only when its `version` changes, never by comparing texts.
- What each of the server's news does is declared in `ui/studyaid/lib/notifications.ts` (toast, sound) and `data/live.tsx`
  (what it refreshes). `notifications/NewsAlerts` says it, above the `<Activity>`: the sound at once, the toast when
  studyAid shows. No Windows notification.
- The end of a break is the core's to say (`modules/studyaid/rest.rs`, a capybara in a `notice-<n>` window cut to its
  outline): the page tells it the break, the line in the student's language and whether studyAid is on screen. It is no
  notification and passes none of their gates: `refused` has every reason not to show, what can't be told counts as one, and
  one refused is never kept for later.
- Language: the student's, in an i18next instance of its own (`ui/studyaid/i18n`), never Nexus's; outside a component
  import that one, not `i18next`. Its default namespace has Nexus's shared controls and the module's frame: `common`
  and `studyaid.view` from `ui/i18n` in Spanish and English, `ui/studyaid/i18n/{fr,it,ru}.json` for the rest.
- One line of Settings › Apps explains, unlike «UI text» asks: that studyAid spends the person's Claude with nobody asking.
- Its texts teach: they may explain, unlike «UI text» asks; titles, settings and buttons follow it.
- Look: `.theme-studyaid` in `tokens.css` (green accent, highlight, six track colours) and
  the named animations of `ui/studyaid/motion.css`. A page is a `.view` with its `h1`, whose column and size are set once
  in `studyaid.css`; the roadmap, the manual and the exercise fill the module instead.
- What went wrong is said in one of three ways: `LoadError` where something could not be read, `ActionError` beside what
  was pressed (its mutation has `meta.inlineError`), and a toast for any other action. Toasts stay in the module's box, at
  its left: the right has the tutor's box and what runs the tests. On a phone, at the top: all that is touched is at the foot.
- The student's text boxes are also inside the code editor (a comment under a line): whoever asks where they are uses
  `inEditor` (`ui/common/code`), never `.monaco-editor` alone.
- A capybara goes only where the screen is empty or the student waits; it is understood without an explanation; it never
  pushes what they were going to read. The rest of them are the break's, a different one each time (`rest/breakScene.ts`).
- The capybara is `<Capybara scene=…>` (`ui/studyaid/capybara/`, whose `scenes.ts` says how to add one): a rig all its scenes
  share and each scene apart, loaded when it shows. One moves at a time (`turn.ts`), and none while it is hidden or has ended.
  A scene is plain JavaScript, checked by `Capybara.test.tsx`, with the colours of its own things in it, like a logo's: the
  animal and the water take the theme's, which the light of the hour (`daylight`) changes behind it. What a scene tells of is
  news once (`useUnseen`). Where each goes is checked by `places.test.tsx`.
  What studying earned is news only on the PC that closed its exercise (`useEarned`). On the home, besides those studying now, there is one, in the first
  place of the order in `home/useCapybara.ts` that has something to tell. The header's logo (`LivingLogo`) moves only when
  nothing else does, and asks for no frame between two blinks.
- Every link in it goes through `followLink` (`Layout.tsx`): studyAid's own addresses to its router, the web's to the
  browser. One written in the code is no link of the page: the editor opens it as the platform does (`common/code/links.ts`).
- The activity log listens to the module's element, only while it shows, and keeps the length of what is copied or
  pasted, never the text.
- A page whose student writes in the language they study has one keyboard for all its boxes (`keyboard/useKeyboard`: its
  `button` in the header, its `card` anywhere); a box says how it is typed with `typingProps`. It takes physical keys only
  of studyAid's own boxes, while the view shows and no composition is open.
- A word looked up in an exercise is asked for once (`exercise/word/Word.tsx`: a query never stale), never again by a
  render, a hidden screen that is back or a reconnection.
- The manual (`manual/Manual`) is one component, for its page and for a card beside an exercise. `opening` says which link
  was followed: a new one goes to its section, the same one comes back to where it was left. It counts no time: the
  exercise's screen counts all that is used in it.
- Whoever takes what the student says uses `voice/`: `DictatedBox` for their own words, `useChatDictation` in a chat's box,
  `Take` for an answer in the language they study, whose recording the server keeps, `useMicrophone` for anything
  else. The microphone is one: opened for another box, it first gives the last one its words. Leaving a screen, typing or an
  error never drops what was said. It is open only where its Stop button can be pressed: once its box takes no answer (`off`),
  no computer is there or its tab is hidden, it stops and keeps. The screen stays on while it listens (`useAwake`).
- What studyAid plays goes through `voice/sound.ts`, one thing at a time and nothing while it records: the app's voice, and
  Windows' own when that one can't say it.
- A sound's figure is the server's drawing, shown as an `<img>` (`common/SoundFigure.tsx`); the agents' preview page may ask
  only `studyaid_sound`.
- What the student is writing and has not sent is kept with `useKept`, under a key a finished draft empties, never only in
  its component.

## Voice

- Dictation: whisper-rs on the CPU with 8-bit `q8_0` models (`small` by default) in `<app data>/whisper/`. Spanish first,
  English only if Whisper says so.
- What is heavy (a Whisper model, the GPU pack's server, a Piper voice, Qwen's server) is held by an
  `adapters/resident.rs`: loaded on use, one at a time, released after 60 s (Qwen's, after 10 minutes).
- Every large file (models, voices, the GPU pack) comes through `adapters/download.rs`: a `.part` file that takes its name
  only once its size and SHA-256 match, cancellable. A download has a state of its own and holds nothing back: dictation
  and "Hey Nexus" go on meanwhile. A chosen model whose download was cut starts again with Nexus when no model is here.
- Nothing may assume that `small` is here: `Dictation::bar_model` and `cpu_model` say which model to use.
- Whether to ask which model to install is the core's to say (`dictation::asks_for_model`): a new Nexus is one whose first
  accepted terms were version 3 or later (`Consent::first`). `whisper_retry` says when a chosen model that isn't here may be
  downloaded without being asked for.
- One recording at a time in all of Nexus: `dictation::recorder::Microphone` gives it out, and the wake word waits.
- The encoder's window is a multiple of 256: with flash attention the decoder reads it rounded up, and past the phrase
  is what an earlier recording left in the reused state.
- What a learner says (`whisper/words.rs`): each word with its tokens' mean probability, no timestamps; pauses and where
  someone speaks come from its loudness. The block says which model heard it: the thresholds are the model's, in studyAid's
  package. The processor and the GPU pack are two `Listener`s (`ports/speech.rs`) with the same words: measured with
  large-v3-turbo in 62 clips of four languages, 56 came out token by token the same, and the probability of a token differs
  0.003 on average and 0.087 at most.
- An engine that is a program of its own (Whisper's and Qwen's servers) is an `adapters/local_server.rs`: 127.0.0.1, a random
  port, a Job Object; its program comes whole or not at all through `adapters/pack.rs`.
- studyAid's voice (`modules/studyaid/voice.rs`) says what an item of the queue has, with the engine the server picked and no
  other: what this PC cannot, the server asks in another way or of another PC. Nothing said or heard stays here. An item
  nobody wants any more is dropped, and that alone cuts Qwen (a `CancellationToken`).
- What the student says (`ui/studyaid/voice/recording.ts`) is written once, for Nexus and the web: a platform gives the samples
  (`Microphone`) and keeps the blocks (`Recordings`). The block being said is kept every 2 s, so a close loses 2 s at most. What
  an earlier page left goes up by itself and is offered where it was said, never used: its place may be another's by now. A
  `done` recording only has the server's copy to delete, so a dictation's words are never written twice.
- The web's microphone (`ui/web/microphone.ts`) makes its `AudioContext` in the touch and changes the rate itself
  (`resample.ts`): as it was tried on an iPhone and an Android. There is one `<audio>` for all that plays, unlocked at the
  first touch, and nothing waits only for `ended`, which an iPhone may not say.
- Qwen (`adapters/qwen/`): llama.cpp's own Vulkan build, pinned, which runs on the processor too. On the card it takes 3.9 GB of the card and starts only with 4.5 free, as Windows counts them
  (`gpu::Gpu::free_mb`), and on that same card, which the server lists by its name: a laptop's integrated one may come first.
  Vulkan's and DXGI's own answer does not go down while a game has the card full. Whisper's server
  takes 1.2 more when dictation has the card too; both fit from 8 GB, and on a smaller card the second one to load is
  slower, never an error. No room is asked again at the next sound; any other failure leaves Piper for the session. Measured
  on a Radeon RX 9070 XT: 5 s from nothing to the first word, which `usePreparedVoice` spends as an exercise or a card
  opens, then 0.3 s a word and 1.1 s a 4 s line. It is not streamed:
  llama.cpp gives the first sound only after 5.8 s of it, and a sound is levelled and kept whole.
  A word is asked at temperature 0 (the server says so); what does not find its end is asked again with another seed.
- Qwen on the processor, where no card has 5.6 GB: nobody waits for it. The server asks it for something new that plays (an
  exercise, a manual's section, a card) once, whole or not at all; the rest is Piper's.
- Whether a PC would be slow is known before the 2.4 GB download, never from its name; it is a warning, and the person decides.
  Without 6 GB of memory free, which are Qwen's 4.8 and the largest Whisper's 1.2, it does not start. Processor:
  `qwen/pace.rs` times for 1.3 s, with Whisper's ggml, the two things its time goes into: reading the model (48 GB for each
  second of sound, counted in its files) and sums on what is at hand (75 GFLOP, fitted). Against Qwen itself on a Ryzen 7
  9800X3D, in 12 set-ups with 1 to 8 cores, five of them with other programs reading the memory too, from 1.1 to 4.9 s a
  second: 17 % under to 7 % over. No other PC was measured.
- It is called slow from 5 s for each second of sound: with that, 16 of the 19 exercises with something to hear that students
  had done would have been ready at the first press of play, as many as with 1.5. It runs on 3 threads at most, always one
  fewer than the cores (4 are 4 % faster, as the memory bounds it), at a low priority: a window kept its 60 frames a second.
  Or, when the student says so in Settings, on every core at a normal one.
  Whisper takes 60 % longer beside it. Its memory goes as soon as all is said.
- Piper (`adapters/piper/`): the server makes phoneme ids, the core turns them into sound, the page only plays it.
  The core asks for them by their own type (`voice::asked`); a page never gets one, as they give away what is asked.
  Nothing of Piper or espeak-ng, which are GPL, is linked, copied or shipped. The voices are only those whose licence allows it,
  pinned to a revision; who made each is in Settings › Voice (`VoiceCredits`), out of the catalog: some licences ask for it.
  They stay at a sign-out, since they are nobody's; the sounds made with them go. ONNX Runtime is loaded by its full path from
  beside `nexus.exe`, where `scripts/onnxruntime.ps1` and `tauri.release.json` put it with the Visual C++ runtime; for a
  voice in development, that script's comment says how. The voices asked for come from the page, out of studyAid's catalog.
- The bar's and Home's dictation stream the microphone to Deepgram live (`dictation/cloud.rs`, through the meetings'
  `adapters/deepgram/live.rs` with `DICTATION_QUERY`: nova-3, `language=multi`, interim results, 300 ms endpointing,
  `utterance_end_ms=1000`, `vad_events`). The socket opens at the press or the wake word and the audio waits in a
  channel until it connects. Interim words show, final ones are committed. A hands-free dictation ends, once Deepgram gave
  words, at the first of `speech_final`, a loudness pause (`dictation/endpoint.rs`) or `UtteranceEnd`
  (`dictation/hands_free.rs`), logged with the time since the last words; 30 s cap, 4 s with no speech cancels.
  Without a key, or when the stream fails or doesn't connect in 2 s, Whisper on the CPU transcribes the whole
  recording at the end and the pause is judged by loudness against the room's noise floor (`dictation/endpoint.rs`).
  The log keeps connect, first-words and total times and the end's trigger, never words. A voice session survives a
  blur; only Esc or × (`cancel_dictation`) ends it.
- Ctrl+Space is registered only while a field that dictates has the focus: the bar (its window's focus event) or
  Home's ask field (`dictation_field` on focus and blur, and the main window's blur). A session's updates go only to
  the window it started in (`emit_to`, listened with that window as target; "Hey Nexus" always dictates into the
  bar); a download's progress goes to every window. `cancel_dictation` ends only the calling window's session. Both
  fields share `ui/bar/useDictation.ts`, `DictationLine`, `MicBadge` and `useRequest`'s `dictated`.
- `.cargo/config.toml` sets CMake's MSVC Release flags (`/O2`) and `GGML_NATIVE=OFF`; without them a release build's
  whisper.cpp is unoptimized or uses CPU features other PCs lack.
- GPU pack (RF-58): `whisper-server` built with Vulkan by `.github/workflows/whisper-vulkan.yml`, attached to every
  release; the app embeds its SHA-256 and size (`NEXUS_WHISPER_VULKAN_*`). Used only with a GPU of ≥ 6 GB
  (`large-v3-turbo`), in a kill-on-close Job Object; any failure falls back to the CPU for the session.
- Hey Nexus: openWakeWord models on `tract-onnx`, off by default, with a personal verifier trained from the person's
  takes, stored encrypted.

## Testing

- Few tests: the `SPEC.md` test plan's flows only. Rust flow tests in `src-tauri/tests/` (shared fakes in
  `tests/common/mod.rs`, one flow per file); UI tests with Vitest, jsdom only where needed (what it lacks for every
  test is in `ui/testing/setup.ts`), `mockIPC`. Never real Claude.
- Test MCP (`src-tauri/src/testing/`, RNF-07): 127.0.0.1, a new key per activation, off after 6 h, survives restarts.
  Test mode points every module at local fakes and pauses background sync; a run leaves nothing behind. What it offers
  is in `testing/catalog.rs`.
- studyAid has no fake server: its hundred routes would drift. `testing/fakes/studyaid.rs` passes everything to its real
  one on fixtures, which whoever tests starts on this PC (`node scripts/studyaid-round.mjs <its repo in WSL>` starts both),
  with the address and token of `NEXUS_STUDYAID_FIXTURES_URL` and `_TOKEN`: debug builds only, and only an address of this
  PC. Without them the module says it is not in the test run. The scenarios refuse and cut on that way; `studyaid_down`
  breaks each connection, as a server that is off.
- Its agents answer `testing/studyaid.json` (`testing/tasks.rs`), by agent and task, with the server's tools they call: the
  server does all it does with them, so an answer it would refuse has to be mended there. A message with `[slow]` in it
  takes 30 s, to stop it or see it wait. Its pending work waits, but in `studyaid_work`: in the others this PC says
  that nobody is signed in to Claude, and then the server starts nothing by itself.
- The worker against that server, with a network that changes, a PC that sleeps and two PCs, is `tests/flows/studyaid_round.rs`:
  ignored, run by hand when what it takes changes.
- In a test run a dictation gets tones, not the microphone (`testing/hearing.rs`), and studyAid hears what `studyaid_say` gave.
- `testing::LEAVING` goes out before the apps point elsewhere: studyAid's work, streams and edits end with the server they
  were with.
- The fakes follow the real MCPs' contracts (`testing/contracts.json`, refreshed by
  `scripts/mcp-contracts/refresh.mjs`); CI's `mcp-contracts` workflow fails when shelf drifts.
- Performance (`perf/`, RNF-01/02/03) runs on every PR and before a release is published. Soak
  (`src-tauri/tests/soak/`, `soak.yml`) runs when what runs all day changes. The model eval (`eval/`) is a script,
  never part of the tests.

## Build, CI and release

- What Nexus carries under a licence that asks for its notice is in Settings › Voice (`ui/settings/Licences.tsx`), with its text
  beside its files, and in the README's exceptions to MIT.
- Agents don't compile Rust locally; it compiles through the running `npm run tauri:dev -- --no-watch` (see
  `docs/flujo.md`). CI runs `npm test` (the sidecar's too), `cargo fmt --check`, `cargo clippy --all-targets -- -D
  warnings` and `cargo test` on every PR, plus the release build and the performance check.
- The size of a debug build is kept down in `src-tauri/Cargo.toml`: only files and lines for our code and nothing for the
  dependencies, which besides made clippy and the tests each build its own OpenSSL and whisper.cpp; and no test program that
  links all of Nexus for nothing (`main.rs`'s own, and `soak`'s but with `--test soak`). Clippy, the tests and the dev app
  together take 9.4 GB (25.8 before) and do not grow as files change. Each new version in `Cargo.toml` leaves the one before
  there, 5 GB more, since cargo has nothing stable that cleans `target/` by itself: after the version's commit, `cargo clean
  --workspace --manifest-path src-tauri/Cargo.toml` takes Nexus's own and keeps the dependencies (a minute and a half to
  build again). One `target/`, this one: never another folder.
- CI and releases take a prebuilt static OpenSSL from `.github/actions/openssl`. The Rust cache key is `v3-rust`
  (bump the prefix when cached build output goes stale, as with the `/O2` fix).
- The version lives only in `src-tauri/Cargo.toml`. Release: `release.yml`, run by hand on `main`; it builds the GPU
  pack, takes studyAid's address from the repository secret `NEXUS_STUDYAID_URL` (it stops without one), creates the
  `v<version>` tag and a draft release, builds and signs the NSIS installer with updater
  artifacts, runs the performance check and only then publishes. It refuses a version already released.
- NSIS is the only package, per-user install. `src-tauri/installer/migration.nsh` turns off ActivityWatch, the
  TimeLog uploader and Meeting Transcriber once, on the first install.

## Nexus web

- `ui/web/` is Nexus in a browser (RF-75): the shell signs in and mounts studyAid, its first app. The screens are Nexus's own,
  never copied, and all of them (`ui/studyaid/screens.ts`): which exercises open goes by the pointer, and how anything is laid
  out by the width. Built with `vite.web.config.ts` under `/nexus/`, of the same origin as studyAid's API: there is no CORS.
  What is served as it is, for both, is in `ui/public`.
- `npm run build:web` first checks the types from the web's entry with `@tauri-apps/*` empty (`ui/web/tsconfig.json`): a screen
  that reaches Tauri, however far down, does not compile. What reaches it is given at the entry: the platform, where a view's
  last answer is kept (`loadKept`) and where the journey goes (`startJourney`).
- The session is the shell's (`ui/web/session.ts`, Supabase's `auth-js`): an app gets `token` and knows nothing of how one signs
  in. It is in `localStorage`, which a script of the page could read, so none runs but the page's own: the CSP is in
  `ui/web/nginx.conf`. Signing out ends that session alone and loads the page again; in Nexus it ends them all. In both it is
  over on the device at once, also without a connection; in Nexus, when Supabase does not answer, the sign-in says that the
  others may still be open.
- What is kept in the browser is its person's, by their id, and stays when they sign out: files, recordings and what is being
  written (`ui/web/kept.ts`). Another account never sees it, and a file is a key of its own, as another tab has other ones.
- Why it is only to read is said above every screen until it is put away; its warning stays on the computer's sign, which
  brings it back, and the next time it is said again.
- Addresses live in memory, as in the window; `ui/web/back.ts` ties them to the browser's history without changing the page's.
- Small screens: under `max-width: 480px` or `pointer: coarse`, in each screen's own stylesheet. What a finger needs is in the
  tokens (`--control-height`, `--button-height`, `--row-control-height`, `--font-size-box`), so no screen says it again, and what is
  drawn smaller is touched around it too (`.link`, in `base.css`). Where the markup differs, `usePhone`. studyAid's sections are at the foot (`Foot`); a screen with one thing to do (`alone`: the review) has nothing
  of the module around it.
- An exercise on a phone: one thing has the screen at a time. Its header goes while a keyboard is open,
  known by the height (the `study` container) and never by the focus: a touch on a button takes the focus away, and a header that
  came back would move the button from under the finger. The centre's tabs and the
  tools are one row at the foot, over whichever keyboard is open. The statement is not beside the work but a tab away. What a
  tool opens (`FloatingCard`) is at the foot, as a keyboard, and the tutor goes over all; the phone's Back closes them first
  (`useCloseRequest`).
- A conversation has the turn at its foot: whose it is, and a round button for the thumb, which is where the one that sends what
  was said comes. It keeps the screen on between turns too (`useAwake`). The roadmap's designer goes over all, as the tutor.
- With no computer to work, `frozen` in an exercise: nothing is answered nor pressed, and it is not drawn as closed, which
  offers the solution. Elsewhere, `Asks` around what asks.
- Its version is a commit's image (`web.yml`): nginx without root, `index.html` never cached and the rest for ever. A page older
  than the server loads itself again, once a minute at most (`ui/web/reload.ts`). Deployed apart from Nexus, and after
  studyAid's server.
