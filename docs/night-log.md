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
