# Night log

One line per commit: what changed, how it was, how it is, and why.

## Meetings: detail

| Commit | Feature | Before | After | Why |
| --- | --- | --- | --- | --- |
| a7fe57a | Time chips, tick marks, mute | Items showed only who said them; the player had no marks and no mute | Each item has its time: it seeks the player and unfolds the cited turn ±2; ticks on the track; a transcript line's time seeks; mute gives back the volume | MT's detail (LeftItem.Open, PlayerViewModel.Marks/Mute); no speed control because MT has none |
| 6fbe950 | Archive | No archive; the button was a TODO | Archive / Unarchive in the detail (archiving goes back to the list); the list hides archived meetings, with a toggle to show them | MT's MeetingRemoval.Archive/PutBack and its list filter; the toggle is the only way back in Nexus, which has no full-text list search yet |
| 6819252 | Delete rules | Delete audio/transcript always offered; a refusal showed as the generic error; the transcript question said the summary stays | Each half's button shows only while the other half stays; a refusal says why (`not_removable`); deleting the audio stops the player; the question says the summary goes too | MT's MeetingRemoval.WhyNot and its Removable set; the store already deleted the summary with the transcript |
| 3d177d3 | Choose a summary | Only the newest summary was shown; the facts card said "Deepgram nova-3" / "Claude" as fixed text | A "Summaries" select (newest marked latest) shows an earlier one with MT's run-that-counts rule; the Nodex note is edited to match (or written if it never was); the card shows each run's model and time | MT's ShowSummary + NodexOutbox.Requeue; Nexus has no note versions, so it edits the last body it sent |
| 35ffe23 | Summarise again | A TODO in the detail; a processed meeting could not be summarised again | "Summarise again" makes a new extraction run from the turns while the person waits, shown over the earlier ones, and edits the Nodex note; refused while it records or processes, or in a test run | MT's SummariseAgain; Nexus has no job queue for a processed meeting, so it runs in the command |
| f5109b7 | Action items | Action items showed statement, voice and due date only | Each pending item has its state (open/done/dropped; done and dropped are struck through), an owner among the meeting's named voices, and an editable due date | MT's action_item_progress table (MT has no screen for it); the due date is corrected on the item row |
| 7fb03af | Refusal reasons | An answer Claude gave out of shape failed the action with the generic error and left no trace | The run is kept unaccepted with MT's condition (`last_error`); the detail says "Summary refused" / "The last one was refused" with MT's nine reasons in en+es | MT's ExtractionCondition texts; SPEC leaves extraction_refusals out, so the condition goes in an existing column; D5's lenient citation checks stay |
| f7d3cd9 | Sync gate | Summarise again checked the test-run pause, then let it go while Claude worked | Both commands hold the background gate for their whole run, as processing does | A test run must not start while a real meeting's note goes to Nodex |

## UI polish (branch `polish/ui-r1`)

