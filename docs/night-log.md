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
