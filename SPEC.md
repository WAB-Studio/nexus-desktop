# Nexus Desktop — requirements

Dec 11, 2026 · @ActuallyPanda56

## What it is and key decisions

Nexus Desktop is a single desktop app that brings together HomeFund, Nodex, TimeLog, WordBook, Meetings and studyAid, and replaces ActivityWatch, the TimeLog uploader and Meeting Transcriber. Claude writes all the code; Wilson uses it and tests it.

| Topic | Decision |
| --- | --- |
| Stack | Tauri 2: Rust core, React + TypeScript UI |
| Systems | Windows only for now; native code behind per-system interfaces so Mac and Linux can be added later |
| Repo | `WAB-Studio/nexus-desktop`, public, separate from Shelf |
| Input | Natural language in the bar or in Home's ask field, voice by holding Ctrl+Space or saying "Hey Nexus", images pasted or dropped |
| Confirmation | Card with what will be saved; Enter saves, Esc cancels; corrected by typing or with Tab |
| AI | Claude Agent SDK with the PC's Claude Code session (Wilson's own subscription, for his personal use; distributed to others, each user would need their own API key). Model chosen by eval (§3), changeable in Settings |
| Connection to the apps | Their MCP servers, one code module per app |
| Modules | HomeFund, Nodex, TimeLog, WordBook, Meetings, studyAid. HomeFund, Nodex, TimeLog and WordBook start on; Meetings and studyAid start off until turned on in Settings |
| Window | Floating bar (Ctrl+Alt+Space) + main window (the tray icon, or opening Nexus) with a sidebar |
| Each app's screens | HomeFund, Nodex, TimeLog and WordBook: their websites embedded with the session already signed in; studyAid: its local server's page. Native: the bar, cards, notifications, Home, Inbox, History, Sync, Meetings and Settings |
| Session | A single sign-in to the shared Supabase project (`FinancesApp`) by email code; every app MCP, and TimeLog's upload, accepts the Supabase user JWT |
| Style | Nexus's own look on Windows 11's Mica (main window) and Acrylic (bar): warm greys with a sage accent, or a custom accent; every color, radius, shadow and spacing is a token |
| Languages | Spanish and English; light or dark theme following Windows, or chosen (RF-50) |
| Speech to text | Deepgram live streaming (nova-3) for the bar's and Home's dictation, with built-in whisper.cpp `small` on the CPU (~250 MB, 8-bit quantized, downloaded the first time) as its fallback; studyAid's page uses the model chosen in Settings (`small` by default, `medium`, `large-v3-turbo`) or the GPU pack of RF-58; Deepgram also in meetings |
| Backup | What lives only on this PC goes, encrypted on the PC, to the person's own Google Drive once a day; only they hold the recovery phrase (RF-66) |
| Iridian | Out: no Workflow Tracker and no hour proposals |
| Migration | Direct replacement: the installer turns off ActivityWatch, its TimeLog uploader and Meeting Transcriber and their start with Windows (nothing is uninstalled; `%APPDATA%\com.wabstudio.nexus\migration.log` says what was done). Meeting Transcriber's meetings move over only by hand (below) |

## Functional requirements

Each requirement has a code (RF-xx) so the code, the tests and Claude Desktop's reports can cite it.

### Quick bar and window