| Commit | Area | Before | After | Why |
| --- | --- | --- | --- | --- |
| d165f20 | Window shell | `.view` had a 640 px max width and no auto margins: at 1920 px every view hugged the sidebar with ~1000 px empty on the right | Views are a centered column (`box-sizing: border-box`, `margin-inline: auto`); History, Sync and Inbox use `view-wide` (1120 px token), Settings keeps its 880 px column | The known "stuck to the left" issue; reading views stay readable, lists use the room |
| ccac9fa | Inbox | "Nothing waiting for review" showed while loading and under a read error | Empty text only once the list was read and without an error; muted like other views | A failed read isn't an empty inbox |
| ec0a349 | Inbox edit | The edit view had no title, only an input | "Edit before accepting" / "Editar antes de aceptar" heading | Same header as every view; tells where you are |
| 2badab4 | Settings | Gmail's and Deepgram's lone buttons stretched across the whole group; Gmail's paragraphs had browser margins | Lone buttons keep their width; paragraphs follow the group's gap | Looked broken next to the other groups |
| 23b3e78 | Settings › Connections | Deepgram key: Enter did nothing; "saved" and errors in plain text; Gmail errors not red | Key box + button in a form (Enter saves); saved is a hint, errors are `settings-error` | Keyboard (RNF-16) and errors that read as errors |
| 0f66f99 | Settings › Data | "Delete…" vanished under keyboard focus; the confirmation had no Esc | Cancel takes focus, Esc cancels, focus returns to "Delete…" | RNF-16; the safe answer takes the keyboard for an irreversible delete |
| 7477764 | Sign-in | Only an "Account" box, no app name | "Nexus" heading above, both centered as one block | First run says what you sign in to |
| 75d327f | Inbox | Hovering Accept turned it grey with white text (unreadable); disabled "Save number" looked enabled | Accept hover uses new token `--color-accent-hover`; disabled buttons muted | Contrast (RNF-16) |
| f47c7ef | Discard (window) | `.row-danger` was used but never defined | Danger color on the confirming button | The class's intent was lost |
| e1a1b10 | Copy | es keyboard list said "Ctrl+Space"; F6 said "sections" (Settings also has sections); bar sent signed-out users to Settings, which they can't reach | "Ctrl+Espacio"; F6 names the sidebar; "Open Nexus to sign in"; "between these dates" | Confusing copy (en and es) |
| dae63ca | Settings, Inbox | 32 px (Settings) and 28 px (Inbox) under the title vs 16 px in History/Sync | 16 px everywhere | Consistent headings |
| 159dfc2 | Embedded sites | Loading was centered in the site's area, its error was a top-left paragraph | Both use `.web-state`, centered | Same place for the same state |
| 53cc003 | History, Sync | A read failure was a muted paragraph, not announced; messages had extra paragraph margins | `role="alert"` on failure; messages at the view's spacing | Screen readers hear the failure (RNF-16) |
| 4636eb9 | Window shell | The spinner used a raw `50%` radius | `var(--radius-round)` | RNF-13: no hand-written radius |
| f409896 | History, Sync | `1fr` columns and no wrapping: a long word (a URL in a sync error) pushed the row past the view | `minmax(0, 1fr)` + `overflow-wrap: anywhere` | Overflowing text |
| e480f1f | Sync | Pending, error, last and next try lines alternated between the row's two columns | They run under the whole row (`row-full`) | Read top to bottom, not zigzag |
| 1009f67 | Sync | Every row's button read just "Retry now" | Accessible name "Retry now: <job>" (en, es) | Buttons with clear labels (RNF-16) |
| d2041d9 | Settings › Testing | Copying the test MCP key gave no feedback | Button reads "Copied" / "Copiada" after it worked | The key is shown only once; you need to know it got copied |
| 05324a2 | Inbox | Each delivery's Accept/Edit/Reject had no context for a screen reader | The buttons are a group labelled by the delivery's summary | Buttons with clear labels (RNF-16) |
| d254900 | Embedded sites | A site that failed to load only said "open it again" | "Try again" button re-asks `show_web_view`, which already reloads a failed site | Coordinator's call; a dead end needs a way out |
| 83e09df | Sync | The view showed what it read when opened, never again | Reads the jobs every 10 s while the window is visible (no sync events exist); a good read clears an old failure | Coordinator's call; status that goes stale misleads |
| 48e4985 | Window shell | The sidebar auto-collapsed to icons only below 720 px | Below 900 px | **Choice:** simpler than collapsing Settings' own nav (a one-number change, no new component). At 760 px Settings got ~280 px for its section; now ~450 px. Default window (1200 px) unaffected |
| f2dc535 | All views | Only Inbox's Accept was a filled accent button; Send code, Sign in, Save rules and Update looked like any other button | Shared `button.button-primary` in `base.css` (accent, accent hover, muted when disabled) on each form's main action | Visual hierarchy: one clear main action |
| cd8f7fc | Buttons | Settings buttons had 8 px side padding, others 12 px; the bar's choices were taller than other buttons; list buttons had no disabled look | Same height and padding everywhere; `row-button` gets hover-only-when-enabled and a disabled look | Consistent button sizes |
| 3a8ca37 | Inbox | Deliveries had a shadow and 12 px padding, unlike History/Sync rows and Settings groups | Flat, 12/16 px padding like the rows | One card style |
| 8b38380 | Empty states | "Nothing saved yet", "No background sync is on", "Nothing waiting for review" | Each adds what shows up there and how (bar saves; turn on TimeLog/Meetings or connect Gmail; HomeFund's receipts) | Empty states hint what to do |
| 82b4f9c | Copy (es mostly) | "entrega" (literal "delivery"), "Bandeja" for both the Inbox and the system tray, "Parece ya registrado", "Falla, se reintenta sola", "casilla" for a text field, "a las 6 horas" | "movimiento", "bandeja del sistema", "Parece que ya está registrado", "Con errores; se reintenta sola", "campo", "después de 6 horas"; en "Inbox item", "system tray" | Natural Spanish, no jargon |
| d60247c | Inbox | Nothing at all while HomeFund's list loaded over the network | "Reading the Inbox from HomeFund…" status | Loading state |
| f5f24a9 | Sync | "Retry now" also on jobs paused by the test MCP | Hidden while paused | A button that can't do anything |
| a2a9cd7 | Settings › Connections | Gmail/Deepgram titles were h3 straight under the h1, bolder than the other groups' legends | h2, same weight as legends | Heading order (RNF-16) and hierarchy |
| 309a7b0 | Settings › Modules | Just checkboxes | Hint: turned off, a module leaves the sidebar and gets no phrases from the bar | Say what a switch does |
| 941ecb1 | Inputs | Browser-default placeholder grey (below AA on some layers) | `::placeholder` uses `--color-text-muted` (AA, both themes) | Contrast (RNF-16), dark/light parity |
| 15084af | Inbox | Text boxes and selects were shorter than the buttons beside them | `min-height: var(--control-height)` | Alignment |
| dd7db5c | Settings | Inputs were content-box: ~42 px tall next to 32 px buttons (Deepgram row) | `box-sizing: border-box` | Alignment |

## Meetings: people and labels

| Commit | Feature | Before | After | Why |
| --- | --- | --- | --- | --- |
| f9798e0 | Settings › People | No way to see or fix the people named in "Who is who" | People listed (me first, meetings and labels counted); add, rename, merge, mark me, delete (never me) | MT's People page; merge added so duplicate names from free-text naming can be joined |
| c298588 | Settings › Labels (projects tree) and labels on people | Read-only tree built from the meetings' tags; labels with no meeting invisible; "TechSed" and "techsed" could both exist | Whole tree with counts; add (top or inside), rename, move, merge onto a same-name label, delete with what is inside; person labels set from People | MT's Labels page and its rules (case ignored, 3 deep, deepest label kept) |
| 0db2081 | "Who is who" dropdown and participants | Free text with suggestions; participants one row per voice | A dropdown of people (me marked, "New…" to type somebody new); the mic starts as me; participants join voices of the same person | MT's speaker names page and participants card |
| 26a32f1 | Meeting types (#Demo) | Types table unused | Types listed with counts in Settings (add, rename, merge by renaming onto another, delete); ticked or created from the labels picker; chips on the detail | MT's Types section and picker; not yet a tag on the Nodex note |
| 7a90caf | Labels, types and people in the meetings list | `#tag` matched labels only; nothing shown on the rows | Rows show `#label › sub #Type`; `#name` keeps a label (or under it) or a type; chips for both; words also find who spoke | The list is where the person looks for a meeting by project, kind or person |

## Meetings: search and settings

| Commit | Feature | Before | After | Why |
| --- | --- | --- | --- | --- |
| Terminology corrections in Settings, applied when meetings are read (RF-30, RF-32) | Corrections | No way to fix a word Deepgram gets wrong | Settings › Meetings › Corrections: wrong → right, everywhere / under a label / one meeting, any case or exact; titles, summaries, items and transcripts show them corrected, the stored text stays | MT's terminology corrections, same table and rules |
| Full-text search across meetings with highlighted hits that open the meeting at that moment (RF-33) | Search | The list filtered titles and #tags in the UI; the FTS index served only the MCP's transcript search | Typed words search titles, summaries, decisions, actions, open questions, transcripts, labels and people; each hit says where it was found, highlights the words, and opens the meeting with "Play from there" | MT's search over its FTS5 index |
| Meetings settings pages General, Deepgram and Summaries (RF-30, RF-32, RF-33) | Settings pages | Settings › Meetings had only the Deepgram key and the label tree; summaries always used Opus at the default effort; detected meetings always mixed languages | Tabs as MT's: General (MCP address, where language and theme live), Deepgram (key kept or not and remove, language of detected meetings, model, cost per hour), Summaries (model and effort, applied to the next summary) | MT's settings pages |
| After a meeting: automatic or ask first with Deepgram's estimated cost (RF-30) | Cost approval | Every ended meeting was sent to Deepgram and Claude at once | Settings › Meetings › Summaries: "Transcribe and summarise it automatically" (default) or "Ask me first"; asked, the meeting waits as "Waiting for your approval" and its detail shows the estimated cost with "Transcribe and summarise" | RF-30 as amended by Wilson, after MT's post-recording setting and its approval press |
| Nodex page: each meeting's note state, send again and send past meetings (RF-32, RF-39) | Nodex sync list | A refused or never-sent note (meetings moved from MT) had no way to reach Nodex, and its state showed only inside each meeting | Settings › Meetings › Nodex: every meeting with its note's state and Nodex's reason, "Send again", and "Send the past meetings not in Nodex"; sent through the outbox with the meeting's id, so never twice | MT's Nodex page and its "sync past meetings" |
| Storage page: where the meetings are, their size, export and freeing space (RF-28, RF-32) | Storage | Nowhere to see the meetings' folder or size, no export, old recordings kept forever | Settings › Meetings › Storage: folder and size ("Open the folder"), export of recordings / transcripts / summaries / corrections to a picked folder, and deleting recordings of transcribed meetings older than a chosen age with a preview | MT's Storage page; Nexus keeps the folder fixed in app data |

## Meetings: recording

| Commit | Feature | Before | After | Why |
| --- | --- | --- | --- | --- |
| b8f8e5c | Manifest and Deepgram cache written all or nothing | `fs::write` (cache) and a temp file renamed without flushing (manifest): a crash could leave a truncated file | Temp file beside it, flushed to disk, renamed over (`manifest::write_whole`) | Crash recovery and "never pay twice" rely on those files |
| 95ae1f9 | Source choice, remembered defaults, meters, pauses | Others = one window's program only; mic = default or a device; meters only before recording, peak only on the mic; elapsed time counted pauses | Others = all audio or a program; me = a mic or none; remembered in `recording.json` and Settings › Meetings › Recording (detected calls use the mic and language); both meters with peak before and while recording; pauses left out of clock, tray and stored length; channels padded with silence to stay aligned | MT's card; owner asked for nothing loose in source choice |
| 3164084 | Change sources mid-meeting | Pickers locked while recording | Pickers change the running recording; the new source opens before the old one goes; `capture_source_changes` row (migration 6, MT's table) | MT parity ("Change") |
| c78db5e | Channel notices | A channel that died kept silent | "Stopped responding at…", program closed, program silent 10 s, with Change / Record all audio / Try again + "Microphone back" | MT parity; the user must know what is not being recorded |
| bf2d8e2 | Live captions errors + test fake | No key: no captions and no word; Deepgram refusal only in the log; the fake refused the websocket (405) | A caption per recording says connecting, listening or why not, until it ends; the fakes answer the live websocket | Tester finding: captions failed silently and couldn't be tested |
| ad7c215 | Live view in the detail | A recording meeting's page was empty; a cut-short one had no actions | Elapsed, pause/stop, both meters, mic indicator (none / stopped / shared, RF-29), notices, captions; cut short: Keep / Discard | Tester finding: no transcript, meter or mic indicator while recording |

## Hardening

Branch `harden/r1`: ways the app could hang, lose data or misbehave.

| Commit | Area | Before | After | Why |
| --- | --- | --- | --- | --- |
| bd23c86 | Dictation | The Whisper model download had no timeout: a stalled connection left dictation "downloading" until a restart | 30 s without data (or to connect) fails the download; the bar can try again | RF-06: a dead network must not lock dictation |
| 8ac03e9 | studyAid | Only the tray's Quit stopped a studyAid that Nexus started; an update's restart left WSL/Docker running | Stopped on `ExitRequested`, with the meetings' clean end | RF-34, RNF-02: no processes left behind |
| 700965c | studyAid | `wsl.exe` reading the port/key (and `stop.sh`) was awaited without limit while holding studyAid's lock | 90 s limit, the process is killed on timeout | A stuck WSL froze every later open of studyAid |
| c49b371 | Session | Any 4xx on a token refresh signed the person out, also a captive portal's or a proxy's | Only an answer from Supabase (with its error fields) signs out; anything else waits like no network | RNF-05: hotel/airport Wi-Fi must not end the session |
| ae1f795 | Claude sidecar | A stdout line that wasn't a reply failed the phrase, and its real reply was then skipped | The line is logged and skipped; the reply still comes within the limit | RF-02: one stray print cost a phrase |
| de63a9e | Outbox | A crash mid-send left the command `pending` forever, and pending rows can't be deleted | At open, leftover `pending` rows become `failed` (retry or delete) | RF-39, RF-42 |
| dd3135c | Gmail receipts | A clock that ran ahead saved a future `after:`; once set right, no receipt was found until that date | `after` later than now goes back to now minus the overlap | RF-14: clock jumps |
| 2c94a74 | Updates | Update check and download had no timeout: a stalled request stopped every later check | 30 s connect/read timeout on both | RNF-14 |
| 32752d7 | Gmail connect | The OAuth loopback read each connection without limit: a browser preconnect blocked the real redirect | 5 s per connection, then the next one; a broken one is skipped | RF-14: "Connect" hung for 5 min |
| 7f287f3 | Settings | A `settings.json` that exists but couldn't be read (locked) counted as a first start: defaults saved over it, autostart re-enabled | Only a missing file is a first start; otherwise defaults for this run, file untouched | RF-40: no lost settings |
| ccde904 | Rules files | Any read error (locked, not UTF-8) overwrote the person's rules copy with the default | Only a missing copy is created; locked → default for now; other encodings read lossily | RF-41: edited rules were lost |
| 12dedb8 | Inbox realtime | Signed out, it retried every minute (a warning each time); after sign-in it waited up to 60 s | Waits for a sign-in, then connects at once | RF-15 |
| 97aa18b | Data | Deleting history ran `VACUUM` on the main thread | The command is async | RF-42, RNF-01: a large database froze every window |
| 20bf92e | Database | With the file present but its key missing, a new key was stored, which never opens it and replaces the right one if it came back | Fails without writing a key | RNF-06: keep the only way back to the data |
| 0eac150 | Updates | "Install update" in the tray and Settings installed even while a meeting recorded | Refused with `recording` ("update when it ends"); the tray item reads "Update to X after the meeting", disabled | RF-28: an update never cuts a recording |
| fb3be44 | Updates | A failed install dropped the pending update until the next 6 h check; nothing said it failed | The update stays pending, the loop retries in 15 min, Settings › Updates shows the failure | RNF-14 |
| f033b39 | Bar shortcut | The old shortcut was unregistered before saving; a failed unregister or save left them out of step | New one registered first, old one unregistered, then saved; any failure restores the old one (memory and file) | RF-40 |
| 76d6695 | TimeLog | A locked `exclude.txt` fell back to the shipped exclusions, dropping the person's own | Retried 3× 100 ms; still locked → the last list read | RNF-09: excluded apps must stay excluded |
| 62e6dba | Bar / privacy | Only Nodex's card was checked for secrets; the phrase itself already went to Claude | Passwords, card numbers and keys are refused before Claude (account numbers pass: HomeFund needs them); the card check stays | RNF-09 |
| b20d35b | Bar | A save answering after Esc or a new phrase closed the bar or showed its error over the new phrase | The late answer is ignored (same request counter as phrases) | RF-01, RF-39 |
| d80aa24 | Claude sidecar | After a sleep the warm sidecar could hold a dead connection: first phrase waited 90 s | A sidecar idle past its time on the wall clock is replaced before the phrase | RNF-04 |
| ea5da14 | Second instance | Windows' autostart finding Nexus already running opened the main window | It stays in the tray, like a first autostart | RF-07 |
| a498dab | Settings | One bad value in `settings.json` reset every setting | Each field that reads on its own is kept | RF-40: settings across versions |
| 6a2365f | Settings | A saved Claude model no longer offered was still used (every phrase fails) | Falls back to the default model | RF-40, RNF-04 |
| 951d7cd | Session | Token refresh waited on a timer that can stand still in sleep: Claude's app reads got 401 after resume | Expiry rechecked every minute | RNF-05, RF-05 |
| d957f8f | Bar | A reply cleared the input, also text typed while Claude was thinking | Only the answered phrase is cleared | RF-01, RF-03 |
| 345cdc0 | Whisper | An unknown language tag from studyAid's page decoded as nonsense; one with a NUL panicked (abort) | Unknown tags → detection; NUL filtered | RF-35: a page must not crash Nexus |
| b5cde08 | HomeFund alerts | Budgets and payments were read only as a bare array; MCP's wrapped list gave no alerts | The first array of an object is read too, as in the Inbox | RF-36 |
| a2e2ee8 | Test MCP fake | The fake planned payment had `dueOn` and no `status`: the due-payment alert never fired in a test run | `dueDate` and `status: pending`, as HomeFund answers | RF-36, RNF-07 |
| 9a52d79 | Rules editor | A `.tmp` left by a cut-short save was listed as a rules file | Never listed; deleted once older than a minute (not one another window is saving) | RF-41 |
| a1deaa8 | Settings | A saved Whisper model this version doesn't offer showed as the first model | A disabled "<model> · not installed: pick a model" entry | RF-40, RF-06 |
| d35a611 | Sync view | Each job's error was the core's raw message | `{ code, detail }` (`unavailable`, `failed`, `sign_in_required`, `unknown`) with en/es texts; the detail is a tooltip. Meetings still reports plain messages (`unknown`) until it calls `attempted_with` | RF-39, RNF-12 |
| aab000a | Cards / Inbox | Option lists and the Inbox edit card read only bare arrays; MCP's wrapped lists gave empty pickers and no names | One `list_rows` helper (array, or the first array of an object) for options, the Inbox and the alerts | RF-03, RF-12 |
| 98ad4bd | Gmail receipts | Every part was read as UTF-8: Latin-1 bank emails lost their accents | Parts declared ISO-8859-1/Windows-1252 are decoded as Latin-1 | RF-14 |
| bdc3979 | Dictation | The recorder kept every sample for as long as the key or the page held it | At most ten minutes kept | RF-06, RF-35, RNF-02 |
| 305e03a | WordBook | A selection read through the clipboard had no size limit | Cut to 500 characters, like UI Automation's | RF-26 |
| cf43c70 | TimeLog upload | One day TimeLog refused (400/413) failed the whole batch on every try, forever | After a refused batch each day goes alone; the refused one stays pending | RF-23 |
| 954f23a | Database | A database from a newer Nexus (older version installed over it) kept Nexus from starting | Opens with a warning; migrations are append-only | RNF-06, RNF-14 |
| 83285df | Updates | Since installs keep the pending update, two clicks could run two installers | One install at a time; a second is refused (`installing`) | RNF-14 |
| c569502 | Inbox realtime | A websocket handshake that never completed hung the listener for good | 30 s timeout, then the usual backoff | RF-15 |
| eadca4d | Dictation | Changing the Whisper model during a transcription froze the main thread until it ended | The setting changes at once; the next use loads the new model | RF-40, RF-06 |
| e534ce6 | Bar | A huge paste or dictation went whole to Claude | 4,000 characters at most, counter from 3,500, notice when cut; the core refuses longer | RF-01, RF-02 |
| c4543b0 | Embedded sites | A link to another https site opened inside Nexus; `window.open` gave a bare popup | Other sites open in the default browser; own origin (and Supabase) stay inside | RF-08, RNF-08 |
| 17d44ea | Bar | It opened on the monitor it was last on, even if unplugged or another screen | Centered on the monitor under the cursor, with that monitor's scale | RF-01, RNF-08 |
| b61d12a | Embedded sites | A stalled load showed a spinner forever with no explanation | After 20 s it says the connection may be slow and how to start over | RF-08 |
| 4cb2189 | Outbox | Quitting mid-send left the command pending, marked failed at the next start though the app may have taken it | The quit waits up to 10 s, once, for the answer | RF-09 |

## Integration (`rc/0.1.10`)

| Commit | Area | Before | After | Why |
| --- | --- | --- | --- | --- |
| 2f0eaf2 | Meetings language | Two languages: Settings › Meetings › Deepgram's for detected calls and the recorder's remembered one in `recording.json` (record card and Settings › Recording) | One: Settings › Meetings › Deepgram's language is the only stored one; the record card's picker reads and writes it; every recording, detected or started by hand, uses it. `recording.json` keeps program and mic only (an old `language` in it is ignored); Settings › Recording no longer shows a language | Coordinator's decision: one setting, no rule about which wins |
| e8bdcca | Merge of `fix/r1-findings` | Polish, hardening and findings each changed the bar, Inbox, Sync, embedded sites and the update check | Kept all: the bar keeps the phrase selected after an answer but clears only the answered phrase on a card, shows "Saved to <app>" and the 4,000-character counter, and ignores a late save; Inbox loads/empty states plus decided items leaving at once; Sync uses hardening's coded errors (findings' text parsing dropped); sites hidden in test mode, with Try again and the slow notice; the update check has both the stall timeouts and the 30 s limit | Every lane's intent, one way to do each thing |
| 623b01a | Meetings | Didn't compile: two stand-in manifests lacked `paused_ms`; the re-note read the title after moving the command | Stand-ins start unpaused; the title is read first | First build of the lanes |
| 5b09872 | Meetings export | Didn't compile: the export folder's `name` shadowed the speaker-name helper | The folder is `export` | First build of the lanes |
| 20af7ab | Clippy | `sort_by` with a reversed compare, a nested `if`, two large enum variants | `sort_by_key(Reverse)`, one `if`; `BarReply` and `Stage` allowed unboxed (made once, serialized at once) | `-D warnings` |
| 29fafab | Bar test | The choices test's third phrase got no reply: an error after the test | It answers | Clean run |
| 5590b79 | Meetings view test | No mock for the recorder's new settings read; the lazy detail sometimes took over 1 s in a full run (the known flaky test) | Settings mocked; 5 s for the detail | Clean, steady run |

## Tester round 1

Fixes for the findings in the tester's round 1 (found on v0.1.8). Each line is one commit; it is written by the commit
after it.

| Commit | Finding | Before | After | Why |
| --- | --- | --- | --- | --- |
| 98fbdf8 | F01 | HomeFund, Nodex, TimeLog, WordBook and studyAid views showed the owner's real data during a test run | Each view shows 'Hidden while the test MCP is on'; the core refuses to show a website in test mode | The websites are signed in to real accounts; the fakes only cover the MCPs |
| 271cf63 | F19 | Accepted delivery stayed listed; a second Accept after Edit sent a new command id | Decided items leave the list; Edit and Accept of one delivery share one id (sent once) | The outbox dedupes by id; Edit used a random id |
| 1d248aa | F37 | Splits summing 24,000 against a 20,000 total were saved silently | The card says what they add up to; the first Enter stops, a second confirms | HomeFund's rule is that splits add up exactly to the total |
| 1f8c3dd | F07, F08, F10, F38 | '0 pesos' and reminders with no amount became 0.01; 10^19 cents was sent; '-5' saved as 5 | Schema max 10^12 cents and card refuses <=0, over the cap or a minus; Claude answers asking for the amount | HomeFund's create_planned_payment requires amountCents, so the amount is asked for rather than left out |
| 8706ef9 | F11 | Date was free text; 2026-02-31 was sent to HomeFund | A date picker on the card (field error while incomplete); schema validation checks format date | The pattern alone let impossible days through |
| 0bde6db | F04, F12 | Expense card had no Date row; a dropped date was only mentioned inside the account option | occurredAt is required for expense and income, shown as a date picker like the transfer's | The person must see the day before it is saved |
| 88288b7 | F35 | Enter in a note's Text saved the note at once | Enter adds a line; Ctrl+Enter saves; a hint says so | A note's body needs line breaks |
| 8bade76 | F36 | Invalid Kind 'foo' showed 'HomeFund refused it' though nothing was sent | '"Kind" isn't valid, so nothing was sent to HomeFund' | The refusal was local schema validation |
| 1cc69aa | F20 | Accept stayed enabled under 'Thinking…' with no card shown | Accept disabled and Enter ignored until the corrected card is back | What would be accepted wasn't on screen |
| 2f11c2b | F29 | type timed out at 20 s but kept typing in the background, into later inputs or other windows | Each character checks the call is still waited on and a Nexus window is in front; else the rest is dropped | The blocking typing thread can't be killed, so it is told to stop |
| 7b229d6 | F02, F12 | Options and History read 'Test fund (no savings account found)' | Labels are only names/currencies; Claude's notes show as a hint under the field; old-style '(…)' is moved to the note | Labels are what lists and the History show |
| 2726a97 | F03 | History label '/amountCents' stayed '200000 COP' after the amount was edited to 1,000.50, dropping the currency | Money labels are reduced to the 3-letter code (or dropped); History formats the saved amount with it | A label is display only; the amount comes from the payload |
| 13bad83 | F09 | 'Other account unknown  true' as raw text, widening the label column | A checkbox that can be toggled with the keyboard; Enter saves | Booleans were shown with String(value) |
| 573620f | F31 | studyAid's entry showed a broken image in release builds | Vite emits every asset as a file (assetsInlineLimit 0) | studyaid.svg is under Vite's 4 KB inline limit, so it became a data: URL that default-src 'self' refuses |
| 06cfff2 | F25 | Settings › Updates could stay on 'Looking for updates…' with no way to retry | The check times out at 30 s (download untouched); a failed check shows the error and a Check again button | The updater's check had no time limit |
| f799290 | F22 | 'Next try' shown in the past while paused; error 'unavailable: no session yet' | Next try only when it is ahead and sync isn't paused; 'The app or the connection isn't available yet.' | Paused jobs have no next try; internal detail is for the log |
| fbff101 | F06 | Name stayed 'What do you want to do?' with a card open; Spanish words got red squiggles | Name and placeholder match; no spellcheck | Screen readers read the wrong prompt; phrases mix languages |
| 6a01ee1 | F14 | The input emptied when an answer or choices appeared | The phrase stays, selected: typing replaces it | The person couldn't see what was asked or fix a typo |
| d4a878c | F05 | The bar closed at once on Enter; a save looked like a dismissal | 'Saved to HomeFund.' for 0.7 s, then it closes (read_state reports 'saved') | The person couldn't tell saved from dismissed |
| e4e5612 | F13, F40 | Picking WordBook from the choices got 'not sure what you want'; with WordBook off, 'guarda la palabra' became a Nodex note | A pick adds 'the user picked <module>: reply with its command'; off modules are listed so Claude answers that one is off | Claude only saw the same phrase again, and never knew a module was off |
| a841041 | F30 | A 2,000-character note became a one-sentence body with no warning | The prompt says field text is never shortened silently: a cut is said in the field's note | The person's words are the note; the length cap and its notice are the hardening lane's |
| b4e53d0 | F33, F24 (amounts) | Spanish showed '3300 COP', '1000,50' next to '30.000 COP' | useGrouping 'always' in formatMoney; tsconfig gets the ES2023.Intl lib for its type | The es locale's minimum grouping digits skip 4-digit numbers |
| d89fb81 | F32, F24 (pill) | Icons-only showed an empty pink bar; hidden sidebar showed no indicator; Spanish orphaned the time | 'Test'/'Prueba' pill with the full text as tooltip in both modes; balanced wrapping | RNF-07 requires a visible indicator while it is on |
| fab9c52 | F21 | Rows showed delivery UUIDs, 'true', ISO days next to localized times, 'Inbox delivery' for accepts | Unnamed ids dropped, a true flag shows its field name, days localized, 'Accept Inbox delivery' | The History should read like the card did |
| 6e7c56c | F26, F39 | 70vh editor plus page scroll gave two scrollbars and hid Save below the fold; hard and soft wraps alternated long/short lines | 50vh (min 12 lines); white-space pre, scrolling sideways for a long line | The rules files are hard-wrapped at ~110 characters |
| aa9cd17 | F37 (layout) | 'Products' label vertically centered beside three product boxes | Fields align on the baseline | A centered label reads as belonging to the middle item |
| 82d8b27 | R2-10, R2-11 | After a correction the card showed the delivery UUID and Kind as editable boxes; 'invented-delivery-1' was sent and marked sent | Schema marks id/kind x-hidden; propose keeps the current id; the id is a list_inbox pick checked on confirm (wrapped MCP lists unwrapped) | The 0.1.9 fix only filtered the first card; nothing checked the delivery id |
| d798686 | R2-12 | History open during a save stayed empty; '5000' with no currency | Re-read every 5 s while visible; amounts fall back to /amountCents' currency (notes, 'true' and grouping were fixed in F02, F21, F33) | Saves send no event to the window |
| 175ffc9 | R2-13 | Picking WordBook from the choices brought the same question back (relied on a prompt hint) | propose passes picked; the interpreter offers only that module's MCP tools and the sidecar drops the answer variant | A pick must not depend on Claude following a prompt line |
| 96848ce | R2-13 (adjust) | With a pick the answer variant was removed, so a phrase with no amount could only become a command with an invented amount | Answer kept on a pick (only choices are gone, and the app is stated as decided); payload 'required' is optional for Claude; missing required fields show empty with 'Fill in …', Save and confirm refuse them | A made-up amount must never reach HomeFund |

## Tester round 2: Meetings

Branch `fix/r2-meetings`. R2-06 needed no commit: rc/0.1.10 already shows why live captions don't run and the fakes
answer the live websocket (bf2d8e2); in test mode the tones of 357d09b move both meters.

| Commit | Finding | Before | After | Why |
| --- | --- | --- | --- | --- |
| 357d09b | R2-04 | With the test MCP on, Start recorded the real mic and a real program; such recordings waited forever | A run records tones (`testing/audio.rs`, mic in bursts, others steady) for both channels and meters; its recordings are marked `test` in the manifest, processed against the fakes and deleted when the run ends. `renote`/`sync` manifests take `paused_ms` (merge left them out) | RNF-07: nothing real is captured in test mode, and a tester sees a finished meeting |
| 7730348 | R2-01 | A meeting waiting (test MCP on, or Deepgram/Claude/Nodex not answering) read "Transcribing… Nothing to do", with no Retry or Delete | Steps `paused` and `unreachable` say why; Try again wakes it, Delete removes it and its group goes on without it | Owner's rule: never a silent wait |
| 147d573 | R2-02 | A meeting deleted while open stayed as a ghost; rename, labels and delete on it succeeded silently | Changes to a missing meeting fail with `gone`; any failed action shows its error and rereads the list; an open meeting no longer listed goes back to the list with a notice | Errors never silent |
| 4fdf2c1 | R2-03 | "The others" listed every window by raw process name, defaulting to a Chrome tab; the meeting took the tab's title | All system audio first; then only programs playing audio (active output sessions), each once (helpers count as their program), by their file description; titles are the call app's name or "Meeting <when>" | No tab titles leak; only sources that can be heard |
| d1474b8 | R2-05 | Recordings and processing ones listed oldest first, rows without length, time switching to the end; a 1 s Start/Stop was kept | Newest first by start; processing rows show start and length; under 5 s is discarded with "Under 5 seconds: not kept." | MT's list; a mis-click isn't a meeting |
| 6a93aff | R2-07 | Buttons moved with the timer; meters of different widths with a stray divider; bold mono "nothing"; disabled buttons looked enabled; a delete's question pushed the player down | Start and stopwatch share `--recorder-timer-width` with tabular figures; channels in an equal-column grid; "No sound" in the UI font; disabled controls dimmed and outlined; the question covers its card | Stable layout (RNF-13), tokens only |
| 1ad98a8 | R2-09 | Detail mixed sans and mono; Rename far from the title; label dialog without a backdrop | One font, mono only for times; side headings like the Transcript's; Rename beside the title; `--color-backdrop` behind the dialog | Consistent detail (RNF-13) |
| eb224d3 | R2-08 | Picker and Settings › Labels said "Projects" | "Labels" / "Etiquetas" everywhere (create, rename, delete were already in rc/0.1.10) | One word for one thing |
| e1aa92c | R2-14 | The prompt took the focus from the call; prompts didn't come back after a new scenario or a reset | Shown with `SW_SHOWNOACTIVATE`; a scenario or reset clears declined calls; X says it dismisses this call | RF-27: never interrupt the call; testers can repeat scenarios |
| 693ea62 | R2-15 | English UI offered "Español"; Spanish UI "English" | Each option in the UI's language (the picker was already disabled while recording) | One language per screen |

## Integration (`rc/0.1.11`)

| Commit | Area | Before | After | Why |
| --- | --- | --- | --- | --- |
| 1cf3d5a | Merge of `fix/r2-meetings` | It added `paused_ms: 0` to the stand-in manifests, already there from 623b01a, plus its new `test` field | One `paused_ms`, and `test: false`; the MeetingsView test uses its new row name with the 5 s wait for the lazy detail | Both sides kept once |
| 71c299c | Meetings processing | Didn't compile: the lock on the meetings state borrowed a temporary dropped at once | The state is held in a binding | First build of the batch |
| 1a32307 | Cards | `fix/r1-findings-2` listed every `required` error as a missing field, so a WordBook sentence without its translation (a `dependentRequired`) became a card | Only the action's own top-level `required` is missing; the rest is still refused | `wordbook_cards` test, RF-26 |
| 0923c03 | Meetings test | The test's call lasted under a second, now discarded as a Start then Stop (R2-05) | The test backdates its recording to a minute | `meetings_processing` test |

## UI polish round 3

Branch `polish/ui-r3`, from 0.1.10. Reference: Meeting Transcriber's `Theme.xaml` and `MeetingListView.xaml` (row padding 13/8, 6 px between rows, body 14 / data 11, statuses at body size, decision cards tinted). Nothing here touches what `fix/r2-meetings` fixed: the recorder's layout, the detail fonts and head, Rename, the delete overlay and the dialog backdrop.

| Commit | Area | Before | After | Why |
| --- | --- | --- | --- | --- |
| 158e6aa | Meetings | The column (max 1120 px) hugged the sidebar on a wide window | `margin-inline: auto`, centered like the other views | Same fix as round 1's `.view` |
| 0bf3d4e | Meetings list | Rows 12 px above and below, 8 px between title and data | 8 px and 4 px (MT's `RowPadding` 13,8 and 4 px spacing) | MT's density |
| 3ffd64e | Meetings list | Nothing while the history loaded; a read failure wasn't announced | "Reading the meetings…" status; failure is `role="alert"` | Loading state, RNF-16 |
| 00b2de7 | Meetings cards | "No transcript on this PC." and list messages sat a paragraph margin under their title | `margin: 0`; the card's gap spaces them | Alignment |
| 6b52586 | Meetings list | A cut-short or stuck meeting (missing key, approval, failed) looked like any other row | Tinted with `--color-tint-attention`, as MT's `WaitingOnADecisionCard` | Clear statuses |
| f0ee63e | Meetings | Statuses and errors at 12 px | Body size (14), as MT's status lines | One type scale; errors must read easily |
| b2005e7 | Meeting detail | Label chips were bold outlines | Plain body text on the control fill, as MT's pills | Calmer; chips no longer outweigh card titles |
| ddfc7ea | Meetings list | Search and Archived toggles looked the same on and off | On: accent fill | You can tell why the list shows archived meetings |
| 7eba6f5 | Meetings copy | Empty: "A recorded meeting shows here…"; failure: "Couldn't read the meetings." | Empty says to press Start recording or Record when asked; failure says to reopen Meetings (en, es) | Empty states hint what to do |
| 7262a39 | Meetings list | Statuses started wherever each row's date ended | Start-and-length column takes one width (new token `--meetings-when-width: 26ch`) | Aligned columns |
| e55a99d | Bar card | Inputs were content-box and shorter than selects; read-only values started 1 px left of typed ones | Every field `--control-height`, border-box; values get a transparent border | Field alignment |
| b4b81ef | Bar choices | Names only | Each app's logo beside its name | Faster to pick, matches the sidebar |
| 1450b1a | Bar | Errors at 12 px over the acrylic | Body size | Readability (RNF-16) |
| 65d7b76 | Bar copy (es) | "presiona Enter" once, "pulsa" everywhere else | "pulsa" | Consistent tone |
| fe9d58c | Bar | Retry/Cancel and Yes/Not now looked alike | Retry and Yes use `button-primary` | Hierarchy: the main action stands out |
| 7a2b257 | Bar card | Title was text only | App logo before "HomeFund · Expense" (shares `.card-logo` with the choices) | Whose card it is shows at a glance |

## Hardening round 5

| Commit | Area | Before | After | Why |
|---|---|---|---|---|
| 462a27d | Meetings transcription | One chunk cut short or unreadable (Nexus killed, disk full) failed the meeting on every try | Unreadable chunks are skipped, a cut one gives what it holds | RF-28, RF-30 |
| 6529ff0 | Meetings storage | Deleting audio/transcript or freeing space could hit a meeting still processing, which then paid Deepgram again | Refused while a Nexus recording isn't summarised yet | RF-32, RF-33 |
| 6b5153f | Meetings export | A failed export left its `.partial` folder, possibly gigabytes of audio | The half folder is removed | RF-33 |
| 566b4ca | Meetings export | A title ending in a dot: Windows drops it, two meetings could share one folder | Trailing dots and spaces trimmed before the name is reserved | RF-33 |
| 72a2e47 | Deepgram | A connection cut while reading the answer left the meeting failed | Retried by itself like any unreachable Deepgram | RF-30, RF-39 |
| 3703ff1 | Meetings processing | A silent recording went to Claude (paid) and got a Nodex note about nothing | No summary and no note when nothing was heard | RF-32, RNF-18 |
| 2f1fbca | Live captions | A pause or silence over 10 s let Deepgram close the stream; a stuck send piled audio up for hours | KeepAlive every 5 s; a send stuck 10 s ends the captions | RF-30 |
| 816ccd8 | Live captions | A handshake that never completed held the meeting's audio in memory | Gives up after 30 s | RF-30 |
| 815b231 | Meeting labels | A path of only slashes (Claude) linked the meeting to an empty label id; any depth kept | Blank paths skipped, three levels at most | RF-33 |
| 5e1e0df | Meetings recording | A start failing on the manifest or the store left a folder offered for recovery later | The folder is removed | RF-28 |
| d5ed906 | Meetings storage | A file or meeting deleted during the scan failed Settings' storage figures | Not counted, the rest shows | RF-33 |

## Hardening round 6

| Commit | Area | Before | After | Why |
|---|---|---|---|---|
| b08be76 | Meetings transcription | Each channel was joined in memory (samples plus a WAV copy) and uploaded from memory: 3 h ≈ 700 MB | Joined on disk a chunk at a time and streamed to Deepgram from the file; the file is removed after each try | RF-30, RNF-02 |
| a175617 | Deepgram | A timed out upload (maybe already charged) was retried with backoff without limit | Sent once more only; the second timeout stops it, and Sync's detail says it may have been charged | RF-30, RNF-18 |
| 7e02312 | Meetings recording | Waking from sleep mid-recording wrote the whole sleep as silence (paid at Deepgram) | A gap over 30 s on the monotonic or wall clock is kept as a pause in the manifest | RF-28, RNF-18 |
| 68f14db | Meetings player | Each channel, the mix and the WAV were all in memory | Channels mixed a chunk at a time; only the mixed WAV is held | RF-33, RNF-02 |
| c4af942 | Bar | After a pick, Claude could answer with another app's command or ask "which app?" again | Refused as not understood | RF-04 |
| 6cd86f7 | Inbox / cards | Retrying an Accept HomeFund already took was refused as an unknown delivery | A retry keeps the ids checked on its first try | RF-12, RF-39 |

## Meetings parity round 3

Branch `mt/parity-r3`, from 0.1.11. Reference: Meeting Transcriber (`meeting-transcriber-net`), behaviour only. Nothing was compiled: `cargo fmt`, `tsc --noEmit` and `npm test` only.

| Commit | Item | Before | After | Why |
| --- | --- | --- | --- | --- |
| bef94c3 | Deepgram failure reasons | Only a missing key was told apart; any other failure read "Waiting: Deepgram, Claude or Nodex didn't answer" or "Processing failed" | 401/403, 402, 429, 408/5xx/no answer and any other refusal are classified (`live::Trouble`, carried in the error); the list row says it short, the detail says MT's text and what to do, with Settings › Connections for a key (en, es) | A person can fix a refused key or add credit instead of waiting |
| 654944c | Transcribe again | Missing | "Transcribe again" shows the estimate and waits for "Transcribe again (≈ $x)"; refused while recording, processing or a test run; the new run's turns replace the old ones, the summary is marked older than the transcript with "Summarise again" made primary; a Deepgram refusal says why and changes nothing | Paying Deepgram again needs the cost first (RF-30); MT has no such action |
| 4a7782b | Summary refusal reasons | Only "Summarise again" kept a refused summary; a first-processing refusal was a bare "Processing failed"; D5's mending was silent | First processing keeps the refused run and the failed card says MT's reason; an accepted run keeps what D5 mended (left out / moved / requoted, with counts) and the summary card says MT would have refused it | Say why, and say where Nexus fixed instead of refusing; no migration (`last_error`, which MT leaves empty once accepted) |
| 3db39eb | Correct a word from the transcript | Only Settings › Meetings › Corrections | Select words in the transcript → "Correct “…”…" → how it is written, this meeting / a label / everywhere, match; saved as the Corrections page does and the meeting read again | MT's quick correction from the text |
| 66d2487 | Player memory | `meeting_audio` mixed both channels into one WAV in memory and sent it whole to the webview (a 3 h meeting ≈ 345 MB, twice) | `meeting-audio://localhost/<id>` answers byte ranges of at most 2 MB, mixing the chunks as each range is read; only meetings' folders reachable; the export streams `audio.wav` the same way. The commit cites RNF-18; the requirement is RNF-02 (RAM) | Memory (RNF-02) |
| 75b1dac | Default device moved mid-meeting | An unplugged default mic stopped ("Try again" opened the new default); a new default output was followed silently | Polled every detection tick through the audio port (`default_device`); "all audio" says MT's "Now recording ‘X’ instead of ‘Y’.", the default mic switches to the new default and says it; both kept as `capture_source_changes` rows | MT's notice; polling instead of `IMMNotificationClient`, which needs a COM object and new `windows` features |
| 3eb1459 | Stale summary after Transcribe again | Its time chips, unfolded turns, voices and player ticks pointed at the old transcript's turns; the replace relied on SQLite not checking foreign keys | While stale, the summary shows its text only (with the stale notice) until "Summarise again"; the replace defers foreign keys and re-points each stale item to a turn that exists (dropped when no turn is left) | Nothing seeks to a wrong place; correct with foreign keys on |

## Integration (`rc/0.1.12`)

| Commit | Area | Before | After | Why |
| --- | --- | --- | --- | --- |
| e53b0b9 | Merge of `harden/r6` | Its picked-module check and 0.1.11's `picked` flag to the interpreter changed the same lines of `propose` | Both: the pick is passed to Claude (`picked.is_some()`) and an answer for another module is still refused | Every side's intent |
| 100c469 | Merge of `mt/parity-r3` | Hardening streams each channel's joined WAV from disk (Transcriber takes a path) and retries a timed-out upload once; parity split transcribing from caching (Transcribe again), classified Deepgram failures (`Trouble`) and moved the player to `meeting-audio://` | Parity's `transcribe`/`keep` over hardening's file join (removed after each try); the one-retry timeout rule reports with `Trouble` codes; the old in-memory `edit::audio` is gone with the player; an empty meeting is still not summarised, and a refused summary is kept | Every side's intent |
| a2b4118 | Deepgram | Didn't compile: the error was read after being moved | Timeout read first | First build of the batch |
| 8dd88ad | Meetings edit | Didn't compile: `manifest` not imported, `WavWriter` unused | Imports fixed | First build of the batch |
| d0aa7e0 | Clippy | `MeetingState::Recording` grew past the large-variant limit | Allowed unboxed, like `BarReply` and `Stage` | `-D warnings` |
| 052a644 | Merge of `fix/r3-bar` | Only the night log overlapped | Its section kept after this one | – |
| 9352c4a | Merge of `fix/r3-meetings` | Its fake Deepgram read the WAV from memory (`Vec<u8>`), hardening passes a file path; both styled the test pill in one line | The fake opens the file and records each call's diarize flag; one copy of the pill's one-line rule | Every side's intent; built and tested with no further fixes |

## Tester round 3: bar

Branch `fix/r3-bar`, from 0.1.11. Findings in `E:/nexus-build/findings-r3.md`.

| Commit | Finding | Before | After | Why |
| --- | --- | --- | --- | --- |
| bde487c | R3-20 | Enter while thinking sent the phrase again; the card took ~25 s behind the queued copies | Enter is ignored while thinking | The sidecar answers one phrase at a time |
| 5cd539e | R3-16 | The date showed WebView2's US order ("12/03/2026" for 3 Dec) in the Spanish UI | Text box in the UI language's order (dd/mm/aaaa), any separator, calendar button, ISO stored | A Spanish reader took 12/03 for March |
| 02494d7 | R3-17 | Splits summing 120.000 against a 100.000 total dropped the total; a second Enter saved a gap; the card ran past the screen's bottom | Total kept, "Los productos suman 120.000; el total es 100.000" + "Usar 120.000 como total", Save blocked; window up to the work area (moves up first), sticky footer | Never lose what the phrase said; never save a gap silently |
| 055375f | R3-18 | A 0 or huge amount in the phrase vanished; a typed huge one said "mayor que 0" and left the old cents in the payload | Shown with "mayor que 0" or "demasiado grande: el máximo es…"; an invalid edit leaves no amount; `confirm` refuses out-of-range ones | The person must see why, and a stale value must not be saved |
| 81297e2 | R3-19 | HomeFund down: "Desde" offered a literal "/", "Transporte" sat in categoryId | Lists read as the card opens; unreadable: empty field, "No pude cargar las cuentas de HomeFund." + Retry; a name becomes its id, an unknown value is cleared; Save waits | Never show or send an invented id |
| aaa7ec3 | F24 | The Spanish test pill wrapped onto two lines | "MCP de prueba hasta las 6:43" on one line, ellipsis if narrower, full text as tooltip | RNF-07 indicator, tidy |
| 9bb81a0 | R3-16 (Settings) | Settings › Data's From/To showed WebView2's US order (mm/dd/yyyy) in Spanish | The bar's `DateField` (dd/mm/aaaa in Spanish), empty still means no limit | Every date in the app follows the UI language |

## Tester round 3: Meetings

Branch `fix/r3-meetings`, from `mt/parity-r3`. Nothing was compiled: `cargo fmt`, `tsc --noEmit` and `npm test` only.

| Commit | Finding | Before | After | Why |
| --- | --- | --- | --- | --- |
| d8b53fb | R3-01 | The Deepgram fake logged two uploads of the same size 9 ms apart and no channel; read as the meeting paid twice | No double trigger exists: `take_jobs` hands a group out once (`taken`), and the two uploads are the app channel (diarized) and the microphone, as RF-30 asks; the fake now records `channel: app/mic` and the processing test pauses and resumes and asserts exactly `[app, mic]` across three processing tries. No persisted in-flight lock was added: nothing races for it | Deepgram bills per channel anyway (multichannel too); the regression guard is the test |
| 33be223 | R3-02 | The list said 0:00:50 (pause included), the recorder 0:00:40 | Processing and the MT import store `manifest::length` (pauses left out), as the stop already did | One duration, the recorded one |
| 8154423 | R3-03 | v0.1.11's player went to Pause and its time never moved | Root cause: v0.1.11 played a `blob:` URL that the CSP (`default-src 'self'`) blocked; `mt/parity-r3` (66d2487) streams from `meeting-audio://` allowed by `media-src`. Here: a seek only moves the position (it used to play then pause), a refused play puts the button back on Play. Not checked on hardware | The protocol path still needs a listen on the next build |
| d38d36f | R3-04 | Test meetings had one sentence at 00:00: no decisions, actions, questions, voices or time chips to test | The fake answers a 35 s planning call: two voices on the app channel and three mic lines, with a decision, three action items and an open question; real Claude summarises it with citations | The sticky player over "Delete audio" at 1217 px is the sticky bar covering what scrolls under it; it clears at the end of the scroll |
| 5ebb141 | R3-05 | "Summarise again" in a test run failed at once with "Claude or Nodex isn't answering, or a test run is on"; nothing logged | The test-run gate lets the run's own meetings through (against the fakes) for Summarise again, Transcribe again and choosing a summary; a real meeting is still refused, with that reason. Every failure is logged; the detail shows "Couldn't do it now" plus the core's reason | A command the person asked for must work or say exactly why |
| 00fe249 | R3-06 | "Your microphone" defaulted to "Nobody yet"; Who is who had no back arrow | Unnamed, the mic reads "You"; the detail's back arrow (same as Cancel) | One name for one voice; same navigation as the detail |
| a462bee | R3-07 | 'Add "#cliente-acme"' made a chip "cliente-acme"; "Labels" heading repeated | 'Add label "cliente-acme"' (as stored: lowercase, no #); types keep "Create #X as a type"; the meeting's dialog is "Labels and types", the people's has no repeated heading | Say what will be created |
| e809158 | R3-08 | After Delete audio, "Delete transcript" vanished silently and "Play from" chips stayed | MT's rule stays (docs/decisions.md: one half must stay): the delete card says the remaining half stays and to delete the meeting instead. Without audio the transcript's times are plain, the search hit has no Play, and summary chips only unfold the context | Buttons reflect what exists and may go |
| 4f3e8df | R3-09 | Maximized, the detail was a 1120 px column, the player mid-page, the red error stuck | The detail goes up to `--content-detail-max-width` (1680 px), is at least the view's height with the player at its bottom, and the error has a dismiss button and clears on another meeting | Use the window; errors can be put away |
| 82111a8 | R3-10 | After archiving from a search: "No meeting matches the search" with no search open; tag chips ignored the typed word; only a hit's title opened it | Nothing typed and all archived: "Archived meetings are hidden: the archive button shows them"; tag chips narrow to the word being typed; the whole result card opens the meeting | The message says the real reason |
| 4b7cce3 | R3-11 | Tabs on two rows at 2560 px; "Show labels" and "Labels" side by side; "1 label" for a person never labelled; Deepgram "no key" during a test run | Settings › Meetings uses the wide column (`.view.settings.wide`); a person's row lists its labels, learned ones marked "from meetings", with one Labels button; the Deepgram tab says the run uses the fake | Fewer, clearer controls |
| 07cc531 | R3-12 | First click on Record only activated the prompt; Stop moved as captions came | The prompt is built `focusable(false)` (`WS_EX_NOACTIVATE`) and becomes focusable only while a Discord server name is typed; captions live in a fixed-height box (`--meeting-captions-height`) scrolled to the newest line. Not checked on hardware | RF-27: one click acts, nothing jumps under the mouse |
| 706b826 | R3-13 | A test reset left the open meeting as a working-looking ghost (R2-02 regression); open_main_window(meetings) kept the detail | Forgetting a run's meetings emits `meetings-history-changed`; the view reads the list again and an open meeting that is gone goes back with "This meeting no longer exists"; a navigate to Meetings shows the list. The prompt-started meeting titled "Zoom" is R2-03's rule (no call titles) | The detail must never show a meeting that isn't there |
| 4e32b46 | R3-14 | TimeLog uploaded right after a restart while Sync said paused; "uploaded 1 days"; Sync dates `12/10/26, 2:00 AM` | A run saved before a restart pauses sync in `testing::setup`, before any job starts (and unpauses if it doesn't come back); the meetings row says real meetings wait and the run's own go to the fake Nodex; "1 day"; Sync dates use the meetings' `2026-12-10 02:00` | "Paused" must be true; one date format |
| b53be32 | R3-15 | The Spanish pill wrapped to two lines | "MCP de prueba hasta las {{time}}", one line with ellipsis and the full text as tooltip. No theme switch is by design: RNF-13 follows Windows' light or dark | F24 closed |

## Hardening round 7

| Commit | Area | Before | After | Why |
|---|---|---|---|---|
| 7f8c36a | Settings › Data | A delete whose VACUUM failed (disk nearly full) reported an error though the rows were gone | Reports the deleted count; the failed compaction is logged | RF-42 |
| 693db50 | Settings › Data | The export wrote over the picked file in place: a full disk left an earlier export cut short | Written to a temporary file and renamed | RF-42 |
| 8e5bd91 | Gmail | Revoked or expired access showed as "the app refused it", and the refused access token was reused for up to an hour | `invalid_grant` and 401 are "connect Gmail again" in Sync; the token is dropped | RF-14, RF-39 |
| f8c9f99 | Gmail receipts | A message HomeFund refused with 400 or 413 was retried every round and blocked every later receipt | Skipped like a 422 | RF-14 |
| 206047f | Inbox realtime | A socket closed right after joining reconnected every 5 s, re-reading the Inbox each time | Short-lived sockets back off like failures | RF-15 |
| 425f41a | Inbox realtime | A half-open socket (sleep, network change) stayed silently dead for minutes | Two unanswered heartbeats replace it | RF-15 |
| 83673fd | Updates | A release that fails signature verification was downloaded again every 15 min | The loop skips that version until another one is published; a click can still try | RNF-14 |
| ff73ce9 | TimeLog | A day marked sent with the clock ahead never went up again, missing the rest of that day | An upload time later than now reopens the day | RF-23 |
| fdb2035 | Meetings › re-note | Re-noting after the history was deleted sent a fresh note that Nodex dropped while Nexus said "replaced" | The note's title and body live in the meetings store (`nexus_note_bodies`); a new summary always edits that note | The edit needs the old body, which only the history had |
| 3f47efb | Updates | A full disk made the download retry every 15 min with a generic error | Backs off 1 h, then 6 h; Settings › Updates says there isn't enough disk space | Each try re-downloads the whole installer onto a full disk |
| 70f1247 | Inbox notifications | A Gmail sync with many receipts showed one toast each | Inserts within 10 s make one "N new items in the Inbox" notification; a lone one keeps its buttons | A burst flooded the notification center |

## UI polish round 4

Branch `polish/ui-r4`, from 0.1.12. Read against the tester's `r3-*.png` (2560 px window) and Meeting Transcriber's detail (`TheAbstract`: the summary first, tinted, large padding).

| Commit | Area | Before | After | Why |
| --- | --- | --- | --- | --- |
| 08b0dc1 | Settings › Meetings | All ten pages titled their groups with `<h3>`: browser size and margins, a big gap around "General" (r3-set-meet) | `<h2>`, styled like every Settings group title | Consistent section headers; heading order |
| e196579 | Settings › Meetings › Summaries | "After a meeting" radios inside a browser-framed fieldset with a floated bold legend (r3-set-summ) | No frame; the legend reads like a field label | Form layout |
| 5ce957a | Settings (wide Meetings pages) | Selects and boxes stretched across the 1120 px column | `max-width: var(--content-max-width)` on inputs and selects | No 1100 px dropdowns at 2560 px |
| 0e18c8e | Settings › Meetings tabs | `role="tab"` with no arrow keys; every tab a Tab stop; no tab panel | Roving tabindex, ←/→/Home/End choose a tab, the page is its `tabpanel` | RNF-16; the ARIA tab pattern |
| 584832b | Meeting detail | The summary was a plain card like the rest | Tinted (`calm`), first, named "Summary" for screen readers | MT's hierarchy: the abstract before decisions, actions, questions, transcript |
| fe18a65 | Bar | A long phrase scrolled its start out of the one-line box (r3-long) | A textarea that grows up to 4 lines; Enter still sends; pasted line breaks become spaces | Nothing truncates badly |
| b730e89 | Meeting detail | Only the back arrow left a meeting | Esc goes back, unless a box, a delete question or the labels dialog has the key | Keyboard (RNF-16) |
| 5e1db26 | Copy (es) | "Ajustes › Conexiones" in Meetings texts while the sidebar says "Configuración" | "Configuración" everywhere | Same name for the same thing |
| e94b322 | Copy (es) | "Llave de Deepgram" | "Clave de Deepgram", like every other key | Consistency |
| 6b1e386 | Copy (es) | "Borrar" in Meetings and Data, "Eliminar" in People, Labels, Types and Storage | "Borrar" everywhere | Consistency |
| 27f6f14 | Copy (es) | "MCP de pruebas … activo" vs "MCP de prueba … encendido"; "Añadir" vs "Agregar"; modules "activar" vs "encender" | "MCP de prueba encendido", "Agregar", "encender/apagar" | Consistency |
| 4a053b6 | Inbox, History, Sync | Their content started 32 px right of Meetings' at large widths (border-box 1120 vs Meetings' 1120 content) | `view-wide` is content-box: the same 1120 px content column as Meetings | Titles don't jump between views |
| 4fe7585 | Settings › Meetings (Deepgram, Summaries) | Help text inside the `<label>`, so it became part of the list's name | Help under the field, linked with `aria-describedby` | Screen readers name the list briefly |
| 6031fc3 | Settings | A field's help sat a full group gap (12 px) below it | 4 px, like the label above | Help reads as part of its field |
| 957a88b | Settings › Keyboard | Didn't mention the new keys | Esc leaves a meeting; ← → move between tabs (en, es) | The keyboard list stays true |
| a956985 | Settings › Meetings (Recording, Deepgram, Summaries) | A change saved silently; Recording's failure was a muted hint | "Saved." status after a change, failure as `settings-error` alert (reused `PageError`, new key `settings.saved`) | Same save/feedback pattern as the rest of Settings |

## Integration (`rc/0.1.13`)

| Commit | Area | Before | After | Why |
| --- | --- | --- | --- | --- |
| b060414 | Merge of `harden/r7` | – | Merged clean; `nexus_note_bodies` is migration 7, after `capture_source_changes` (6), unique | – |
| e4df67c | Merge of `polish/ui-r4` | Only the night log overlapped | Its section after Hardening round 7 | – |

## Tester round 4: Meetings

Branch `fix/r4-meetings`, from `rc/0.1.13`. Nothing was compiled: `cargo fmt`, `tsc --noEmit` and `npm test` only.

| Commit | Finding | Before | After | Why |
| --- | --- | --- | --- | --- |
| 5da1eee, d0a92bc | R4-10 | Same-day meetings with the same summary title wrote three `write_note` with one title; Summarise again edited by title alone | The outbox hands back the app's answer (`confirm_answer`); the id Nodex answers on `write_note` is kept in `nodex_notes.note_id` and every edit targets it (the title only for notes from before). A title another meeting's note already has gets ` · HHhMM`, then ` (2)`… (`:` is refused in Nodex titles) | Nodex keeps one note per title; an edit must never reach another meeting's note |
| bd44abf, ec3bdda | R4-02 | An offline Summarise again's note edit was lost; Sync pending 0; the card kept "Sent" | Nodex not answering marks the note waiting (`nodex_notes.next_try_at`) and returns `waiting`; a background loop (`note_wait`) re-sends the current note with backoff, honours the test-run gate and "Retry now"; Sync counts it under Meetings; the detail and Settings › Nodex say "Waiting to send to Nodex"/pending | RF-39: background work no one waits on retries by itself |
| 6b13410 | R4-01 | Red banner "Couldn't do it now… Why: Transport [rmcp::…] HTTP 503" while the summary was updated | With R4-02 the summary path no longer fails; any error shows only the sentence for its code (`unavailable`, `failed`, `sign_in_required`, en+es), the core's text as a tooltip and in the log | People read sentences, not transport types |
| f4f83cf | R4-11 | Corrections showed in the app but not in Nodex notes | Processing and every note edit apply the corrections to the detail before building the note (title on first write, body always) | The note says what the app says |
| 2b234de | R4-03 | The Transcribe again failure stayed for the whole visit, promised a retry, and "No audio" sat in the sticky footer | Cleared on Summarise again, choosing a summary, another meeting or deleting the audio; it says "Nothing changed: try Transcribe again later"; "No audio on this PC." is a plain line | Nothing retries a manual re-transcription |
| dd6bdd3 | R4-04 | Search listed a hit per summary version, three copies of one action, archived meetings unmarked | Summary, decision, action and question hits come only from the run shown (MT's `TheRunThatCounts`); archived meetings say "Archived" | Old versions are history, not results |
| 9f48b32 | R4-13 | A blank rename dropped the title to "Meeting <date>" silently | Refused with `blank_title` ("A meeting needs a title: it keeps the one it had.") | Never lose a title by accident |
| ab1d9b1 | R4-19 | After Delete transcript the header and list said "Summarised", the card "Not yet" | List and header say "Transcript deleted" (or "Not summarised" when transcribed but not summarised); the card says "Deleted with the transcript" | One state, everywhere |
| 2c1414f | R4-12 | Naming Voice 1 "You" merged it with the microphone silently; "Voice n" vs "Speaker n" | The core refuses "you/tú/tu/yo" for any voice but the mic (`reserved_name`); typing your own name for another voice is blocked; the list offers "This is me (name)" instead; the page says "Speaker n" | Putting a voice on you must be deliberate |
| e6ce818 | R4-18 | A 6 s slip was transcribed, summarised and filed; every Stop logged a captions WARN | Under 30 s (pauses left out) the meeting waits in the approval step: "This recording is only 6 s. Process it anyway?" with Process / Discard; nothing is paid until Process; under 5 s it is still discarded on stop. A captions socket error after the recording ended is logged at debug | Nothing billed for an accident; logs keep real warnings |

## Tester round 4: bar

Branch `fix/r4-bar`, from `rc/0.1.13`. Findings in `E:/nexus-build/findings-r4.md` (found on 0.1.12). Nothing was
compiled: `cargo fmt`, `tsc --noEmit` and `npm test` only.

| Commit | Finding | Before | After | Why |
| --- | --- | --- | --- | --- |
| 9f17c49 | R4-05 | "5/12/26" got "Escribe una fecha que exista" | d/m/aa and d/m/aaaa taken (a two-digit year is 20xx); a wrong shape says "Escribe la fecha como dd/mm/aaaa", a day that doesn't exist keeps its own message | The reason must match the mistake |
| 6a8519b | R4-06 | "Usar 120.000 COP como total" left Claude's grey "Las líneas suman…" under Monto; "líneas" and "productos" shown together | A field's notes go when it changes (the total and the products count as one); while the card shows the gap, Claude's note on the total is hidden and the prompt tells it not to repeat what the card checks | One message, gone once the totals agree |
| 72cfa3b | R4-07 | "0 pesos" left Monto empty with only "Completa Monto"; "Monto muy grande" stayed after typing 0; a huge amount showed ",00" | The prompt keeps a 0 or huge amount as said, so the field shows "mayor que 0" / "demasiado grande"; notes go on edit; amounts past JavaScript's exact range show no decimals | R3-18 (a): the person sees why the amount isn't taken |
| e91942c | R4-09 | After Reintentar the focus fell to the page: Esc did nothing, Ctrl+Alt+Space and typing reached nothing | Esc listens on the whole bar window; the core emits `bar-shown` on every show and the bar puts the keyboard in the input (typed text kept); Retry hands the focus to its list | The bar must always answer the keyboard (RF-01, RNF-16) |
| f984d1e | R4-08 | After HomeFund came back, Desde stayed "Elige…" for "en efectivo", Categoría said "«taxi» no está" and the old "No pude leer las categorías" note stayed | A list Retry that loads re-reads the card with Claude: the current card, with the phrase's guesses put back where the outage emptied them, the person's own changes kept; the new reply brings fresh notes | Re-match against the real lists instead of leaving the outage's state |
| a62c9a4 | R4-15 | Notes always in Spanish ("La cuenta es en COP…") in the English UI | The core sends the UI language with the phrase; the prompt has Claude write notes in it | RNF-12 |
| 1413cde | R4-14 | "1.234,56 €" on a COP card saved 123456 cents as pesos | Account lists carry each account's currency; an amount whose currency isn't the one it would be recorded in shows "Esta cuenta es en COP; el monto está en EUR…" in the field and Save waits; typing the amount again takes it in the account's currency, picking another account re-checks | A euro amount must never be saved as pesos |
| 3c52774 | R4-16 | A double click on Accept accepted the next delivery too (the row vanished, the list moved up under the pointer) | The click is bound to the delivery id; its row's controls turn off at once and the row stays in place as "Accepted"/"Rejected" for 1.5 s with the same size | A decision must only touch the delivery that was looked at |
| 9973975 | R4-17 | History: "Accept Inbox item" with no detail, a note's whole Markdown body, "Dec 10, 2026, 2:59 AM" here vs "2026-12-10 02:57" in Meetings and Sync | Accept/Reject save the row's name ("45.900 COP · Market") as the History label; bodies of several lines are left out and long texts cut at 80 characters; Meetings, Sync, the meeting prompt and History share one `stamp` in the UI language's format | Each row says what it was; one date format everywhere |

## Nodex secrets

Branch `feat/nodex-secrets`, from main (0.1.13). By Wilson's decision phrases with passwords are allowed; Nodex keeps
them encrypted with its `save_secret` tool. Nothing was compiled: `cargo fmt`, `tsc --noEmit` and `npm test` only.

| Commit | Finding | Before | After | Why |
| --- | --- | --- | --- | --- |
| 3c4c314 | Passwords allowed | A phrase with a password, a key or a card number was refused before Claude ("bar.errors.secret") | It goes to Claude like any other; Nodex's own check stays | Nodex can now keep the password safely |
| ff9290d | `nodex.save_secret` | No way to save a password from the bar | Card with the value masked behind an eye, the label and the note; confirm reads the note, creates it empty when missing (its own derived command id), then calls `save_secret`; the rules teach «guarda la clave del wifi: abc123» → note «Wifi», label «Contraseña» | RF-18: one confirmed card, encrypted in Nodex |
| c9e9dde | Value kept by Nexus | The confirmed payload went whole into the history, its labels, the export and the bar state the test MCP reads | `ModuleConnector::secret_fields`: the outbox stores the command without the value; labels on it are dropped; the bar state shows `••••••`; the input keeps it out of `ui_tree` | RNF-09, RNF-11: the value reaches only Nodex; the history never resends, so it never needs it |
| a022dce | Note refusal dead end | "Eso parece una contraseña… Guárdalo en la web de Nodex" with nothing to do | The refusal says to save it as a secret and offers "Guardar como clave": the same phrase (or card) asked again with a hint, for `save_secret` | RNF-09: the right place is one click away |
| 30e30a3 | Hint wrap | The hint for Claude had a run of spaces mid-sentence | One sentence | Clean prompt text |
| 46605d0 | Fake Nodex | The fake had no `save_secret` | `save_secret` is a fake write, recorded in `fakesReceived` | RNF-07: the tester can drive it (the fake's `read_note` always finds the note, so the create-first path needs real Nodex) |
| 6d7bac1 | Docs | SPEC said nothing of secrets | RF-18, RF-41 and RNF-09 name `save_secret` and where the value may go; one decisions row | `SPEC.md` is the source of truth |

## Meetings notifications

Branch `fix/meetings-notify`, from main (0.1.13). Nothing was compiled: `cargo fmt`, `tsc --noEmit` and `npm test` only.
The new `notified` table is migration 8: another lane adding one must go after it.

| Commit | Finding | Before | After | Why |
| --- | --- | --- | --- | --- |
| f410e95 | R5-32 (generic) | Each loop decided alone when to notify, remembered nothing across restarts | `core::notices::Notices` notifies a condition once per kind, remembered in the store (`notified`, migration 8) until `resolved`; retries stay quiet | One rule for every background loop |
| 6491672 | R5-32 | `runtime::process` kept "already told" per meeting group: every start or update sent one "add a Deepgram key" notification per waiting meeting | Only a recording that ended in this run may notify, once (`notice::missing_key`); meetings waiting from before never do; saving a key resolves it. Flow test `tests/meetings_notifications.rs`: 5 waiting + restart → 0, a new recording → 1, its retries and an update → still 1 | A missing key is one fact, not one per meeting |
| 9b6c613 | Same class in HomeFund | Budget and due-payment alerts were remembered in memory only: every start repeated them, one notification each | Each budget/payment notified once across restarts, several in one check grouped ("N budgets…", "N payments…"); every notification shown logs `notification shown: <kind> (count n)` | Testers count notifications from nexus.log |
| e4c8bbd | R5-32 (view) | Waiting meetings were only visible one by one | The Meetings view shows one banner "N meetings waiting for the Deepgram key" with a button to Settings › Meetings › Deepgram | The view, not notifications, shows what waits |

## Meetings audio and meters

Branch `fix/meetings-audio`, from `main` (v0.1.13). Reference: Meeting Transcriber's `Audio/Capture` and `ChannelMeter`
(behaviour only). Nothing was compiled: `cargo fmt`, `tsc --noEmit` and `npm test` only; the new Rust flow tests
(`tests/meetings_meters.rs`, `one_start_click_makes_one_recording`) still have to run on the integrator's build.

| Commit | Finding | Before | After | Why |
| --- | --- | --- | --- | --- |
| 746165e | Root cause 1: meters "sometimes not" | `stop_meeting_meter` (sync, main thread) and `meeting_meter` (async, pool) raced: the view's cleanup stop could land after the next effect's start and kill the new meter; the meter also started before the event listener was attached | The UI sends meter starts and stops one after another; the listener is in place before the meter starts | Every source change or remount restarted the meters through that race |
| aeabeaa | Root cause 2: a meter died for good | A source that failed to open (mic held in exclusive mode, no device) or whose read failed (unplugged) ended its thread silently; nothing reopened it until the view remounted. The default mic was opened once and never followed | It reads as "nothing" and is opened again every second; on the default mic, a new Windows default is opened as soon as it appears. Flow test with a fake capture | MT reopens what it listens to when devices change |
| c97cc77 | Root cause 3: frozen or slow meters | WASAPI reads waited up to 500 ms for an event: with nothing playing on a loopback the meters moved twice a second; 10 readings/s at best | Reads end every 50 ms whatever arrives: 20 readings/s, as MT's 50 ms meter timer | MT's rate; a loopback gets no events in silence |
| 9631ac9 | R5-04 / root cause 4: a different "Default" mic than MT | Communications role (`eCommunications`) | Console role, Sound settings' "Default device", what MT marks; same in the list, the recording and the default-move check | A person moving from MT gets the same mic |
| 54227c0 | Meters ugly and jumpy | 120 React spans lit to the block's RMS; no fall; the words were the last block | MT's meter: 20 px bar of 3 px segments, lit to each block's peak and falling 20 dB per 1.5 s (animation frames, no re-render), hot zone from -12, the loudest peak as a marker standing proud, scale -60…0; words say the loudest of each 250 ms ("–" under -60, "nothing" in silence) and "peak x". UI flow test: a level event reaches the meter, a recording's doesn't | MT's ballistics and scale (`MeterBallistics`, `MeterScale`, `ChannelViewModel`) |
| 85bb758 | R5-07 / R5-28: test-mode meters frozen at -21.4 / -15.1 | The fake capture was a constant 440 Hz tone and a 220 Hz one in fixed bursts | Speech-like: syllables of varying loudness (-32 to -6 dBFS) in phrases with silences, different per channel | The meters could not be checked through the test MCP |
| 68c4c98 | R5-28: real meters in test mode | Test mode always metered the fakes | Test MCP tool `real_meters { on }`: the meters before recording hear the PC's real mic and audio; recordings keep the fakes, nothing kept or sent; set back to off with any scenario change (`set_test_capture`) | A tester can see the real meters move (SPEC test MCP list updated) |
| e6613d6 | R5-17: one click, two recordings 82 ms apart | Start stayed clickable until the core's `meetings-now-changed` came; the core started a second manual recording | The button is off from the click until the core answers; the core returns the manual recording already running instead of starting another | Double Deepgram/Claude cost and two Nodex notes |
| 8ccc543 | R5-17 test | – | Vitest: a double click on Start sends one `start_meeting`; Rust: two starts give one recording | Flow tests |
| 3db50dd | R5-01: short program list | Only programs playing audio, by their product name | Every program with a window, as MT, "name · window title" (the title only in the picker, never kept with the meeting), then the ones playing without a window; the playing ones say "· playing" | Slack or WhatsApp can be chosen before the call makes a sound; two windows told apart |
| dded359 | R5-02: native selects | Windows' light popup, system font and chevron | A themed drop-down (`ui/meetings/Picker.tsx`) for language, the others and me: tokens, chevron, the chosen one with the accent pill, arrows/Enter/Esc (Esc closes only the list); the device lists are read again when the window comes back to the front | MT's pickers; "Default" names Windows' default now |

## Tester round 5: Meetings A

Branch `fix/r5-meetings-a`, from `main` (v0.1.13). Nothing was compiled: `cargo fmt`, `tsc --noEmit` and `npm test` only.

| Commit | Finding | Before | After | Why |
| --- | --- | --- | --- | --- |
| 9cd52a8 | R5-20 | Settings › Meetings › Deepgram showed `meetings.deepgram.title`/`help`/`save`: `meetings.json` had two `deepgram` objects and the second (error reasons) replaced the first; the key state was a separate line below | One `deepgram` object (en, es); the key card says "Saved · Remove" or "No key saved", as MT's | A JSON object with a repeated key keeps only the last one |
| 184974d | R5-11 | Esc in the player's volume pop-up went back to the list (the detail's Esc = back saw the Volume button) | The pop-up handles Esc first: closes, focus back on Volume, the meeting stays | Esc should close the innermost thing open (RNF-16) |
| b3426ce | R4-03 | A transcript row showed under the sticky player, in the view's bottom padding | The player sticks at `-space-6` and fills that padding | Sticky stops at the scroll container's padding edge |
| 12f83eb | R5-22 | People: "You · 0 meetings", with This is me and Delete on it | Me counts the meetings where the mic spoke unnamed; a person called You/Tú/Yo is me when nobody is marked, so This is me and Delete go | The mic's voice is me even unnamed, and "You" was named by the mic |
| 77c5aab | R5-25 | The Nodex card kept "Waiting to send" after the waiting edit reached Nodex, also after reopening | `note_wait` emits `meetings-history-changed` when it clears the wait; the "Nodex didn't answer" line goes with it | The history was only read again on processing changes |
| e24b3f2 | R5-26 | "Summarising…" was a disabled button for as long as Claude took | "Summarising…" with Stop (`stop_meeting_summary`): the run is dropped before anything is saved, the summary shown stays | MT's Stop; Ignore has nothing to act on since Nexus doesn't queue it |
| e6c4695 | R5-21 | Summaries: two after-meeting choices, three models, no Suggest labels, no way to check Claude | Transcribe only and Do nothing added (SPEC RF-30 and decisions amended), Fable 5.2 for summaries, Suggest labels switch, Test | MT parity; a personal call without Claude spend; a dead session found before a meeting fails |
| 3a53a83 | R5-10 | No Corrections card on the meeting; corrections only by selecting words or in Settings | Corrections card (seen ×n, Edit) and MT's "Words that come out wrong": forms to tick and save, possible mistakes (No / Yes, that one), already fixed | MT parity; suspects are rare-and-alike only, as Nexus keeps no per-word confidence |

## Tester round 5: Meetings B

Branch `fix/r5-meetings-b`, from `main` (v0.1.13). Findings in `E:/nexus-build/findings-r5.md`; look and layout
against Meeting Transcriber's XAML (`Styles/Theme.xaml`, `MeetingListView`, `MeetingDetailView`, `LabelView`,
`SpeakerNamesView`, `RecorderView`). Nothing was compiled: `tsc --noEmit` and `npm test` only.

| Commit | Finding | Before | After | Why |
| --- | --- | --- | --- | --- |
| 7787061 | R5-06 | Maximized, Meetings sat in a 1120 px centred column with ~600 px empty each side | The home fills the window (the detail keeps its 1680 px reading cap) | MT's record card and list are as wide as its window |
| 9b3e736 | R5-03 | The others and Me stacked below a 1216 px window: the card was ~440 px tall, two rows fit | Side by side while each column gets 280 px (from a ~900 px window); rows closer | MT's card is one row of meters, ~270 px |
| ed5b2f0 | R5-13 | "0:00:16" chips and player, "00:16" transcript, "0:00:31 – 0:00:46" Who is who | One `clock`: m:ss under an hour, h:mm:ss after, everywhere in Meetings | One format per page |
| 57f578d | R5-14 | One fixed 15 s sample per voice, possibly talked over | MT's speaker map: the longest stretch nobody talks over, up to two "other stretches", "somebody always spoke over this voice" when none | Naming a voice needs a clean sample, as MT gives |
| 9af87ad | R5-15 | Label chips weren't clickable; only `#label` in search | A label or type chip opens its page: path steps (each a way up), "Meetings n", its meetings, MT's empty line; back returns to the meeting | MT's LabelView |
| 7eb7e29 | R5-31 | Segoe UI + Cascadia, the Windows cyan accent, Fluent greys, 28/20/14 sizes | Scoped `.theme-meetings` tokens: Space Grotesk / JetBrains Mono (bundled, OFL), MT's warm greys and tints, sage accent, 26/17/15/14/11 sizes, mono data lines; see `docs/decisions.md` for why it's Meetings-only. MT's enabled principal button is its ink (light on dark), grey while it can't be pressed: kept as MT draws it | The main reason it "looks nothing like MT" |
| e06873b | R5-30 | "● Recording · 0:04" was the Start button's label | A 62 px JetBrains Mono stopwatch under the buttons and a Recording/Paused line beside them; Start stays a button, off while recording (also on a recording's page) | MT's recorder |
| 8df285c, 8759505 | R5-29 | Paused: pop-up kept "● Recording… / Stop"; meters said "No sound" beside an old peak | Pop-up says Paused with Resume; meters read Paused; a peak shows only beside a sound. The pop-up window got `pause_meeting` | MT says Paused and resets the peak |
| 5d6eea6 | R5-08 | Pop-up and captions said "Other app" for All system audio | They name what records (All system audio, the program); nothing once it stopped | Say what is recorded |
| 5d6eea6, 8759505 | R5-18 | A 7 s recording's pop-up said "Saved, processing" though it waited; the page had Discard and Discard recording, stacked, under "approve Deepgram's cost" | Pop-up: "Saved: only 7 s. Process it?" with Process / Discard for 30 s; the page has one Discard beside Process under "Waiting for you: a very short recording". The pop-up window got `approve_meeting`, `delete_meeting` | The length is the reason to ask |
| f126453 | R5-09 | A recording row read "Meeting Dec 10, 2026, 8:44 AM" over the same date | "Untitled meeting", muted, as MT's "Unnamed" (call apps keep their name) | Don't repeat the date |
| a1c9ce6 | R5-19 | Search kept the 290 px record card above the results | The card steps aside while searching, unless something records (its Stop stays) | MT's search takes the window |
| f313d76 | R5-16 | A transcript line showed under the sticky player, in the view's bottom padding | The player reaches over that padding | Nothing scrolls out under it |
| 69a6041 | R5-12 | Three pickers (State, Owner, native date) under every pending item | One mono line "Open · Nobody · No date" that opens them | MT shows the item, not its chrome; owner/date aren't guessed from the text (the speaker isn't always the owner) |
| a4946dd | R5-27 | "Record this meeting?" didn't say what Record uses | A grey line: the remembered microphone · the language (the pop-up window may read them) | Known before the click |
| aa5e489 | look | Items, summary and transcript all 14 px; pill tags; approval rows red | MT's sizes (body 14, transcript and quoted turns 15), 28 px time chips, 4 px tag chips, rows waiting on a decision calm and in ink | MT's density and quieter statuses |

Not done here: R5-23, R5-24 (Settings › Meetings, agent A's files); R5-01/02/04/07/17 (sources, pickers, meters, double
start: the other lane). R5-06's "more columns at wide widths" was left out: MT's rows don't have them either.

## Integration (`rc/0.1.14`)

| Commit | Area | Before | After | Why |
| --- | --- | --- | --- | --- |
| 8b28159..15e72c9 | Merges | Five branches; decisions and night log overlapped each time | All rows and sections kept; migrations stay one sequence (8 `notified` after 7 `nexus_note_bodies`) | Every side's intent |
| 15e72c9 | Recorder | Audio's pickers, meter readings and double-click guard vs B's stopwatch, Recording/Paused state and paused meters | B's layout (Start beside Pause/Stop, stopwatch, state) with audio's `Picker`s, readings (`said`/`loudest`, "–" under the floor) and `starting` guard; a paused channel reads "Paused" | Coordinator's call: B's layout, audio's meter and pickers |
| 15e72c9 | Meetings detail and player | A kept `longClock` and Esc on the volume pop-up; B made every time `m:ss` (R5-13) and added label chips (`onTag`) | B's `clock` with A's Esc handling; DetailSide takes both `onTag` and `onCorrections`; "Untitled meeting" and B's Deepgram texts | R5-11, R5-13 |
| 5519e4c | Clippy | `interpret` grew an eighth argument (`as_secret`) | The registry is read from the app inside it | `-D warnings` |

## Meetings settings in Meetings

Branch `feat/meetings-gear`, from `rc/0.1.14`. Nothing was compiled: `cargo fmt`, `tsc --noEmit` and `npm test` only.

| Commit | Finding | Before | After | Why |
| --- | --- | --- | --- | --- |
| ddadf9e | Owner: settings inside Meetings | Meeting Transcriber's pages were a "Meetings" tab of the app Settings, ten tabs in a row | A gear at the top right of the Meetings home opens Meetings ⚙ in the view (Back, the ten pages in a left rail, the page's title over its cards, Esc = Back); the app Settings lost the tab and keeps one line in Connections, "Meetings settings are in Meetings ⚙" | MT keeps its settings behind its own gear |
| ddadf9e | Owner: deep links | The key banner and the detail's "Open Settings" went to Settings › Meetings › Deepgram or › Connections; the no-key notification opened Settings | All open Meetings ⚙ › Deepgram (`ui/meetings/settingsLink.ts`; the core's view id `meetings-settings-deepgram`) | The key card is on that page |
| ddadf9e | rc/0.1.14 i18n | The merge brought back the second `deepgram` object in `meetings.json` (R5-20's raw keys) | One object again (en, es) | A repeated JSON key keeps only the last one |

## Tester round 6: look

Branch `fix/r6-look`, from `rc/0.1.14`. Findings in `E:/nexus-build/findings-r6.md` (values measured on MT's own
meetings, `r6-mt-*.png`). Settings › Meetings left alone (moving behind the gear on `feat/meetings-gear`). Nothing was
compiled: `tsc --noEmit` and `npm test` only.

| Commit | Finding | Before | After | Why |
| --- | --- | --- | --- | --- |
| 890fe40 | R6-02, font | Two greys; Space Grotesk Light 300; backdrop 0.6 black | `--color-text-faint` #64615C for every mono data line; Regular 400 (MT's stems are 1-2 px at 15 px, as in r6-mt-en-detail1.png); backdrop 0.12; MT's combo, meter-hot and button tokens. Faint is ~3:1, data only (docs/decisions.md) | MT has three greys and regular text |
| ea2edce | R6-01, R6-07, R6-08 | Card padding 24, 32 px page sides, no divider, combos stretched | 40 px page sides, 20 px padding, 1 px divider 20 px from each channel when side by side, combos as wide as their choice (min 260) in #2F2E2C/#373634 | MT's measured card |
| 2207334 | R6-03, R6-04, R6-14 | Faded disabled buttons; 44 px squares in the card colour; toggles filled cyan | Principal act MT's ink fill, 46 px, disabled #2D2C29 with faint text; 42 px inset squares (#1B1A18 / #302F2C); a pressed toggle gets a 2 px ink ring; a locked picker keeps its fill | MT's buttons |
| d9356b1 | R6-05, R6-06 | Hot segments and peak in the lighter AA orange; scale muted with orange 0; readings 12 px muted | Lit hot zone and peak marker #B86038; scale faint, -12 orange, 0 in ink; readings mono 11 in ink, "–" before a reading, "nothing" when silent. Geometry (3/3/20 px) had come with the audio lane | MT's meter |
| 503ae1e | R6-10, R6-11 | M:SS; "Recording"/"Paused" words; Pause pressed = filled | H:MM:SS everywhere; the stopwatch row is the only state; Pause turns into Play; paused meters read nothing. The corner pop-up keeps its Paused + Resume (R5-29) | MT's card has no state words |
| 896b0f7, 3270fa2 | R6-12, R6-13 | "Dec 10, 2026, 8:57 AM" in the text face; 8 px gaps; "Untitled meeting"; Recording in accent | `2026-12-10 09:02 · 0:00:28` mono faint (Meetings' data lines only; sentences keep the UI-language `stamp`); 64 px rows 6 px apart; "Unnamed"; "Recording…" muted | MT's rows. No Ignore on queued rows: the core has no skip-processing command |
| 9bb42de | R6-15 | ⌃ hid the list | ⌃ "Show all" gives the list the window (record card hidden unless recording), ⌄ "Show less" brings it back | MT's ⌃ |
| d6a2350 | R6-16, R6-29 | 2 px white focus on search boxes | 1 px sage edge on focus (list search, labels dialog); dialogs dim the page ~12 %. "Similar" (semantic) search not added: not in SPEC | MT's boxes |
| 5cdd24c | R6-17..R6-22 | Borderless muted 17 px chips; "Speaker 1" under every item; turns "00:16" as links, You in cyan; 24 px abstract | 30 px inset time buttons in ink (items and every turn); no speaker line under items; speakers faint mono, You not coloured; abstract 20 px; header meta already mono ISO | MT's detail |
| 33651e3 | R6-23, R6-24, R6-26 | Provenance in the text face; right-aligned stacked buttons; "Summarising…" only; four bordered delete buttons | Provenance faint mono, model and ISO time; buttons left; while summarising a spinner, Summarising… and Stop, Transcribe again and the deletes hidden (Archive stays); Archive/deletes as muted text rows | MT's side panel |
| ab50999 | R6-27 | 8 px boxed track, 4 px cyan ticks, volume + mute buttons | 4 px track, played sage, 10 px sage thumb, 8 px sage ticks 10 px above, one volume button (mute = slider to 0) | MT's player |
| 1fb1a0e | R6-28 | Voices unboxed, "Nobody yet", green badge, small Save | An outlined card per voice (2 px #45423E), "Choose somebody", "only one voice" faint mono, 46 px Save | MT's Who is who |
| 1d57035 | R6-25, R6-03 | Principal buttons 32-44 px, varying | Every principal act in Meetings 46 px (corrections page's Save included) | One principal size, as MT |
| c90b8ac | (rule) | MeetingsView.css at ~690 lines | Detail rules in MeetingDetail.css | Files under ~400 lines |

R6-09: the language picker was already locked while recording; the device pickers stay live, as MT's are in
r6-mt-recording2.png (changing source mid-meeting is a feature). `Recorder.test.tsx`'s meter test failed once in four full
runs under load and passes alone: a timing flake in that test, not in these changes.

## Integration (`rc/0.1.15`)

| Commit | Area | Before | After | Why |
| --- | --- | --- | --- | --- |
| 1013571 | Merge of `fix/r6-look` | Its `meetings.json` (en, es) brought back the second `deepgram` object that `feat/meetings-gear` had removed (the R5-20 regression), and both changed `untitled` | One `deepgram` object (the full one: key page and failure reasons); `untitled` is r6's "Unnamed" / "Sin nombre"; every i18n file checked for duplicate keys | A duplicate key silently drops the first object's strings |

## Tester round 7: bar

| Commit | Finding | Before | After | Why |
| --- | --- | --- | --- | --- |
| 7c42f4a | R7-07 | The fake Deepgram answered 413 to any upload over axum's 2 MB default (a recording over ~1 min) | `/deepgram/v1/listen` takes a body of any size (`DefaultBodyLimit::disable()`) | Long recordings must be testable end to end; real Deepgram was never affected |
| 5594bf1 | R7-17 | English amount hint "like 41000 or 12,50" | "like 41000 or 12.50" (Spanish keeps 12,50) | The example follows the UI language. The commit cites RNF-13 by mistake: the requirement is RNF-12 (languages) |
| 151f666 | R7-15 | A bar hidden by focus loss kept its card for 2 min; the next phrase after reopening rewrote that old card as a correction (a café card became Taxi) | Hiding drops an unconfirmed card (and a card still on its way then; its phrase stays in the input); answers and choices still come back for follow-ups. Vitest: hide → reopen → the new phrase goes with `current: null` | Only typing while the card is on screen is a correction. Esc's handler already cancelled any `reply` (a card included): the tester's "Esc closed it" was the bar hiding by focus loss, which never ran `cancel()` |
| 7875a8d | R7-16 (R4-17) | History "Dec 10, 2026, 9:54 AM" | "2026-12-10 09:54" in mono, Meetings' `isoStamp` | One date format for a moment on its own; `stamp` stays for sentences (Sync's "Last attempt …") |

R7-16's other remark, Inbox amounts without currency ("45,900"), is left open: the fake delivery carries no currency, and
`amountOf` already shows one when the proposal has it.

## Tester round 7: Meetings

Branch `fix/r7-meetings`, from `main` v0.1.15. Findings in `E:/nexus-build/findings-r7.md` (`r7-nexus-*.png` against
`r6-mt-*.png`). Nothing was compiled: `cargo fmt`, `tsc --noEmit` and `npm test` only; R7-12 changes Rust that still
needs the integrator's build.

| Commit | Finding | Before | After | Why |
| --- | --- | --- | --- | --- |
| 0fbebb4 | R7-04 | "-12.4 dBFS"; paused, the peak line went away | "-12.4", no unit; paused, "peak -0.4" stays (the bar's marker still clears) | MT's readings have no unit and keep the peak while paused |
| e6789c5 | R7-13 | A processing row said "Processing" | "Transcribing…" / "Summarising…" (es "Transcribiendo…" / "Resumiendo…") | MT's words. The core has no queued step, so no "Queued…" or "Ignore" |
| 4e5f22c | R7-01 | Each caption line pushed Pause, Stop and the stopwatch ~22 px down, so clicks landed on the caption | Captions sit under the stopwatch in a box three lines tall (`--captions-lines`), newest at the bottom | Nothing under the pointer may move. MT has no caption block |
| aa6ced8 | R7-02, R7-03 | Windows blue selection; classic light scrollbar | Sage selection (`--color-selection`), thin scrollbar in `--color-scrollbar`, both scoped to `.theme-meetings` (prompt too) | Unthemed Windows parts in MT's look |
| a024cf6 | R7-10 | Focus and PageDown could stop under the sticky player; Who is who's Cancel/Save were below the fold at 1217x840 | `scroll-padding-bottom: --player-bar-height` while a player shows; Who is who's footer is sticky at the bottom, on the card colour | MT's page never hides anything under its bar; Save must be reachable |
| 54e54c6 | R7-09 | Native selects: summary versions, who-is-who names, corrections "Where"/"Match", action state/owner, every settings combo | All are the themed `Picker` (new `describedBy` for the hints) | MT's combos are all themed |
| 7881219 | R7-11 | "General" (and Summaries, People, Labels, Types, Recording) twice: page title and card title; text-only rail; no "Your name" | One heading per page; Fluent icons in the rail (pencil, mic, chat, note…); General › You › Your name renames the "me" person (or makes one) | MT's General has "Your name": the mic voice's name in transcripts and Who is who |
| d3af2cb | R7-12 | "2 meetings, 8.4 MB" with 6 in the list | The count is every meeting in the store; sizes stay the folder's | It counted only folders on disk (recordings made here) |

## Integration (`rc/0.1.16`)

| Commit | Area | Before | After | Why |
| --- | --- | --- | --- | --- |
| b237142 | Merges | `fix/r7-bar` merged clean; `fix/r7-meetings` overlapped only in the night log | Both sections kept; no duplicate keys in any i18n file | – |
| 50bb0cb | Recorder test | The idle-meter test failed once in a full run (`-60` instead of `-12.5`): the level was emitted before the card had subscribed | The test emits until the level lands | The known timing flake, fixed |
