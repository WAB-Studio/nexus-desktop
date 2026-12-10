# Night log

## Meetings: recording

| Commit | Feature | Before | After | Why |
| --- | --- | --- | --- | --- |
| b8f8e5c | Manifest and Deepgram cache written all or nothing | `fs::write` (cache) and a temp file renamed without flushing (manifest): a crash could leave a truncated file | Temp file beside it, flushed to disk, renamed over (`manifest::write_whole`) | Crash recovery and "never pay twice" rely on those files |
| 95ae1f9 | Source choice, remembered defaults, meters, pauses | Others = one window's program only; mic = default or a device; meters only before recording, peak only on the mic; elapsed time counted pauses | Others = all audio or a program; me = a mic or none; remembered in `recording.json` and Settings › Meetings › Recording (detected calls use the mic and language); both meters with peak before and while recording; pauses left out of clock, tray and stored length; channels padded with silence to stay aligned | MT's card; owner asked for nothing loose in source choice |
| 3164084 | Change sources mid-meeting | Pickers locked while recording | Pickers change the running recording; the new source opens before the old one goes; `capture_source_changes` row (migration 6, MT's table) | MT parity ("Change") |
| c78db5e | Channel notices | A channel that died kept silent | "Stopped responding at…", program closed, program silent 10 s, with Change / Record all audio / Try again + "Microphone back" | MT parity; the user must know what is not being recorded |
| bf2d8e2 | Live captions errors + test fake | No key: no captions and no word; Deepgram refusal only in the log; the fake refused the websocket (405) | A caption per recording says connecting, listening or why not, until it ends; the fakes answer the live websocket | Tester finding: captions failed silently and couldn't be tested |
| ad7c215 | Live view in the detail | A recording meeting's page was empty; a cut-short one had no actions | Elapsed, pause/stop, both meters, mic indicator (none / stopped / shared, RF-29), notices, captions; cut short: Keep / Discard | Tester finding: no transcript, meter or mic indicator while recording |