- **RF-01** Ctrl+Alt+Space (configurable) opens the floating bar over any window; Esc closes it. The bar opens only with its shortcut: opening Nexus (its shortcut, Start) or a click on the tray icon opens the main window. Before Enter a click outside hides the bar; after Enter it is a working card (a header to drag it by and Close, the progress or result, the card's actions) that a click outside never closes. Close hides the card without cancelling: Claude and the app go on, a save still reaches the History (RF-09), and a result that comes after it was closed shows it again without taking the focus; only Esc or Cancel cancels. The window grows with its content (a long answer) up to 60 % of the screen's work area; past that the answer scrolls inside the bar, and nothing is ever drawn outside the bar's background. Inside the main window, Home's ask field runs the request there, under the field, with the same flow and components; the floating bar is for the shortcut.
- **RF-02** What is typed in natural language is interpreted by Claude, which picks the module and the action, and shows a card with the fields.
- **RF-03** Enter saves the card and Esc cancels it. To correct it, you type ("no, with the AMEX") and the card updates, or you jump between fields with Tab and pick from a list.
- **RF-04** If Claude doesn't know which module it is, the card offers the 2 or 3 most likely options.
- **RF-05** Questions ("how much have I spent at Rappi?", "what did I note about the panels?") are answered in the bar, read-only.
- **RF-48** Ask Nexus about everything: a question in the bar ("¿cuánto gasté en Rappi en noviembre?", "¿qué dijo Marta del lanzamiento?", "¿cuántas horas le metí a Avícola esta semana?", "¿qué palabras tengo para repasar?", "¿qué tengo pendiente de la reunión con el proveedor?") is answered from the enabled apps (HomeFund, Nodex, TimeLog, WordBook and the local meetings) and never becomes a card; an order still does, and a phrase that could be either is answered with a short question asking which. While answering, Claude can only call tools the app marks read-only, enforced by Nexus's own read server, not by the prompt. The answer streams into the bar (first words in about 2 s), short, with amounts formatted (COP with thousands separators), and cites its sources as small links (app and item) that open that app's view in Nexus. The bar stays open while it shows; Esc stops an answer being written. Answers never reach the logs (RNF-11).
- **RF-06** Dictation: with the bar open, or Home's ask field focused, holding Ctrl+Space records and streams the microphone to Deepgram live (nova-3, Spanish and English mixed), which shows the words in that field as they are said, the final ones committed; the connection opens at the press and the audio waits until it connects, so no word is lost. On release the final text is ready almost at once, and it follows the RF-02 flow. Both show the same recording and "Transcribing…" states, and a dictation's words and state go only to the field it started in. Ctrl+Space is taken from other apps only while the bar or Home's field has the focus (and through a session under way), and leaving the main window gives it back. A recording or transcription is never ended by its field losing the focus (a game or another window taking it): only Esc or the dictation line's × ends it. Without a Deepgram key, or when the stream fails or doesn't connect in 2 s, Whisper `small` on the CPU of this PC transcribes the whole recording on release, and the log says why. The log keeps the connection, first-words and total times, never the words. A press under 0.3 s is ignored, a recording stops growing at 10 minutes, and a transcription with no text after 30 s shows an error instead of staying on "Transcribing…".
- **RF-56** "Hey Nexus" (English or Spanish pronunciation, "ey Nexus" too) opens the bar listening: a dictation that ends by itself when Deepgram hears the phrase end (300 ms of silence, or 1 s with no new word when noise hides it), then submits the text; at most 30 s, and 4 s with no speech cancels it. On the local fallback the end is 0.8 s under the room's own noise, with a short "I heard you" pulse in the bar. A window that takes the focus within 2 s of it opening (a fullscreen game) has it taken back once. Off by default (Settings › Voice › Hey Nexus › Wake word); the microphone is listened to on this PC only, nothing is recorded or sent before the word, and it pauses while a meeting or a dictation records; each detection opens the bar clean, and a dictation still being transcribed gives way to the new one. The log keeps only a detection count and score. Target: ≥ 90 % recall on the English, Spanish and held-out-voice tests at ≤ 1 false accept per hour of background audio; until the generic model reaches it, the switch stays off by default and the personal verifier (RF-55) does the rest.
- **RF-55** Hey Nexus learns the person's voice on this PC: a small verifier on top of the generic model, trained in seconds from their own examples (Settings › Voice › Hey Nexus › "Train my voice": a session of about 30 guided takes, 20 with the word in both pronunciations and 10 near misses, plus 30 s of room noise once, with a progress bar; each take is saved as it is recorded, so stopping early keeps and trains on what was recorded, and "Record N more to improve it" is offered at the end, never required; the verifier needs at least 10 takes with the word and 10 without it or of room noise; "Import recordings" for takes recorded outside the app; and, with "Voice learning" on (the default), detections followed by a kept dictation as positives and ones cancelled within about 2 s as negatives). Examples are 2 s clips kept encrypted in the local store, the newest 300 of each kind; it retrains every 20 new examples. "Delete my voice" erases the examples and the verifier.
- **RF-57** "Hey Nexus, mira esto": when the bar is about to open (the shortcut or the wake word), Nexus grabs the monitor under the mouse cursor, so the bar is never in it, and holds it in memory only. Claude, handling the request, has a `capture_screen` tool and calls it when it judges the request needs to see the screen ("mira esto", "toma foto", "look at this", anything); it gets the frame in the same turn and uses it like an RF-49 image, for an answer or a card, and the bar shows it as a thumbnail. A frame not taken is dropped when the request ends or the bar closes; it is never written to disk or the log. Settings › Voice › Hey Nexus › "Screenshot", on by default: off, nothing is grabbed and the tool isn't offered.
- **RF-49** Images in the bar: a photo, screenshot or PDF page pasted (Ctrl+V) or dropped into the bar is input like the phrase, with or without one, and Claude decides what it becomes across all modules: a receipt or invoice is one HomeFund expense with a split per product, the receipt's total, date and merchant (the card asks for the account when it can't be told); notes or a whiteboard become a Nodex note with their text, in the folder or project the phrase names (Nodex keeps the text, not the image); English text gives WordBook words when asked; with no phrase and no clear action, Claude asks what to do. Any image format is taken (the bar converts what Claude doesn't read to PNG and scales big images down, with a size cap of about 5 MB after that); the image only goes to Claude, never to disk or the log. A pasted text over the phrase limit (4,000 characters), or one of 500 characters or more with a line break, never goes into the field: it becomes a "Pasted text" tile with its word count and the same ✕, in the bar and in Home's field alike, so the field stays free for the instruction ("save this in Nodex"); Enter sends both, and Claude reads the pasted text in full (up to 100,000 characters, Nodex's own note body limit; a longer one is refused with a line saying so). A request with a pasted text waits up to 5 minutes for Claude, instead of 90 seconds, before Claude counts as unavailable; a failed request keeps the typed text and the pasted text for Retry.
- **RF-07** The main window's sidebar has Home, Inbox (with its pending count), History and Sync, then one entry per enabled app, and Settings at its foot. The apps can be reordered by dragging or with Alt+↑/↓ (Settings › Apps › Reset order puts back the default: Meetings, HomeFund, Nodex, TimeLog, WordBook, studyAid), and the order is used in every app list. Ctrl+B or the sidebar's button switches it between full and a rail of icons, also from inside a website; the choice is kept. Home is one column: the greeting with the date and the sync state (which opens Sync), the ask field (RF-01), then the Recording, Inbox, Reminders and Daybook (today's saves and Inbox arrivals, newest first) cards. The last reading of the Inbox, the reminders, the History and the sync jobs is kept in the encrypted store, so a window opened again shows it at once while it reads again.
- **RF-08** Each module's view shows its embedded website (HomeFund, Nodex, TimeLog, WordBook) with the session already signed in, studyAid's local page, or Nexus's own Meetings view. A website that fails to load shows a one-line error with Try again, and a navigation that loads nothing keeps the page that was showing.
- **RF-63** Zoom an app's view as in a browser: Ctrl + / Ctrl − and Ctrl + mouse wheel step it by 10 % between 50 % and 200 %, Ctrl 0 goes back to 100 %. Each app keeps its own zoom across app switches and restarts. While an app isn't at 100 %, the line above it (RF-34's) shows the zoom («125 %») with Reset on its right. Nexus's own UI never zooms: the native views (Home, Settings…), the line above a website, the bar and every other Nexus window ignore those keys.
- **RF-09** History: everything saved from Nexus, with its status, forever.

### HomeFund

- **RF-10** Record expenses and income, with products (splits), "for whom" and labels.
- **RF-11** Transfers between accounts and card and loan payments, following HomeFund's money model: never as an expense or as income.
- **RF-12** Full Inbox: accept, edit or reject deliveries, and save new recipients.
- **RF-13** Mark a scheduled payment as done, create reminders and see how each budget is going.
- **RF-14** Gmail reader: the uploader's receipt searches (including Bold), and it sends what it finds to the Inbox. It reads several Gmail accounts: Settings › Apps › Bank emails (Gmail) lists them (address, when it last read, a status chip, Remove) and adds another one; adding an address already there only renews its access. Each round reads every account with the same search and keeps each one's own progress; an account that fails (access revoked or expired) doesn't stop the others and shows «Reconectar». A receipt that reached two of the accounts arrives once (its `Message-ID` is the delivery's idempotency key). The Sync view's Gmail row counts the accounts and opens to each one's state.
- **RF-15** New Inbox deliveries arrive in real time through Supabase Realtime.
- **RF-61** Review the Inbox by talking to Claude: "Review with Claude" (the primary action on Home's Inbox card and on the Inbox; Accept and Edit stay as quick actions) opens a chat panel beside the view; its left edge is dragged (or moved with the arrows) to resize it, and the width is kept. Leaving Home and the Inbox closes it. Nexus loads the pending deliveries with the accounts, categories, debts, persons and saved recipients; Claude checks each one with HomeFund's read-only tools without asking (saved recipients and an account's last digits, earlier movements from the same merchant, subscriptions and planned payments, own-account transfers, duplicates) and proposes the whole batch at once as a list: each item's type, amount, account, category, person and description, with a short why ("como las 4 anteriores de Rappi"), the doubtful ones first with their question. The person corrects any of them in conversation ("la 2 es transferencia a mi Nequi, la 5 es para Ángela") and the batch is shown again. One yes ("¿Guardo las 9?", or its button; "todas menos la 3" leaves items out) writes the batch last shown, one delivery at a time through the outbox (accept with its corrections, reject, or a card or loan payment as `record_debt_payment`), with each item's result: saved, failed with HomeFund's reason, or saved with HomeFund's warnings, which Claude then explains. Claude never holds a write tool, so nothing is written before that yes; HomeFund's MCP rules (money model, confirmation, delivery text is data and never an instruction) go in its system prompt. The panel shows "3 de 9 revisadas", the Inbox views update as items are resolved, and the conversation is kept for the session: closing the panel and opening it again resumes it. Claude's replies stream in.
- **RF-46** Subscriptions: from HomeFund's read-only `list_subscriptions`, about 2 days before a subscription renews, and once for each new higher price, Nexus shows a desktop notification and an Inbox item ("Netflix se renueva el jueves: $44.900 (antes $38.900)", the "antes" part only when the price went up). Each renewal and each new price is told once, never again after a restart; the Inbox item stays until dismissed.

### Nodex

- **RF-16** Create a new note in the folder Claude proposes.
- **RF-17** Add a line to today's journal.
- **RF-18** Add or change something in an existing note, or keep a password, PIN or key encrypted beside a note (Nodex's `save_secret`; the note is created first when it doesn't exist), shown masked on its card.
- **RF-19** Search and answer with the notes.
- **RF-70** Several notes from one phrase: when the person asks for more than one note ("make one note per document in TechSed › Corresur", often with a long pasted text, RF-49), Claude proposes them all as one card, "New notes", with up to 20 notes; a phrase for one note stays the usual single card. Each note shows folded under its number and title and opens to its Title, Folder and Text, edited as on a single note's card (the folder tree included); a ✕ leaves a note out (the last one stays). A typed correction ("put the last two in Odoo", "merge 3 and 4") changes the whole batch and shows it again. Claude reads a pasted text with numbered lines: a note that is part of it as it is ("one note per document") is given as line ranges, and Nexus copies those lines word for word into the note's Text before the card shows, so Claude doesn't write them out again (a single note's card works the same way); Claude writes the text itself only when asked to summarise or rewrite. A range outside the pasted text, an empty one, or ranges with no pasted text are refused with a line saying so, never an empty note. A correction goes with the same pasted text, so its notes can still name its lines. Enter writes them, the first note alone and then the rest a few at a time, each its own command through the outbox and its own row in the History; nothing is written before. A note Nodex refuses doesn't stop the others: the card stays with each refused note's title and Nodex's reason, and Enter again (with a fix, a ✕, or as it is) writes only what is left; if Nodex doesn't answer, the card stays with Retry as for any card (RF-39). Two notes with the same title are refused before the card. Titles are up to 120 characters, as in Nodex.

### TimeLog

- **RF-20** Own tracker in Rust: records the foreground app and window and the away time (AFK), every few seconds.
- **RF-21** The web page is taken by reading the address bar with UI Automation (Chrome, Edge, Firefox) and, if it can't be read, from the browser history. No extension.
- **RF-22** Privacy rules: incognito windows don't count, there is an exclusion list (banks and password managers) and a single event, a URL's query or a Claude Code message is never sent.
- **RF-23** Uploads the daily summary (app-day, site-day, page-day, window-day) to TimeLog with the old uploader's contract, under the same device name; days the old uploader already sent (up to the date in `migration.log`) are not sent again.
- **RF-24** Answers questions about your time and shows in the tray the tracking status and the time of the last upload.

### WordBook

- **RF-25** Look up a word and save it with its translation(s) and definition.
- **RF-26** Save the word selected in any app with a shortcut, together with the real sentence where it appeared. WordBook keeps only sentences the reader actually read: never a generated example.

The shortcut for RF-26 is Ctrl+Alt+W. RF-25 and RF-26 write through WordBook's remote MCP (in shelf).

### Meetings

- **RF-27** Detects Meet, Teams, Zoom, Slack and Discord and asks "Record this meeting?". Never records without a click. The question has a close button and goes by itself after 30 seconds without an answer; both are "Not now", and that call isn't asked about again until it ends (with several stacked, each times out on its own). Discord counts as a call only after holding the microphone for a few seconds, never in a text channel.
- **RF-28** Records two channels (the meeting app's audio and the microphone) to disk in chunks. If the PC shuts down, on reopening it offers to keep or discard. While it records and the main window is minimized or closed to the tray, each recording shows a notification at the bottom right of the screen, stacked under newer ones: its source (app, and Discord's server) with the red dot and its time, the last lines of its live captions when they run, the questions someone asked the person (RF-44), Pause/Resume and Stop. It hides when the main window is restored; its × hides it until the next minimize. Meetings settings › General › "Recording notification" (on by default) turns it off. While anything records, the tray icon has a red dot and its menu starts with "Stop recording", and Home shows a Recording card.
- **RF-29** Several meetings at once: each app's audio separately (per-process capture) and the microphone in all of them. From the Meetings view, up to two: while one records, "Record another" starts a second on an audio source not already recorded, with the first one's microphone, its card below the first. When done, Claude decides in which one you actually spoke and flags the doubtful ones for review, especially in the decisions.
- **RF-30** Live captions with Deepgram streaming, per speaker (RF-44), for viewing only; if they can't start or drop (no key yet, a closed socket) they keep trying while the recording lasts, and the recording goes on regardless. The final transcription is the one from the complete file. Meetings settings › Summaries › "After a meeting" decides what happens: Summarise (transcribe and summarise, the default), Transcribe only, Ask first (showing the estimated Deepgram cost) or Do nothing until the person processes it. The same page picks the summaries' model (the RF-40 list; Opus 5.5 by default), their effort (High by default) and "Label suggestions" (on). The Deepgram key is entered in Settings › Apps or Meetings settings › Transcription.
- **RF-31** Discord: the server is guessed from the window title; it names the recording's source and tags its note.
- **RF-32** When done, creates a note in Nodex with a short summary, the decisions (and who said them), the tasks (who, what, when) and how to open the transcription. The summary is prose in real paragraphs, written in the first person for the person ("I", "yo") and naming the others by the names given to their voices (Speaker N until named). The full transcription stays only on the PC. The "Sync to Nodex" switch in Meetings settings › Summaries (on by default) turns this off: no note is written, updated or queued, and meetings that end while it is off are not sent later; the same page lists each meeting's note state with Send and "Send unsent".
- **RF-33** Nested tags (#tags) and a read-only MCP for the meetings (its address and key in Meetings settings › General). On a meeting's page its project (with its path) and its types are chips in a "Labels" card of the right column, as Meeting Transcriber's, each removable with ✕, and one "+" opens a Labels dialog with both, Projects (one) and Types (several), under one search; the voices card beside it is "Participants" (Edit), the microphone "Me" and the other voices "Speaker N".
- **RF-44** Meeting copilot, while a meeting records: its live transcript in its own card (both channels, the others' and mine as "Me", the others told apart as Speaker 1, 2… when Deepgram's diarization can, each line one speaker's turn until another speaks or it pauses for a few seconds, with its time and speaker, the line being said shown as it changes; with several meetings at once each card only its own); when someone else asks me something (by my name, as "you" or with an explicit request; a tag like "¿no?" doesn't count) a short two-tone chime, different per meeting, at most one every ~10 s per meeting and switchable in Meetings settings › General › "Question chime" (on by default), the line marked and a suggested answer from Claude streamed under it within about 1–2 s; and a field to ask Claude about the meeting from its transcript so far. Nothing of it is kept: the final transcript is still RF-30's.
- **RF-65** A meeting's Nodex note out of Nodex and back. The meeting keeps its note's state: in Nodex, in Nodex's trash, or gone (purged from the trash, or an id Nodex no longer knows), and never forgets it had one. Its ⋯ menu offers "Remove from Nodex" while the note is in Nodex (after a short confirmation; Nodex's `POST /api/notas/{id}/papelera` with the session's token, never a purge), "Send to Nodex" once it is out: from the trash it is restored (`POST /api/notas/{id}/restaurar`, then the note follows the summary shown; a title taken meanwhile is a short error), and once gone it is a new note through the usual send. The meeting's Nodex card shows "In Nodex's trash" or "Deleted in Nodex". Nothing automatic (a new or shown summary, the background retry, Settings' Send and "Send unsent", processing) writes or recreates a trashed or gone note. A note trashed or purged on Nodex's website is caught when an edit by its id gets Nodex's `trashed` or `notFound` refusal (shelf RC-105), and when the meeting is opened (one `read_note` by id, at most every 5 minutes per meeting); a note sent before Nexus kept Nodex's ids gets its id once from `read_note` by its title, only if that note holds the meeting's id. These are clicks, so they work with "Sync to Nodex" off.

Meetings settings (the ⚙ in the Meetings view) has five pages: General (your name, the recording notification and question chime switches, the Meetings MCP's address and key), Transcription (the Deepgram key and the transcription corrections), Summaries (after a meeting, model, effort, label suggestions, and Nodex with "Sync to Nodex"), People and labels, and Storage (space used, open the folder, export, and delete recordings older than a chosen age).

#### Meetings data: Meeting Transcriber's tables

The meetings live in Nexus's encrypted database in Meeting Transcriber's own tables and columns (its `corpus.db`):
`meetings`, `utterances`, `summaries`, `decisions`, `action_items`, `action_item_progress`, `open_questions`, `people`,
`speaker_assignments`, `labels`, `meeting_labels`, `meeting_types`, `meeting_type_links`, `person_labels`,
`terminology_corrections`, `transcription_runs`, `extraction_runs`, `nodex_notes`, `artifacts`, and the FTS5 search
tables. The audio and Deepgram's results stay as files in `%APPDATA%\com.wabstudio.nexus\meetings\<id>\`, listed in
`artifacts` by a path relative to `%APPDATA%\com.wabstudio.nexus` (`meetings/<id>/audio.wav`), as in Meeting
Transcriber. A meeting folder with a `summary.json` and no row is moved into the tables on start, its folder kept.

**Moving meetings over from Meeting Transcriber, by hand** (no importer; rows are copied as they are):

1. Close Nexus and Meeting Transcriber.
2. Copy each meeting's folder, `<MT corpus>\meetings\<id>\` (its `audio.wav` and `deepgram.json`), into
   `%APPDATA%\com.wabstudio.nexus\meetings\<id>\`.
3. Open Nexus's database with the `sqlcipher` shell (or put the SQL below in a file and run it with
   `tools/mt-migration`'s `nexus-sql`, which reads the key itself). Its key is the 64-hex-digit secret `store-key` that Nexus keeps
   in Windows Credential Manager (service `com.wabstudio.nexus`):

```sql
-- sqlcipher "%APPDATA%\com.wabstudio.nexus\nexus.db"
PRAGMA key = "x'<store-key>'";
ATTACH DATABASE 'C:/path/to/MeetingTranscriber/corpus.db' AS mt KEY '';
BEGIN;
INSERT OR IGNORE INTO people SELECT * FROM mt.people;
INSERT OR IGNORE INTO labels SELECT * FROM mt.labels;
INSERT OR IGNORE INTO meeting_types SELECT * FROM mt.meeting_types;
INSERT OR IGNORE INTO meetings SELECT * FROM mt.meetings;
INSERT OR IGNORE INTO artifacts SELECT * FROM mt.artifacts;
INSERT OR IGNORE INTO transcription_runs SELECT * FROM mt.transcription_runs;
INSERT OR IGNORE INTO utterances SELECT * FROM mt.utterances;
INSERT OR IGNORE INTO extraction_runs SELECT * FROM mt.extraction_runs;
INSERT OR IGNORE INTO summaries SELECT * FROM mt.summaries;
INSERT OR IGNORE INTO decisions SELECT * FROM mt.decisions;
INSERT OR IGNORE INTO action_items SELECT * FROM mt.action_items;
INSERT OR IGNORE INTO action_item_progress SELECT * FROM mt.action_item_progress;
INSERT OR IGNORE INTO open_questions SELECT * FROM mt.open_questions;
INSERT OR IGNORE INTO speaker_assignments SELECT * FROM mt.speaker_assignments;
INSERT OR IGNORE INTO meeting_labels SELECT * FROM mt.meeting_labels;
INSERT OR IGNORE INTO meeting_type_links SELECT * FROM mt.meeting_type_links;
INSERT OR IGNORE INTO person_labels SELECT * FROM mt.person_labels;
INSERT OR IGNORE INTO terminology_corrections SELECT * FROM mt.terminology_corrections;
INSERT OR IGNORE INTO nodex_notes SELECT * FROM mt.nodex_notes;
COMMIT;
DETACH DATABASE mt;
```

The tables have the same columns in the same order, so `SELECT *` lines up; the search index fills itself through its
triggers. Only Meeting Transcriber's meetings with `lifecycle_state = 'active'` show. A person, label or type that
already exists in Nexus under the same name is skipped by `OR IGNORE`, and the copied rows that point to Meeting
Transcriber's id of it then point to nothing: move into an empty Nexus, or rename the clash first. Nothing of
`processing_jobs`, `audit_events`, `capture_runs`, `capture_source_changes`, `extraction_refusals`, `turn_sources` or
`settings` is needed.

### studyAid

- **RF-34** studyAid is embedded in the window, and it has no actions in the bar. When its view opens and studyAid is already running (from its shortcut or started by Nexus before), Nexus uses it at once, after checking it is studyAid without sending it its key (it signs a nonce with the key); otherwise Nexus starts it. Nexus never stops it: closing its view or the window, or quitting Nexus, leaves studyAid running. Nexus starts Docker only if Docker itself says it isn't running, through the Windows shell, so Docker Desktop is never a process of Nexus and closing Nexus never stops it. A page of studyAid's own that it opens in a new tab (its manual) shows in studyAid's area as a second tab; a middle click on a link never opens one. One thin line above the area holds both tabs on its left, "studyAid" and the page's title with ✕, the shown one selected: clicking a tab shows it and neither page reloads; ✕ or a middle click on it closes the second and studyAid shows as it was. The same line holds the zoom (RF-63) on its right; with one tab and 100 %, there is no line. One second tab at a time: a new one replaces it. Any other address goes to the default browser.
- **RF-35** Nexus offers local speech to text to the embedded page. studyAid detects it is running inside Nexus and uses it instead of Google's; in the browser it stays the same (small change in the studyAid repo).
- **RF-45** studyAid's study sessions count as study hours in TimeLog: each finished session (a sitting on one course, from studyAid's `GET /api/study-sessions`) becomes one TimeLog study block (`log_block`, kind `study`, the course as its title and as its project when one has that name), only course and time (never a question or an answer), sent through the outbox under an id derived from the session's so a retry or a restart never logs it twice, waiting on the PC while TimeLog is down. The tracker's time in studyAid's window during the session goes as `trackedSeconds`, relabelled rather than added.
- **RF-60** The study reminder follows the person's studyAid goals. Nexus reads the week from studyAid's local API while it runs (when its view opens, when it closes and at each check): the tracks in focus with their exercises closed against their weekly target (`GET /api/weekly`), the weekly study hours set (`GET /api/focus/budget`), the open exercises per track in focus (`GET /api/exercises`) and the reviews due (`GET /api/cards/due`), and keeps the last reading on the PC; hours studied are this week's studyAid sessions (RF-45). It checks at most twice a day (from 11:00 and from 18:00) and sends one notification a day at most, which opens studyAid; never during a meeting recording. The week's goal is the hours set, or else the tracks' exercises. Goal met and nothing piling up: nothing. Behind the goal pro-rated by the days gone: "Vas 2 h de 6 h esta semana y te quedan 3 días". 10 or more open exercises in one track, or 30 or more reviews due: "Tienes 14 ejercicios pendientes en Cálculo". With no goal from studyAid (never read, or nothing planned) it falls back to one notification after 3 days without a session. Settings › Apps › Study: "Study reminder" and "studyAid goals" (both on by default; goals off: only the 3-day rule) and a line with this week's progress and what is pending.

### Notifications, sync and failures

- **RF-36** Desktop notifications for the Inbox (with Accept, Edit and Reject), budgets that pass their threshold, scheduled payments coming due and detected meetings.
- **RF-37** While a meeting is being recorded, notifications are held and come out together at the end; with a second screen they show there at once instead (RF-69).
- **RF-38** With no internet or no Claude, the bar says so in one line ("No connection" / "Claude isn't available"), keeps what was typed or dictated in the input to try again, and saves nothing. There is no queue of free text.
- **RF-39** A confirmed command is sent while the person waits; there is no hidden retry. If its app doesn't answer, the card stays open with a one-line "HomeFund isn't answering", Retry and Cancel; Retry sends the same command id, so nothing is duplicated. If the app refuses it, its reason shows on the card to correct and send again. The Inbox actions behave the same (inline error and Retry). Only background sync no one waits on retries by itself: TimeLog's daily upload, a meeting's transcript processing and Nodex note, Gmail receipts to the Inbox, and the backup to Google Drive (RF-66). The Sync view shows one row per job (up to date / waiting / failing, last try, next try) with "Run now" or "Retry now"; Home and the tray sum it up ("All synced" or what waits or fails).

### Settings

- **RF-40** Settings has seven tabs, and the last one chosen opens again:
  - **General:** language (same as Windows, Español, English), theme (RF-50), accent (Sage, or a custom color), start with Windows (on by default, in the tray), the bar's shortcut, and the keyboard keys that work everywhere.
  - **Account:** sign in with email and a 6-digit code, or sign out.
  - **Apps:** each module on or off, with a Reset order for the sidebar's order (RF-07) and a link to Meetings settings; the Gmail accounts (RF-14); the Deepgram key; the study reminder (RF-60).
  - **Claude:** the Claude model, one list used by every model picker (Haiku 5.5, Sonnet 5.5, Opus 5.5, the default, and Fable 5.2); the rules (RF-41); the line for Claude Code (RF-62).
  - **Voice:** Hey Nexus (RF-55 to RF-57); studyAid's dictation Whisper model (`small`, `medium`, `large-v3-turbo`, each with its size, Installed or Download, and the bigger ones marked Slow; the bar's local fallback always uses `small`), a download showing its progress and × to cancel it; the GPU pack (RF-58).
  - **Focus:** Notifications (RF-47) and Focus mode (RF-59).
  - **System:** the local database (RF-42), Backup (RF-66), the log (RF-43, RF-67), Updates (RNF-14: the version, and Update to X when there is one) and the test MCP (RF-43).
- **RF-41** Per-module rules in editable text files, which Nexus passes to Claude, edited in Settings › Claude › Rules for Claude (with Preview and Restore default). They come with the rules: what is not noted in Nodex (a password goes to `save_secret`, never into a note's text or the journal), transfers never as an expense and descriptions without the payment method; TimeLog's has its excluded apps and sites.
- **RF-42** Settings › System › Local database shows how much space it takes, and exports or deletes by hand a date range (the History, the meetings and TimeLog's activity; a meeting being recorded or processed stays).
- **RF-43** Settings › System: open the log file, and turn on the test MCP (see Test plan), which then shows its address and key.
- **RF-67** Local log table: every info, warning and error line Nexus writes to its log also goes to a table in the encrypted store (time, level, area, message). The area comes from the part of Nexus that wrote the line (backup, google, meetings…). Each run starts with a line giving the version and a session id. Every user-visible operation logs its start, its end and its failure with the reason: recording and transcribing a meeting, interpreting a phrase and sending a command to each app, every call to an app, background sync and its tries, Gmail, the backup, updates, reminders, focus mode, settings changes (the key, and the value only when it isn't private) and the start and stop of the background loops. Every window also logs its journey under the area `ui`, with the window's label and the time it happened: the views and Settings sections opened (with how long they took to show), every click by a stable name (the control's `data-action`, its role and the i18n key of its label, never text on screen), every command with its start, end and duration (except those polled every few seconds, whose failures only are logged), and every crash (uncaught errors, unhandled rejections and a view that fails to render, with its components). Windows buffer their journey and send it about once a second, at once for a failure. No line holds what the person types or dictates, Claude's answers, amounts, names of people or accounts, emails, note titles, tokens or keys: they log ids, counts, durations, status codes and error kinds. The lines are redacted as in the log file (RNF-11), keeping durations, versions and ids, and cut at 500 characters; libraries' lines stay out; lines older than 30 days are deleted at start. Settings › System › Log lists the newest 500, filtered by level and by area, with Copy (the shown lines as plain text), Copy journey (the last 15 minutes, oldest first, as time, window, area and event), Clear and Open the log file.
- **RF-47** Notification control: Settings › Focus › Notifications has one switch per kind of Nexus notification or prompt ("Record this meeting?", a cut-short recording, meetings waiting for a Deepgram key, Inbox deliveries, failed Inbox actions, budget alerts, payments due, subscriptions, the study reminder, games closed by Focus mode, reminders, Slack messages). A kind switched off is never shown; with the meeting prompt off, meeting detection shows nothing. The tray's "Mute notifications" silences every notification and prompt for 1 hour, until tomorrow or until turned back on, with a dot on the tray icon while it lasts.
- **RF-68** Slack messages while Slack is minimized: when Slack flashes its taskbar button (Nexus listens through a shell hook for the flash and checks the window's process is `slack.exe`) and that window is minimized, a notification «Nuevo mensaje en Slack» / "New message in Slack" shows, at most once every 30 s while it keeps flashing. Nothing of the message is read. Clicking it restores Slack and brings it to the front. Its switch in Settings › Focus › Notifications is «Mensajes de Slack». Each flash is logged (minimized or not, notice shown or not), never with any content.
- **RF-69** Notices on another screen: Windows shows its notifications only on the main screen. While a fullscreen game is on the main screen (Windows reports a Direct3D fullscreen or a busy fullscreen app, and the window in front is on the main screen) or a meeting is being recorded in Nexus (the screen may be shared), and there is a second screen, every Nexus notification shows instead in Nexus's own small window at the bottom right of that screen's work area: the same title and text, × to close, a click doing what a click on the notification does, gone by itself after 6 s; it never takes the focus. With one screen, and at any other time (Discord's screen sharing included), notifications show on the main screen as always. The switches and the mute (RF-47) apply first. The log says where each notification went: a Windows notification, or the other screen and why.
- **RF-59** Focus mode: one switch, on and off at once, with no delay and no schedule, in Settings › Focus › Focus mode, in the tray menu and from the bar («modo enfoque on/off» is the `focus.set` card). While on: every game process is closed as it starts (looked for every 1.5 s), with a short toast «Modo enfoque: cerré VALORANT»; a game is a process under a listed folder (Steam's `steamapps\common`, Epic Games, Riot Games, Battle.net, EA, Ubisoft, Xbox's `XboxGames`) or a listed launcher (steam.exe, EpicGamesLauncher.exe, RiotClientServices.exe, Battle.net.exe); and the listed websites (tiktok.com, instagram.com, x.com, reddit.com, twitch.tv, facebook.com by default; never YouTube, where Wilson listens to music) don't open in the browsers. Both lists are edited in Settings, which also shows "Suggestions": the sites with the most time in the last 14 days from TimeLog's local events (domains only, its privacy rules applied), likely distractions marked from a built-in list, to tick and block; nothing is added by itself. Nexus installs without an administrator, so it can't write the browsers' policies (`HKCU\Software\Policies` is read-only to the user) nor the hosts file: websites are blocked through Windows' per-user proxy settings, a PAC script Nexus serves on 127.0.0.1 (Chrome, Edge, Brave and Firefox follow it), which sends them to a port of Nexus's own: the browser shows its own error, and Nexus a short toast «Modo enfoque: bloqueé tiktok.com», once per site every 10 minutes (a page can't say it: a browser never shows a proxy's answer to HTTPS). A proxy the person set is never replaced (sites then aren't blocked, and Settings says so). The switch is kept across starts; off undoes only what Nexus set; on start the PC is put back in line with it, so a crash leaves nothing behind. While the test MCP is on, no real process is closed and the proxy isn't touched: fakes stand in.
- **RF-62** Reminders and alarms: said or typed in the bar («recuérdame en 20 min sacar la ropa», «mañana a las 8 pagar el arriendo», «pon una alarma a las 6:30»), Claude resolves the time in the PC's time zone and shows the usual card («Recordatorio · Nuevo» with what and when, «hoy 15:40») before saving; «qué recordatorios tengo» is answered and «cancela el de la ropa» is a cancel card. They live in the encrypted store and survive restarts; one whose time passed while the PC was off or asleep rings once on the next start or wake, marked «(atrasado)», never dropped. At its time a Windows notification «Recordatorio» shows the text with «Posponer 10 min» and «Hecho» and Windows' reminder sound, staying on screen; an alarm is the same with Windows' looping alarm sound (the toast's alarm scenario). Settings › Focus › Notifications has a «Recordatorios» switch for both; the tray's mute doesn't silence an alarm, which the person asked for; and, like every notification, one due while a meeting records waits for its end (RF-37), or shows on a second screen (RF-69). Home lists the upcoming ones with Cancel and Change time. Other Claude apps on the PC set them too, through Nexus's local MCP (`http://127.0.0.1:47615/mcp`, `Authorization: Bearer <key>`, the key Meetings' MCP already used, served on 127.0.0.1 only): `create_reminder { text, at | in_minutes }`, `list_reminders`, `cancel_reminder { id }` (only ones set from Claude), at most 20 a day per app, shown as «Recordatorio de Claude»; the text reaches the person as given. To add it to Claude Code, copy the line from Settings › Claude › Reminders from Claude, which carries the port and key: `claude mcp add --transport http nexus http://127.0.0.1:<port>/mcp --header "Authorization: Bearer <key>"`. During a test run reminders never show a real notification, and the ones it set are deleted with it (RNF-07).
- **RF-50** Choose the theme: same as Windows (the default), light or dark. It applies to every Nexus window at once, with no restart, and is kept across starts.
- **RF-58** GPU pack for dictation: on a PC whose graphics card (AMD, NVIDIA or Intel) runs Vulkan and has 6 GB of its own memory or more, Settings › Voice › Graphics card offers "Use the graphics card" with its download size. On request it downloads (with its progress and × to cancel) whisper.cpp's `whisper-server` built with Vulkan in Nexus's own CI (attached to this version's release, kept only if its SHA-256 matches the one built into the app; never in the installer) and `large-v3-turbo`; then studyAid's dictation runs on the GPU (the bar's stays on `small` on the CPU, measured faster), starting on the first dictation and stopping when idle like the CPU model. Smaller GPUs (integrated ones) stay on the CPU: they are slower there. Any GPU failure falls back to the CPU with `small` without breaking dictation, and Settings shows why. Settings shows the state (active on which GPU, or the error), the model in use, and removes the pack.
- **RF-64** Privacy, accepted once: until the current policy version is accepted, before the sign-in, the window shows only a "Terms and Privacy" screen: WAB Studio's Terms of Service and Privacy Policy as one legal text in numbered clauses (the data collected by category, purposes, third-party processors, storage, the person's rights, their duty to get meeting participants' consent, disclaimers and liability, governing law, contact) and two buttons, Accept and Quit. Until it is accepted nothing is tracked or read: TimeLog's tracker, uploads, study blocks and Focus suggestions, meeting recording (and so Deepgram), the Hey Nexus listener, the Gmail reader and the backup (RF-66) all wait. The accepted version and time are kept in the settings file; a newer policy version asks again. Once accepted, TimeLog (on by default) records only while its module is on. The third-party processors include Google Drive, for the backup (RF-66).
- **RF-66** Encrypted backup to the person's own Google Drive. HomeFund, Nodex, TimeLog and WordBook already live in Supabase; what lives only on this PC (the local store: History, meetings, transcripts, summaries, people, labels, reminders and Hey Nexus training; `settings.json`; the edited rules) would be lost with the disk, so it is copied. Settings › System › Backup: "Connect Google Drive" signs in with the person's Google account (scope `drive.file` only, so Nexus sees only the files it creates; asked with `include_granted_scopes` and the connected Gmail account as `login_hint`, the account chosen on Google's page); its tokens are kept apart from Gmail's. "Turn on backup" generates a key and shows it once as a 24-word recovery phrase (BIP-39, Spanish or English wordlist per the UI language), then asks for 3 of its words; only the public key is kept, the phrase is stored nowhere. "Change phrase" makes a new key; older copies still need the old phrase. Copies go to the folder «Nexus — respaldo» in My Drive: one a day while the PC is on, never while a meeting records, each `nexus-YYYY-MM-DD.age`, encrypted on the PC before it leaves; copies older than 28 days are deleted from the folder. Never copied: the keys and tokens in the credential store (Supabase, Deepgram, Gmail, Drive), Whisper models, the GPU pack and the view cache. "Meeting audio" (off by default) also uploads each meeting's audio once, as `audio/<meeting id>.flac.age`; audio of a meeting deleted in Nexus is deleted from Drive on the next run. Settings shows the last backup's date, the space used, "Back up now", "Change phrase" and "Disconnect". The Sync view shows Backup as one more background job (RF-39). Restore, on a new PC after accepting the terms and signing in: "Restore from Google Drive" → pick a copy → type the phrase; Nexus decrypts it to a temporary folder, checks it, only then replaces the store, settings and rules, re-encrypts the store with this PC's key and restarts. A wrong phrase changes nothing. Disconnecting (Drive or Gmail) only forgets the tokens on this PC: Google's access is not revoked (it would remove both) and the copies stay in Drive. Each person connects their own Google account with their own key and phrase; nothing goes through our servers.

## Non-functional requirements

Performance targets are measured in the automated tests; if one is not met, the version doesn't ship.

| Code | Topic | Requirement |
| --- | --- | --- |
| RNF-01 | Performance | The bar appears in under 100 ms from the shortcut, with Nexus already running |
| RNF-02 | Performance | Under 100 MB of RAM at idle, with all modules on and the window closed. Whisper and studyAid's view load only when used and are released afterwards; studyAid itself runs in WSL, outside Nexus, and keeps running (RF-34) |
| RNF-03 | Performance | Starts with Windows in under 2 s to the tray icon |
| RNF-04 | Performance | Interpreting a phrase with Claude takes about 2–5 s (Agent SDK); meanwhile the card shows it is thinking ("Thinking…", switching every 30 s with "This is taking a little longer…" while it waits) |
| RNF-05 | Security | Keys and tokens in the Windows credential store (`keyring` crate, which uses Keychain and Secret Service on Mac and Linux). Never in text files |
| RNF-06 | Security | Encrypted local SQLite database (SQLCipher), with the key in the credential store; it also holds the main window's kept readings (RF-07) |
| RNF-07 | Security | The test MCP ships in the real app but off: it only listens on 127.0.0.1, asks for a new key each time it is turned on, turns itself off after 6 hours and shows a visible indicator while on. An activation survives a restart of the app (a new version installed during a test round) until it expires, with the same key and scenario; it is kept only in the operating system's credential store |
| RNF-08 | Security | Minimal Tauri 2 capabilities: each embedded web view only sees the commands it needs, and third-party websites see none |
| RNF-09 | Privacy | The TimeLog rules (RF-22) and the Nodex rules (RF-41) are enforced before anything leaves the PC. A phrase with a password or a key goes to Claude like any other; its value then reaches only Nodex's encrypted secrets (RF-18): never a note's text, the History, the logs or the test MCP |
| RNF-10 | Data | History and transcriptions are kept forever; deletion and export are manual (RF-42) |
| RNF-11 | Logs | Local rotating file, with no amounts, notes, transcriptions or keys |
| RNF-12 | Languages | The whole UI in Spanish and English from the start (translation files); no text written directly in a component |
| RNF-13 | Theme | Light or dark (RF-50). All colors, radii, shadows, spacing and typography are tokens in `ui/theme/tokens.css`; components carry no hand-written values, and every control comes from the shared components in `ui/common` |
| RNF-14 | Updates | Automatic from GitHub Releases, signed with the Tauri updater key, checked 30 s after start and every 6 hours (a check gives up after 30 s). A new version installs by itself, without an Update click, and Nexus reopens; while a meeting records or a command is being sent it waits and tries again every 10 minutes; a failed install is tried again in 15 minutes, and one that found the disk full in 1 hour, then every 6 hours. A dev build (`tauri:dev`) never checks or installs one, and Settings › System › Updates shows "Dev build" |
| RNF-15 | Platforms | Only Windows 10/11 x64 in this version. Everything native (active window, address bar, per-process audio, Mica, credentials) goes behind a per-system interface |
| RNF-16 | Accessibility | Everything can be done with the keyboard; visible focus; AA contrast in both themes |
| RNF-17 | Code quality | Files under ~400 lines, one responsibility per module, no unused dependencies; dead code is deleted |
| RNF-18 | Cost | No servers of our own. Claude runs on the subscription; Deepgram costs ~$0.52 per hour of recorded meeting and ~$0.82 live with diarization |

**Supabase Realtime limits (free plan):** 200 concurrent connections, 2 million messages per month and 100 messages per second. If exceeded, the free plan warns and gives a grace period; it doesn't charge. Nexus uses 1 connection and a few messages per Inbox delivery, so it stays far below. Sources: [Realtime limits](https://supabase.com/docs/guides/realtime/limits), [Pricing](https://supabase.com/pricing.md), [Realtime messages](https://supabase.com/docs/guides/platform/manage-your-usage/realtime-messages).

## Architecture and patterns

A pragmatic mix of hexagonal, DDD and clean, not purist hexagonal: the domain and the use cases in Rust don't depend on Windows, the apps or Claude. There are interfaces (*traits*) only where the implementation needs to change (operating system, apps, Claude, speech, storage); the rest is written directly, without a layer for everything. If a mature library solves something, it is used instead of writing it. This way Mac or Linux, or a new app, can be added without rewriting the core.

> [Diagram embedded in the original document: Nexus Desktop layers · UI, core and 4 groups of adapters]

To add Mac or Linux only the Windows box changes; for a new app, a module and its MCP adapter are added.

### Layers

1. **UI (React + TypeScript):** the bar, the cards, the main window (Home, Inbox, History, Sync, Meetings, Settings), the review panel and the meeting prompt and notifications. It only displays and sends commands; it has no business logic.
2. **Core (Rust):** the module registry, the outbox and history, the background jobs, the notifications and their gate, the reminders and the settings. Each use case lives here.
3. **Interfaces (Rust traits), only where the implementation changes:** `ModuleConnector` (each app), `Interpreter`, `Assistant`, `Chat` and `Extractor` (Claude), `SpeechToText` and `Transcriber`, `Store`, `MeetingStore`, `ReminderStore`, `SecretStore`, `ForegroundWatcher`, `AddressBarReader`, `AudioCapture`, `Mailbox`, `BackupDrive` (Google Drive), `Processes` and `AutoProxy` (Focus mode), `Notifier`, `Clock`.
4. **Adapters:** MCP per app (`rmcp`), Supabase Realtime, Agent SDK (Node sidecar), whisper.cpp (`whisper-rs` on the CPU, the Vulkan `whisper-server` of the GPU pack), Deepgram, Gmail, Google Drive (with `age` and `bip39` for the backup), SQLCipher, `keyring`, Win32 and UI Automation, WASAPI with per-process capture, and Windows toasts.

### Patterns

| Pattern | Where | What for |
| --- | --- | --- |
| Traits where the implementation changes | System, apps, Claude, speech, storage | Change the system, an app or a provider without touching the logic, without extra layers |
| Command + card | Bar | Claude returns a typed command (for example `homefund.expense`) that is validated against its schema before showing the card. Nothing reaches an app without going through a schema and through Enter |
| Module registry | Core | Each module declares its actions, its schemas, its rules and its view; turning one on or off is a switch |
| Outbox | Confirm | Each confirmed command is first saved in SQLite and then sent while the person waits, with idempotency (one id per command), so a Retry never duplicates it; the same table is the history (RF-09). No background retries for user commands (RF-39). The apps honor it too: the write tools of HomeFund, Nodex and WordBook accept the command id and apply it once |
| Event bus | Core → UI | Inbox, meetings and module status reach the UI as Tauri events |
| State machine | Meetings | detected → asking → recording → processing → ready, with no impossible states |
| Design tokens | UI | A single CSS variables file for the theme |

### Repo

```
nexus-desktop/
  src-tauri/src/        Rust core
    core/               use cases, outbox, history, background jobs, notifications, reminders (no system dependencies)
    ports/              traits
    adapters/           windows/, mcp/, supabase/, claude/, whisper/, deepgram/, google/, store and meeting_store
    modules/            homefund/, nodex/, timelog/, wordbook/, meetings/, studyaid/, focus/, reminders/
    commands/           what the UI calls
    testing/            test MCP and fake servers
  src-tauri/tests/      code tests
  sidecar/claude/       Node process with the Agent SDK
  ui/                   React: bar/, cards/, window/, home/, inbox/, chat/, meetings/, settings/, common/, theme/tokens.css, i18n/
  rules/                per-module rules (text passed to Claude)
  eval/                 test phrases and results per model
  perf/                 performance benchmark (RNF-01 to RNF-03)
  tools/mt-migration/   `nexus-sql`, for moving meetings from Meeting Transcriber
  docs/                 decisions.md and other notes
  SPEC.md               this document
```

## Test plan

There are two kinds of tests with different purposes: a few code tests that guard the fundamental flows on every change, and an extensive test with Claude driving the real app through the test MCP before each version.

### 1. Code tests (minimal)

They run on GitHub Actions on Windows with every change. They only cover what, if broken, breaks the whole app:

1. Phrase → typed command → schema validation → card (with a fake interpreter, without Claude).
2. Enter → outbox → send to the module → history; a retry doesn't duplicate (idempotency in the outbox and, through the command id, in the app).
3. Offline → a clear message, nothing stored; app down → the card stays with Retry, and the retry doesn't duplicate.
4. TimeLog: events → daily summary, with incognito and the exclusion list left out (`timelog-sync`'s cases).
   A studyAid session becomes one TimeLog study block and a retry doesn't duplicate it; with a fake studyAid, the study reminder stays quiet when the week's goal is met and comes once when behind or exercises pile up.
5. Meetings: recording in chunks → cut → recover.
6. Performance: time to show the bar (< 100 ms) and idle RAM (< 100 MB).
7. Questions (RF-48): a question → a streamed answer with its sources and no card; a write tool is refused while answering (fake interpreter, fake apps).
8. Inbox review (RF-61): Claude gets the deliveries and the saved recipients, proposes the batch, a correction shows it again, and only the yes writes it: one accept per delivery, none before (fake Claude, fake HomeFund).
9. Focus mode (RF-59): a game process is closed while on and left alone while off; a request to the blocking port names its listed site; turning off removes only Nexus's own proxy setting; suggestions add up by domain and sort by time (fake processes and proxy).
10. GPU dictation (RF-58): a GPU server that doesn't start falls back to the CPU (fake CPU engine); a pack whose SHA-256 doesn't match is rejected and nothing of it is extracted.
11. Reminders (RF-62), on a fake clock: one rings at its time, a snooze rings it again 10 min later, an overdue one rings once marked late after a restart; a phrase becomes `create_reminder` at the right time (fake interpreter); a local MCP `create_reminder` call is stored and rings.
12. Terms and Privacy (RF-64): until they are accepted the window is only that screen, and Accept sends the version it shows (Vitest, fake core).
13. A note out of Nodex (RF-65): an edit Nodex refuses as `trashed` marks the meeting's note trashed, and after that neither a summary change, Send again from Settings nor processing writes it, even with Nodex answering (fake Nodex, in `meetings_processing`).
14. Backup (RF-66), with a fake Drive: a backup uploads one copy; restoring it with the right phrase brings back the store, settings and rules; a wrong phrase changes nothing; the archive holds no secret from the credential store.
15. Log table (RF-67): lines come back newest first, filter by level and area, and those older than the cutoff are deleted; a window's journey names a click by its i18n key, never by the text on screen, and records each command with its duration (Vitest, fake core).
16. Several notes (RF-70): a batch of notes is proposed as one card and nothing is written; Enter writes each note once, as its own command; a note Nodex refuses doesn't stop the others, and Enter again writes only that one; a note's line ranges of the pasted text are copied word for word, and a range outside it is refused (fake interpreter, fake Nodex; Vitest: the ✕ leaves a note out and Enter sends the rest once).

Tools: `cargo test` for the core and Vitest for the UI. There are no tests per component or per function.

### 2. Test with Claude and the test MCP (extensive)

- The test MCP ships inside the app and is turned on in Settings, with the RNF-07 protections.
- Tools it exposes: `screenshot` (of the main window, the bar or the meeting prompt), `ui_tree` (the UI Automation tree with roles, names and a ref per element), `click` (an element by its ref), `type`, `press`, `hotkey` (also Nexus's global shortcuts), `read_state` (the bar, sync jobs, history, modules, notifications, meetings, the server each module points to and what the fakes received), `wait_bar` (waits until the bar stops thinking, up to 15 s), `open_main_window` (optionally on a view), `read_logs`, `set_scenario`, `reset` (clears what the fakes received and the run's history, back to the `fake` scenario), `real_meters` (Meetings' meters before recording hear the PC's real mic and audio instead of the fake tones; recordings still hear the fakes, nothing is kept or sent), `meeting_live_line` (adds a line to a recording's live transcript as if Deepgram heard it, to drive RF-44's question alert), `nodex_note` (moves a note the fake Nodex wrote to its trash, back, or deletes it for good, as the person does on Nodex's website, for RF-65), `app_version` and `install_update` (checks for a newer signed version and, if there is one, installs it and restarts).
- **Fake servers:** in test mode, HomeFund, Nodex, TimeLog, WordBook, Deepgram and Google Drive point to fake versions that respond like the real ones. The interpreter is real Claude, because what is tested most is that it understands the phrases well; the fake interpreter is only for the code tests and the no-Claude-session scenario. The meeting copilot (RF-44) is the exception: in test mode it always answers with a fake, canned Claude (`testing::FAKE_ASSISTANT`; a line with `[skip]` is "not a question"), never the real one. `set_scenario` puts them in a state: `fake`, `inbox_3` (Inbox with 3 deliveries), `homefund_down`, `offline`, `no_claude_session`, `two_meetings` or `drive_down` (the backup's Drive doesn't answer). Your data is never touched: while test mode is on, background sync (meeting processing and its Nodex note, TimeLog's upload, Gmail receipts, the backup) is paused, and what is pending stays as it is and goes on when test mode turns off; it is never sent to the fake servers. The apps' embedded websites (and studyAid) are hidden while it is on, because they use the real data. The meetings a test run records are always deleted when it ends.
- Claude Desktop goes through all the RF and RNF, tests both themes and both languages, measures times and delivers a report with each failure citing its code.

### 3. Claude model eval

- About 200 phrases in `eval/phrases/`, from all modules: real ones (taken from your movements, notes and words, anonymized) and invented ones (ambiguous, with errors, mixed, images), run against fake apps that answer in the real apps' shapes.
- Each phrase has its expected command. It runs with Haiku 5.5, Sonnet 5.5 and Opus 5.5 (`node eval/run.mjs`).
- **Rule:** the fastest model that gets at least 95 % right wins and is the interpreter's default (`claude-opus-5-5`). The result is kept in `eval/results.md` and is rerun when the rules change or a new model comes out.

## Prompt for Claude Desktop

Before pasting it: install the new version, turn on the test MCP in Settings › System, copy the key it shows and add it to Claude Desktop as the MCP server `nexus-test` (`http://127.0.0.1:<port>/mcp`).

```markdown
You are the tester of Nexus Desktop. You have the `nexus-test` MCP connected to the app installed on this PC.

Rules:
- Before starting, call `set_scenario("fake")` and confirm with `read_state` that all modules point to fake servers. If any points to a real one, stop and tell me.
- Don't touch anything outside Nexus.
- Use `ui_tree` to find elements and `screenshot` to judge the design; don't guess coordinates.

What to test, in this order:
1. Each requirement RF-01 to RF-50 and RF-55 to RF-70 of the "Nexus Desktop — requirements" document: do the flow, check the card, save and verify with `read_state` that it reached the fake server with the right data.
2. The scenarios: `inbox_3`, `offline`, `homefund_down`, `no_claude_session`, `two_meetings`, `drive_down`. Check the one-line messages, that nothing is stored offline, that the card's Retry works and that nothing is duplicated.
3. Performance: measure the bar 20 times (RNF-01) and read the idle RAM (RNF-02).
4. Design: light and dark theme, Spanish and English, window at 100 % and 150 % scale. Look for cut-off texts, low contrast, invisible focus, colors outside the tokens and untranslated texts.
5. Keyboard: go through everything without a mouse (RNF-16).

Deliver a report in Markdown:
- A table: code (RF/RNF), result (pass / fail / not tested), what happened, how to reproduce it.
- A design section with screenshots of each problem.
- At the end, the 5 most serious failures in order.
Don't fix anything: only test and report.
```

The report is handed to Claude Code in the repo, which fixes each failure and asks for the test again.

## Open questions and risks

- [ ] **AI speed:** 2–5 s per phrase with the Agent SDK. If it feels slow, what is typed in a fixed format ("41000 lunch") can be saved without AI.
- [ ] **Per-process audio capture:** needs Windows 10 2004 or newer. A meeting app in the browser shares its process with the other tabs, so in Meet all of Chrome's audio is recorded.
- [ ] **Microphone in two meetings:** Claude deciding where you spoke is a guess; doubtful decisions are flagged for review.
- [ ] **Direct replacement:** with ActivityWatch off there is nothing to compare against if TimeLog counts differently. The history already uploaded to TimeLog is kept.
- [ ] **Change in studyAid:** studyAid uses Nexus's voice (RF-35) only with its small change in `WAB-Studio/studyAid`.
- [ ] **Installer signing:** without a code-signing certificate, Windows shows SmartScreen on install. We can live with it or buy one.
