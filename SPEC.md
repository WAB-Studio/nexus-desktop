# Nexus Desktop — requirements

## What it is

Nexus Desktop is one Windows app that brings together HomeFund, Nodex, TimeLog, WordBook, Meetings and studyAid, and
replaces ActivityWatch, the TimeLog uploader and Meeting Transcriber. A phrase typed or said in a quick bar becomes a
card; Enter saves it in the right app.

| Topic | Decision |
| --- | --- |
| Stack | Tauri 2: Rust core, React + TypeScript UI |
| Systems | Windows 10/11 x64; native code behind ports so another system only adds adapters |
| Repo | `WAB-Studio/nexus-desktop`, public, separate from shelf (the apps' repo) |
| Input | Natural language in the bar, voice (hold Ctrl+Space, or "Hey Nexus"), or a pasted image |
| Confirmation | A card with what will be saved; Enter saves, Esc cancels; corrected by typing or with Tab |
| AI | Claude Agent SDK on the PC's Claude Code session (subscription); model chosen by eval |
| Connection to the apps | Their MCP servers, one code module per app |
| Modules | HomeFund, Nodex, TimeLog and WordBook start on; Meetings and studyAid start off until turned on in Settings |
| Window | Quick bar (Ctrl+Alt+Space) + main window with a sidebar |
| Each app's screens | Their websites embedded and signed in; native are the bar, cards, Home, Inbox, History, Sync, Meetings and Settings |
| Session | One sign-in to the shared Supabase project; every app MCP and TimeLog's upload accept its user JWT |
| Style | Nexus's own palette and fonts as tokens, light or dark, a sage accent or a custom one |
| Languages | Spanish and English |
| Speech to text | Built-in whisper.cpp (CPU, or the GPU pack); Deepgram only in meetings |
| Migration | On first install the old tools are turned off; old meetings move over by hand (`tools/mt-migration`) |

## Functional requirements

Each requirement has a code (RF-xx) that the code, tests and test reports cite. Numbers are not reused, so there are
gaps.

### Quick bar and window

- **RF-01** Ctrl+Alt+Space (configurable) opens the floating bar over any window, centred on the monitor under the
  cursor; Esc closes it. Only the shortcut (or Hey Nexus) opens the bar: opening Nexus or clicking the tray icon opens
  the main window. Before Enter a click outside hides the bar. After Enter it is a working card (a header to drag it
  by, Close, the progress or result, the card's actions) that a click outside never closes. Close hides it without
  cancelling: the request goes on, a save still reaches the History, and a result that arrives later shows the card
  again without taking the focus; only Esc or Cancel cancels. Home's ask field runs the same flow inside the main
  window.
- **RF-02** A phrase is interpreted by Claude, which picks the module and the action and shows a card with the fields.
- **RF-03** Enter saves the card and Esc cancels it. To correct it, type ("no, with the AMEX") and the card updates, or
  move between fields with Tab and pick from a list. A value the app wouldn't take (an amount out of range, products
  that don't add up, an id not picked from the list) stays on the card with its reason and blocks Save.
- **RF-04** If Claude doesn't know which module it is, the card offers the 2 or 3 most likely ones.
- **RF-05** Questions are answered in the bar, read-only.
- **RF-48** Questions about everything ("how much did I spend at Rappi in November?", "what words do I have to
  review?", "what's pending from the supplier meeting?") are answered from the enabled apps and the local meetings and
  never become a card; an order still does, and a phrase that could be either gets a short question back. While
  answering, Claude can only call tools the app marks read-only, enforced by Nexus's own read server, not by the
  prompt. The answer streams into the bar, short, with amounts formatted, and cites its sources as links that open
  that app's view. Esc stops it. Answers never reach the logs.
- **RF-06** Dictation: with the bar open, holding Ctrl+Space records; on release Whisper turns it into text, which
  follows RF-02. A transcription that takes over 30 s ends with an error.
- **RF-56** "Hey Nexus" (English or Spanish pronunciation) opens the bar listening: a dictation that ends by itself
  after the person stops talking, with a short pulse in the bar. Off by default (Settings › Voice › Hey Nexus). The
  microphone is listened to on this PC only, nothing is recorded or sent before the word, and listening pauses while a
  meeting records or a dictation runs. The log keeps only a detection count and score. Target: ≥ 90 % recall at ≤ 1
  false accept per hour of background audio.
- **RF-55** Hey Nexus learns the person's voice: a small verifier on top of the generic model, trained in seconds on
  this PC. Settings › Voice › Hey Nexus › "Train my voice" is a session of 30 guided takes (20 with the word in both
  pronunciations, 10 near misses) plus 30 s of room noise once, each take saved as it is recorded; stopping early
  trains on what was recorded, and more sessions are offered, never required. "Import recordings" takes recordings
  made outside the app. With "Voice learning" on, detections followed by a kept dictation count as positives and
  ones cancelled within about 2 s as negatives. Examples are 2 s clips kept encrypted, the newest 300 of each kind.
  "Delete my voice" erases the examples and the verifier.
- **RF-57** When the bar is about to open, Nexus grabs the monitor under the cursor (so the bar isn't in it) and holds
  it in memory only. Claude has a `capture_screen` tool and calls it when the request needs the screen ("look at
  this", "mira esto"); the frame is used like an RF-49 image and the bar shows a thumbnail. A frame not taken is
  dropped when the request ends or the bar closes; it never reaches disk or the log. Settings › Voice › Hey Nexus ›
  "Screenshot", on by default; off, nothing is grabbed and the tool isn't offered.
- **RF-49** Images in the bar: a photo, screenshot or PDF pasted or dropped into the bar is input like a phrase, with
  or without one, and Claude decides what it becomes: a receipt is one HomeFund expense with a split per product; notes
  or a whiteboard become a Nodex note with their text; English text gives WordBook words when asked; with no phrase
  and no clear action, Claude asks. Any format is taken (the bar converts what Claude doesn't read to PNG and scales
  big images down; about 5 MB at most after that). The image only goes to Claude, never to disk or the log.
- **RF-07** The main window has a sidebar: Home, Inbox (with its count), History and Sync on top, an "Apps" group with
  one entry per enabled module (dragged, or Alt+Up/Down, to reorder; "Reset order" in Settings › Apps), and Settings
  at the foot. Ctrl+B or its button switches it between full and a slim rail of icons, and the choice is kept. Home
  is the default view: one column of cards (a meeting recording now with Stop, the Inbox's first deliveries,
  upcoming reminders, today's timeline) and the ask field (RF-01). A view shows its last answer at once and reads
  again behind it.
- **RF-08** Each module's view shows its embedded website (HomeFund, Nodex, TimeLog, WordBook) or the local app
  (studyAid), already signed in.
- **RF-63** Zoom an app's view as in a browser: Ctrl + / Ctrl − and Ctrl + mouse wheel step it by 10 % between 50 %
  and 200 %, Ctrl 0 goes back to 100 %. Each app keeps its own zoom across switches and restarts. While an app isn't at
  100 %, a line above it shows the zoom with Reset. The native views zoom with the same keys, for that window only.
- **RF-09** History: everything saved from Nexus, with its status, kept until deleted by hand. Rows read like the
  card (names instead of ids, amounts as money, the app's warnings); runs of background sends (study blocks) fold into
  one row.

### HomeFund

- **RF-10** Record expenses and income, with products (splits), "for whom" and labels.
- **RF-11** Transfers between accounts and card and loan payments follow HomeFund's money model: never an expense or
  income. The model is also checked by code on every card, and HomeFund's warnings on a write are shown.
- **RF-12** Inbox: accept, edit or reject deliveries, and save new recipients.
- **RF-13** Mark a scheduled payment as done, create payment reminders, record a debt someone already owes, and ask how
  each budget is going.
- **RF-14** Gmail reader: searches bank receipt emails (the uploader's query, Bold included) and sends them to the
  Inbox. Several Gmail accounts: Settings › Apps lists them (address, last read, status, Remove) and adds another;
  adding an address already there renews its access. Every 10 minutes each account is read with its own progress; one
  that fails (access revoked or expired) doesn't stop the others and shows "Reconnect". A receipt that reached two
  accounts arrives once (its `Message-ID` is the delivery's idempotency key).
- **RF-15** New Inbox deliveries arrive in real time through Supabase Realtime.
- **RF-61** Review the Inbox with Claude: "Review with Claude" (the primary action on Home's Inbox card and on the
  Inbox; Accept and Edit stay as quick actions) opens a chat panel beside the view. Nexus loads the pending deliveries
  with the accounts, categories, debts, persons and saved recipients; Claude checks each one with HomeFund's read-only
  tools (saved recipients, earlier movements from the same merchant, subscriptions, planned payments, own-account
  transfers, duplicates) and proposes the whole batch as a list: each item's type, amount, account, category, person
  and description with a short reason, the doubtful ones first with their question. The person corrects any of them in
  conversation and the batch is shown again. One yes (or its button; "all but 3" leaves items out) writes the batch
  last shown, one delivery at a time through the outbox, with each item's result. Claude never holds a write tool.
  The panel shows progress, the Inbox updates as items resolve, and the conversation lasts the session.
- **RF-46** Subscriptions: from HomeFund's `list_subscriptions`, about 2 days before a subscription renews, and once
  for each higher price, Nexus shows a desktop notification and an Inbox item ("Netflix renews on Thursday: $44,900
  (was $38,900)"). Each renewal and price is told once, also across restarts; the Inbox item stays until dismissed.

### Nodex

- **RF-16** Create a note in the folder Claude proposes (picked from Nodex's folder tree on the card).
- **RF-17** Add a line to today's journal.
- **RF-18** Add to or change an existing note, or keep a password, PIN or key encrypted beside a note (Nodex's
  `save_secret`; the note is created first when it doesn't exist), shown masked on the card.
- **RF-19** Search and answer with the notes.

### TimeLog

- **RF-20** Own tracker in Rust: the foreground app and window and the away time, every 5 seconds.
- **RF-21** The web page comes from the address bar via UI Automation (Chrome, Edge, Firefox) and, when it can't be
  read, from the browser's history. No extension.
- **RF-22** Privacy: private windows don't count, there is an exclusion list (banks and password managers), and no
  single event, URL query or Claude Code message is sent.
- **RF-23** Uploads the daily summary (app-day, site-day, page-day, window-day) to TimeLog with the old uploader's
  contract and device name. Claude Code's seconds and sessions are not sent.
- **RF-24** Answers questions about time, and the tray menu shows whether it is tracking and the last upload.

### WordBook

- **RF-25** Look up a word and save it with its translation(s) and definition.
- **RF-26** Ctrl+Alt+W saves the word selected in any app together with the real sentence it appeared in; WordBook
  never keeps a generated example.

### Meetings

- **RF-27** Detects Meet, Teams, Zoom, Slack and Discord calls and asks "Record this meeting?". Never records without
  a click. The question has a close button and goes by itself after 30 seconds; both mean "Not now". "Record a
  meeting" in the Meetings view starts one by hand, choosing the others' audio (everything, or one program), the
  microphone (or none) and the language.
- **RF-28** Records two channels (the others and the microphone) to disk in chunks, with Pause/Resume and Stop, and
  sources can be changed mid-recording. If the PC shuts down, on reopening it offers to keep or discard. While it
  records and the main window is minimized or closed to the tray, each recording shows a notification at the bottom
  right: its source with the red dot and time, the last lines of its live captions, questions asked to the person
  (RF-44), Pause/Resume and Stop. It hides when the main window is restored; its × hides it until the next minimize.
  A Meetings setting turns it off. The tray icon shows a red dot and its menu "Stop recording".
- **RF-29** Several meetings at once: each app's audio separately and the microphone in all of them. From the Meetings
  view, up to two: while one records, "Record another" starts a second on another source with the same microphone.
  When done, Claude decides in which meeting the person actually spoke and marks the doubtful lines for review.
- **RF-30** Live captions with Deepgram streaming, for viewing only; the final transcription comes from the recorded
  files. A Meetings setting decides what happens after a meeting: transcribe and summarise (default), transcribe only,
  ask first showing Deepgram's estimated cost, or nothing until the person processes it. Captions say why they don't
  run (no key, refused, no credit, unreachable).
- **RF-31** Discord: the server is guessed from the window title; it names the recording's source and tags its note.
- **RF-32** When done, creates a Nodex note with a summary, the decisions (and who said them), the tasks and the open
  questions, and how to open the transcript. The full transcript stays on the PC. "Sync to Nodex" (Meetings settings,
  on by default) turns notes off; meetings that end while it is off aren't sent later unless sent by hand. A meeting
  can be summarised again, choosing which summary counts.
- **RF-33** Meetings view: a list with search (`#tag` words included), archive, and a meeting's page with summary,
  decisions, tasks (state, owner, due date), transcript, player with time marks, "Labels" (one project, several
  types) and "Participants" (naming the voices; the microphone is "Me"). Corrections of words and names are applied
  when read. A read-only MCP for the meetings (`list_meetings`, `get_meeting`, `get_transcript`, `search_meetings`).
  The data is Meeting Transcriber's own tables, so its meetings move over by hand (`tools/mt-migration`).
- **RF-44** Meeting copilot while a meeting records: its live transcript in its own card (the others told apart as
  Speaker 1, 2… when Deepgram can, the microphone as "Me", each line one speaker's turn with its time); when someone
  else asks the person something (by name, as "you" or with an explicit request; a tag like "¿no?" doesn't count) a
  short chime, different per meeting, at most one every ~10 s, the line marked and Claude's suggested answer streamed
  under it; and a field to ask Claude about the meeting so far. The chime can be turned off. Nothing of it is kept.

### studyAid

- **RF-34** studyAid is embedded in the window. Nexus starts it when its view opens and stops it after; it has no
  actions in the bar.
- **RF-35** Nexus offers local speech to text to the embedded page (`window.nexus.dictation`), which studyAid uses
  instead of the browser's when present.
- **RF-45** Each finished studyAid session becomes one TimeLog study block (`log_block`, kind `study`, the course as
  title and as project when one has that name), with only course and time, sent through the outbox under an id
  derived from the session's so it is never logged twice. The tracker's time in studyAid's window during the session
  is relabelled, not added.
- **RF-60** Study reminder by studyAid's goals: while studyAid runs Nexus reads the week (tracks in focus and their
  exercise targets, weekly hours set, open exercises, reviews due) and keeps the last reading. It checks at most twice
  a day (from 11:00 and from 18:00) and sends one notification a day at most, which opens studyAid, never during a
  recording: behind the pro-rated goal ("2 h of 6 h this week, 3 days left"), or 10+ open exercises in one track or
  30+ reviews due. With no goals it falls back to one notification after 3 days without a session. Settings › Apps:
  "Remind me to study", "Use my studyAid goals" and this week's progress.

### Notifications, sync and failures

- **RF-36** Desktop notifications for the Inbox (with Accept, Edit and Reject), budgets past their threshold,
  scheduled payments coming due and detected meetings.
- **RF-37** While a meeting records, notifications are held and come out together at the end.
- **RF-38** With no internet or no Claude, the bar says so in one line, keeps what was typed or dictated to try again,
  and saves nothing. There is no queue of free text.
- **RF-39** A confirmed command is sent while the person waits; there is no hidden retry. If its app doesn't answer,
  the card stays with a one-line message, Retry and Cancel; Retry sends the same command id. If the app refuses it,
  its reason shows on the card. Inbox actions behave the same. Only background sync retries by itself (TimeLog's
  upload, meeting processing and notes, Gmail receipts); the Sync view shows one row per job (state, last try, next
  try) with "Retry now".

### Settings and system

- **RF-40** Settings has General (language, theme, accent, start with Windows, the bar shortcut, the keys list),
  Account, Apps (module switches, app order, Gmail accounts, the Deepgram key, the study reminder), Claude (model,
  rules), Voice (dictation model, GPU pack, Hey Nexus), Focus (notifications, focus mode) and System (data, log,
  updates, test MCP). Start with Windows is on by default and starts in the tray.
- **RF-41** Per-module rules in editable text files that Nexus passes to Claude, edited in Settings › Claude with
  Restore default. They ship with the apps' rules: what is not noted in Nodex (a password goes to `save_secret`), the
  money model, descriptions without the payment method.
- **RF-42** See how much space the database takes, and export or delete by date range: commands, meetings and TimeLog
  activity.
- **RF-43** Open the log file and turn on the test MCP (Test plan).
- **RF-47** Notification control: Settings › Focus › Notifications has one switch per kind of notification or prompt.
  A kind switched off is never shown. The tray's "Mute notifications" silences everything for 1 hour, until tomorrow
  or until turned back on, with a dot on the tray icon.
- **RF-50** Theme: same as Windows (default), light or dark, applied to every window at once and kept.
- **RF-58** GPU pack for dictation: on a PC whose graphics card runs Vulkan and has 6 GB of its own memory or more,
  Settings › Voice offers "Use the graphics card". It downloads `whisper-server` built with Vulkan in Nexus's CI
  (attached to this version's release, kept only if its SHA-256 matches the one built into the app) and
  `large-v3-turbo`; dictation then runs on the GPU, started on use and stopped when idle. Any GPU failure falls back to
  the CPU with `small` and Settings shows why. Settings shows the state and removes the pack.
- **RF-59** Focus mode: one switch, in Settings › Focus, the tray menu and the bar (`focus.set` card). While on, game
  processes are closed as they start (checked every 1.5 s, with a toast): a process under a listed folder (Steam,
  Epic, Riot, Battle.net, EA, Ubisoft, Xbox) or a listed launcher; and listed websites (TikTok, Instagram, X, Reddit,
  Twitch, Facebook by default; never YouTube) don't open in the browsers. Both lists are edited in Settings, which also
  suggests the most-visited sites of the last 14 days from TimeLog's local events, to tick and block. Websites are
  blocked through Windows' per-user proxy (a PAC served on 127.0.0.1), since Nexus installs without an administrator;
  a proxy the person set is never replaced (Settings says sites then aren't blocked). Off undoes only what Nexus set;
  each start puts the PC back in line with the switch. During a test run, fakes stand in.
- **RF-62** Reminders and alarms said or typed in the bar ("remind me in 20 min to take the laundry out", "set an alarm
  at 6:30"): Claude resolves the time in the PC's time zone and shows the usual card. "What reminders do I have" is
  answered and "cancel the laundry one" is a cancel card. They live in the encrypted store; one whose time passed while
  the PC was off or asleep rings once on the next start or wake, marked late. At its time a Windows notification shows
  the text with "Snooze 10 min" and "Done"; an alarm uses Windows' looping alarm sound. A "Reminders" switch in
  notifications; the tray's mute doesn't silence an alarm; one due during a recording waits for its end. Home lists the
  upcoming ones with Cancel and Change time. Other Claude apps set them through Nexus's local MCP
  (`http://127.0.0.1:47615/mcp`, `Authorization: Bearer <key>`): `create_reminder { text, at | in_minutes }`,
  `list_reminders`, `cancel_reminder { id }` (only their own), at most 20 a day per app. Settings › Claude shows the
  `claude mcp add` line with port and key.
- **RF-64** Terms and Privacy, accepted once: on the first start (or a newer policy version), before the sign-in, the
  window shows only the Terms of Service and Privacy Policy with Accept and Quit. Until accepted nothing is tracked or
  read: TimeLog's tracker and uploads, study blocks, Focus suggestions, meeting recording, Hey Nexus and the Gmail
  reader all wait. The accepted version and time are kept in the settings file.

## Non-functional requirements

Performance targets are measured on the release build on every PR and before each release; a release that misses one
isn't published.

| Code | Topic | Requirement |
| --- | --- | --- |
| RNF-01 | Performance | The bar appears in under 100 ms from the shortcut, with Nexus running |
| RNF-02 | Performance | Under 100 MB of RAM at idle (WebView2 included), all modules on, window closed. Whisper, Claude's sidecar and studyAid load only when used and are released afterwards |
| RNF-03 | Performance | Starts with Windows in under 2 s to the tray icon |
| RNF-04 | Performance | Interpreting a phrase takes about 2–5 s; meanwhile the bar shows it is thinking |
| RNF-05 | Security | Keys and tokens only in the Windows credential store (`keyring`), never in files |
| RNF-06 | Security | Encrypted local database (SQLCipher), its key in the credential store |
| RNF-07 | Security | The test MCP ships in the app but off: it listens only on 127.0.0.1, asks for a new key each time it is turned on, turns itself off after 6 hours and shows an indicator while on. An activation survives a restart (an update during a test round) until it expires, kept only in the credential store. A test run never touches the person's data |
| RNF-08 | Security | Minimal Tauri capabilities: each webview only sees the commands it needs; third-party websites see none |
| RNF-09 | Privacy | TimeLog's rules (RF-22) and Nodex's (RF-41) are enforced before anything leaves the PC. A secret's value reaches only Nodex's encrypted secrets (RF-18): never a note, the History, the logs or the test MCP |
| RNF-10 | Data | History and transcripts are kept until deleted by hand (RF-42) |
| RNF-11 | Logs | Local rotating file, with no amounts, notes, transcripts, answers or keys |
| RNF-12 | Languages | The whole UI in Spanish and English (translation files); no text written in a component |
| RNF-13 | Theme | All colors, radii, shadows, spacing and typography are tokens in `ui/theme/tokens.css` |
| RNF-14 | Updates | Automatic from GitHub Releases, signed with the Tauri updater key; a new version installs by itself, quietly, and Nexus reopens; a recording delays it |
| RNF-15 | Platforms | Windows 10/11 x64. Everything native (active window, address bar, per-process audio, credentials, proxy) goes behind a port |
| RNF-16 | Accessibility | Everything works with the keyboard (F6 moves between the sidebar and the content, also out of a website); visible focus; AA contrast in both themes |
| RNF-17 | Code quality | `CLAUDE.md`'s code rules |
| RNF-18 | Cost | No servers of our own. Claude runs on the subscription; Deepgram is paid per channel-minute (~$0.52 per recorded hour for the final transcript, live captions on top) |

## Architecture

The domain and use cases in Rust don't depend on Windows, the apps or Claude; traits exist only where the
implementation changes. The patterns are in `docs/decisions.md`; where the code lives is in `README.md`.

1. **UI (React + TypeScript):** displays and sends commands; no business logic.
2. **Core (Rust):** the module registry, the card rules, the outbox and history, background jobs, notifications and
   reminders.
3. **Ports (traits):** `ModuleConnector` (each app), `Interpreter`, `Extractor`, `Assistant` and `Chat` (Claude),
   `SpeechToText`, `Transcriber`, `Store`, `MeetingStore`, `SecretStore`, the capture ports (foreground, address bar,
   browser history, selection, audio), `Notifier`, `Clock`, Focus's `Processes` and `AutoProxy`.
4. **Adapters:** MCP per app (`rmcp`), Supabase auth and Realtime, the Agent SDK sidecar (Node), whisper.cpp,
   Deepgram, SQLCipher, `keyring`, Win32 and UI Automation, WASAPI, Windows toasts.

| Pattern | Where | What for |
| --- | --- | --- |
| Command + card | Bar | Claude returns a typed command (`homefund.expense`) validated against its schema before the card shows; nothing reaches an app without a schema and an Enter |
| Module registry | Core | Each module declares its actions, schemas, rules and view; turning one on or off is a switch |
| Outbox | Confirm | Each confirmed command is saved, then sent while the person waits, with one id per command so a Retry never duplicates it; the apps' write tools honor the id too. The same table is the History |
| Event bus | Core → UI | Inbox, meetings and module state reach the UI as Tauri events |
| State machine | Meetings | detected → asking → recording → processing → ready |
| Design tokens | UI | One CSS variables file for the theme |

## Test plan

Two kinds of tests: a few code tests that guard the fundamental flows on every change, and an extensive test where
Claude drives the real app through the test MCP before a version.

### 1. Code tests

They run on GitHub Actions on Windows on every change, with a fake interpreter, never real Claude:

1. Phrase → typed command → schema validation → card.
2. Enter → outbox → module → History; a retry doesn't duplicate (in the outbox and, through the command id, in the
   app).
3. Offline → a clear message, nothing stored; app down → the card stays with Retry, and the retry doesn't duplicate.
4. TimeLog: events → daily summary, private windows and the exclusion list left out. A studyAid session becomes one
   study block and a retry doesn't duplicate it; the study reminder stays quiet when the goal is met and comes once
   when behind.
5. Meetings: recording in chunks → cut → recover.
6. Performance: bar < 100 ms, idle RAM < 100 MB, start < 2 s (`perf/`, on the release build).
7. Questions (RF-48): a streamed answer with sources and no card; a write tool is refused while answering.
8. Inbox review (RF-61): Claude proposes the batch, a correction shows it again, and only the yes writes it.
9. Focus mode (RF-59): a game is closed while on and left alone while off; off removes only Nexus's proxy;
   suggestions add up by domain.
10. GPU dictation (RF-58): a GPU server that doesn't start falls back to the CPU; a pack with the wrong SHA-256 is
    rejected.
11. Reminders (RF-62), on a fake clock: rings on time, snooze rings again 10 min later, an overdue one rings once
    marked late after a restart; a phrase and a local MCP call each create one.
12. Terms and Privacy (RF-64): until accepted the window is only that screen, and Accept sends its version.

`cargo test` for the core and Vitest for the UI. No tests per component or per function.

### 2. Test with Claude and the test MCP

- The test MCP ships in the app and is turned on in Settings › System, with RNF-07's protections.
- Tools: `screenshot`, `ui_tree`, `click`, `type`, `press`, `hotkey`, `open_main_window`, `wait_bar`, `read_state`
  (sync jobs, history, modules, notifications, the bar), `read_logs`, `set_scenario`, `reset`, `real_meters`,
  `meeting_live_line` (adds a line to a recording's live transcript, for RF-44), `app_version` and `install_update`.
- In test mode HomeFund, Nodex, TimeLog, WordBook and Deepgram point to local fakes that answer like the real ones.
  The interpreter is real Claude; the meeting copilot always uses a canned fake. `set_scenario` sets a state (`fake`,
  `inbox_3`, `homefund_down`, `offline`, `no_claude_session`, `two_meetings`). The person's data is never touched:
  background sync pauses and resumes afterwards, the embedded websites are hidden, and everything the run saved is
  deleted when it ends.
- Claude Desktop goes through every RF and RNF, both themes and both languages, measures times and reports each
  failure with its code.

Prompt for Claude Desktop (after turning on the test MCP and adding it as the MCP server `nexus-test`,
`http://127.0.0.1:<port>/mcp` with its key):

```markdown
You are the tester of Nexus Desktop. You have the `nexus-test` MCP connected to the app installed on this PC.

Rules:
- Before starting, call `set_scenario("fake")` and confirm with `read_state` that all modules point to fake servers.
  If any points to a real one, stop and tell me.
- Don't touch anything outside Nexus.
- Use `ui_tree` to find elements and `screenshot` to judge the design; don't guess coordinates.

What to test, in this order:
1. Every RF in SPEC.md: do the flow, check the card, save and verify with `read_state` that it reached the fake
   server with the right data.
2. The failure scenarios: `offline`, `homefund_down`, `no_claude_session`, `two_meetings`. Check the one-line
   messages, that nothing is stored offline, that Retry works and that nothing is duplicated.
3. Performance: measure the bar 20 times (RNF-01) and read the idle RAM (RNF-02).
4. Design: light and dark, Spanish and English, 100 % and 150 % scale. Look for cut-off text, low contrast,
   invisible focus, colors outside the tokens and untranslated text.
5. Keyboard: go through everything without a mouse (RNF-16).

Deliver a Markdown report: a table (code, pass / fail / not tested, what happened, how to reproduce), a design
section with screenshots of each problem, and the 5 most serious failures in order. Don't fix anything.
```

### 3. Model eval

- Phrases from every module in `eval/phrases/`, real (anonymized) and invented (ambiguous, with errors, mixed), each
  with its expected command, run through the real sidecar against fake apps (`eval/fake-apps.mjs`).
- **Rule:** the fastest model with at least 95 % right wins and becomes `DEFAULT_MODEL` in
  `src-tauri/src/adapters/claude/mod.rs`. Rerun when the rules, schemas or models change:
  `npm run build:sidecar`, then `node eval/run.mjs --workers 3 --pause 1500` (outputs in `eval/out/`, not committed).

## Known limits

- Nexus uses the owner's Claude Code subscription through the Agent SDK, for personal use. Distributed to others,
  each user would need their own API key.
- Per-process audio capture needs Windows 10 2004 or newer. A meeting in the browser shares its process with the
  other tabs, so for Meet all of the browser's audio is recorded.
- Which meeting the person spoke in (RF-29) is Claude's guess; doubtful lines are marked for review.
- The installer isn't code-signed, so Windows SmartScreen warns on install.
- Nodex's MCP has no delete tool, so removing a meeting doesn't remove its note.

## Not built yet

- Hey Nexus's generic model reaching RF-56's recall target, so it can be on by default without training.
- Mac and Linux adapters.
