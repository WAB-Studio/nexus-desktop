# Night log

One line per commit, so each change can be reviewed and reverted on its own.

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
