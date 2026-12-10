# Task queue

Written by the coordinator. A task is dispatched when its dependencies are in `integracion`.
Statuses: `free` · `in progress` · `to integrate` · `integrated` · `returned`.

## Phase 0 (alone, before the parallel work)

| Id | Task | Requirements | Depends on | Status |
| --- | --- | --- | --- | --- |
| F0 | Skeleton: Tauri 2 + React/TS (Vite), repo structure from `SPEC.md`, domain types (command, card, module), base traits, empty module registry, `ui/theme/tokens.css`, i18n es/en, `cargo test` and Vitest running, tray icon | RNF-12, RNF-13, RNF-15 | — | integrated |

## Parallel

| Id | Task | Requirements | Depends on | Status |
| --- | --- | --- | --- | --- |
| T01 | SQLCipher local store with the key in `keyring`; outbox with idempotency, queue with retries, history | RF-09, RF-38, RF-39, RNF-05, RNF-06, RNF-10 | F0 | integrated |
| T02 | Quick bar: floating window, configurable global shortcut, tray click, card with Enter/Esc/Tab and options when in doubt | RF-01, RF-03, RF-04, RNF-01 | F0 | integrated |
| T03 | Claude sidecar (Agent SDK, Node) + interpreter: phrase → typed command validated against its schema, correction by text, read-only questions, "thinking" state | RF-02, RF-03, RF-05, RNF-04 | F0 | integrated |
| T04 | Generic MCP connector (`rmcp`) + single Supabase session with tokens in `keyring` | RNF-05 | F0 | integrated |
| T04b | Switch the MCP connector to the Supabase JWT and remove per-app OAuth/keys | RNF-05 | T04, S01 | integrated |
| T05 | HomeFund module: expenses/income with splits, transfers and debt payments, scheduled payments, reminders, budgets; rules in `rules/homefund` | RF-10, RF-11, RF-13, RF-41 | T04, S03 | integrated |
| T05b | Card shows names for ids and formatted amounts; Tab offers options for id fields | RF-03 | T05 | integrated |
| T06 | HomeFund Inbox: Realtime, accept/edit/reject, recipients; desktop notifications with actions | RF-12, RF-15, RF-36 | T05 | integrated |
| T07 | Nodex module: new note, journal, edit note, search and answer; rules in `rules/nodex` | RF-16, RF-17, RF-18, RF-19, RF-41 | T04, S03 | integrated |
| T07b | Nodex: refuse secrets, card and account numbers on the PC before a command goes out | RNF-09, RF-41 | T07 | integrated |
| T08 | WordBook module + shortcut to save the selected word with its sentence | RF-25, RF-26 | T04, S02 | integrated |
| T09 | TimeLog: active window and AFK tracker, URL via UI Automation with browser history fallback, privacy rules | RF-20, RF-21, RF-22, RNF-09 | F0 | integrated |
| T10 | TimeLog: daily summary and upload with the uploader's contract, questions about time, status in the tray | RF-23, RF-24 | T09, T04 | integrated |
| T11 | Full window: sidebar per module, embedded websites with session, History and Queue views, minimal Tauri capabilities | RF-07, RF-08, RF-09, RNF-08 | T01, T04 | integrated |
| T12 | Settings: modules, shortcut, language, accent, models, start with Windows, database (size, export, delete), logs; signed updater | RF-40, RF-42, RF-43, RNF-03, RNF-11, RNF-14 | T11 | integrated |
| T13 | Dictation with whisper.cpp (`whisper-rs`): Ctrl+Space, downloadable and configurable model, on-demand load and release | RF-06, RNF-02 | T02 | integrated |
| T14 | Meetings: app detection, ask before recording, state machine, chunked recording with per-process WASAPI and microphone, recovery after a crash, several at once | RF-27, RF-28, RF-29 | F0 | integrated |
| T15 | Meetings: live Deepgram, final transcription, Discord by title, note in Nodex, #tags, read-only MCP | RF-30, RF-31, RF-32, RF-33 | T14, T07 | integrated |
| T16 | Gmail reader that sends receipts to the Inbox | RF-14 | T06 | integrated |
| T17 | Embedded studyAid with on-demand start and local voice offered to the page (plus the PR in `WAB-Studio/studyAid`) | RF-34, RF-35 | T11, T13 | integrated |
| T18 | Notifications held during a meeting; end-to-end flow with no internet or no Claude session; `confirm` returns `sent` or `queued` and when queued the bar shows the one-line notice briefly before hiding | RF-37, RF-38, RF-39 | T01, T03, T14 | integrated |
| T19 | Test MCP (127.0.0.1, key per activation, turns off after 60 min, indicator) + fake servers + `set_scenario` | RNF-07 | T11 | integrated |
| T20 | Eval: ~150 phrases with expected command, runner per model, `eval/results.md` | — | T03 | integrated |
| T21 | Tests of the fundamental flows and performance measurement (bar < 100 ms, RAM < 100 MB) | RNF-01, RNF-02 | T01, T02, T03 | integrated |
| T22 | Windows 11 style (Mica, Fluent, accent), light/dark theme, keyboard pass and AA contrast | RNF-13, RNF-16 | T11 | integrated |
| T23 | Installer and migration: turn off ActivityWatch, the TimeLog uploader and Meeting Transcriber on install | — | T10, T15 | integrated |
| T24 | Release workflow: tauri-action builds with `createUpdaterArtifacts`, signs with secrets `TAURI_SIGNING_PRIVATE_KEY` / `_PASSWORD`, uploads installer + .sig + latest.json to a GitHub Release | RNF-14 | T12 | integrated |

## Shelf (repo WAB-Studio/shelf)

| Id | Task | Requirements | Depends on | Status |
| --- | --- | --- | --- | --- |
| S01 | The app MCPs and TimeLog's upload accept the Supabase user JWT | RNF-05 | — | in progress |
| S02 | Remote WordBook MCP with write tools | RF-25, RF-26 | S01 | free |
| S03 | Idempotency by command id in the write tools of HomeFund, Nodex and WordBook | RF-09 | — | in progress |
