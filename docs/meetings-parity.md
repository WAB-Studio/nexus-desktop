# Meetings: parity with Meeting Transcriber

What Meeting Transcriber (MT, `meeting-transcriber-net`) does for the user, and where Nexus stands. Nexus takes MT's
behaviour and data model, not its code. Status: **done**, **partial** or **missing**. Size: **S** (an hour or two,
one or two files), **M** (a day, a handful of files), **L** (several days or a new subsystem). "Needs" names the
items that must land first. Where Nexus differs on purpose (`SPEC.md` wins), the row says "Nexus rule".

Paths: `core/` is `src-tauri/src/modules/meetings/`, `store/` is `src-tauri/src/adapters/meeting_store/`, `ui/` is
`ui/meetings/`, `cmd` is `src-tauri/src/commands/meetings.rs` (plus `ui/api/meetings.ts`, `build.rs`, `lib.rs`,
`capabilities/meetings.json` for each new command), `i18n` is `ui/i18n/{en,es}`.

## The base: MT's data model (round 1, done)

| # | Item | Status | Files | Size | Needs |
| --- | --- | --- | --- | --- | --- |
| D1 | MT's 19 meeting tables + FTS5 in the encrypted store (migration) | done | `store/schema.sql`, `adapters/store.rs` | – | – |
| D2 | `MeetingStore` port and SQLCipher adapter (begin/end, transcription, extraction, list, detail, search, rename, labels, voices, delete halves, Nodex note) | done | `ports/meeting_store.rs`, `store/*.rs`, `core/model.rs` | – | D1 |
| D3 | Recording writes the `meetings` row at start and `duration_ms` at the end; the service holds `Arc<dyn MeetingStore>` | done | `core/service.rs`, `core/service/start.rs`, `core/runtime.rs`, `commands/outbox.rs` (manage the store) | M | D2 |
| D4 | Processing writes `utterances`, `transcription_runs`, `artifacts` (audio chunks, `app.json`/`mic.json`, `manifest.json`) instead of `transcript.md` | done | `core/processing.rs`, `core/transcript.rs`, `core/attribution.rs` | M | D3 |
| D5 | Extraction in MT's shape (abstract, title, summary, decisions/actions/open questions with `utterance_ordinal`, `start_ms`, `end_ms`, `speaker_label`, `quoted_text`; items citing a missing turn dropped) written as an `extraction_run` instead of `summary.json` | done | `core/summary.rs` (prompt + parse into `model::Extraction`), `core/processing.rs` | M | D4 |
| D6 | Nodex note built from the tables; `nodex_notes` kept | done | `core/note.rs`, `core/processing.rs` | S | D5 |
| D7 | Views and MCP read the tables (`meetings_history`, `meeting_transcript`, detail, `mcp.rs`) instead of `archive.rs`/`overview.rs` folder reads; `edit.rs` edits rows | done | `core/overview.rs`, `core/archive.rs`, `core/edit.rs`, `core/mcp.rs`, `cmd`, `ui/api/meetings.ts`, `ui/MeetingDetail.tsx`, `ui/DetailSide.tsx`, `ui/Transcript.tsx` | L | D5 |
| D8 | One-time move of existing folder meetings into the tables on first start (folders kept) | done | new `core/import.rs`, `core/runtime.rs` | M | D4, D5 |
| D9 | `tests/meetings_processing.rs` asserts rows instead of `transcript.md`; `forget.rs` (RNF-07 test runs) also deletes rows | done | `tests/meetings_processing.rs`, `core/forget.rs` | S | D7 |
| D10 | Manual move of MT meetings: SQL (ATTACH + INSERT…SELECT per table) and where the audio goes, in `SPEC.md` › Meetings and `docs/decisions.md` | done | `SPEC.md`, `docs/decisions.md` | S | D1 |

## Recording

| Feature | Status | Files | Size | Needs |
| --- | --- | --- | --- | --- |
| Two sources: the others (one program) and the microphone; MT's channel order (0 others, 1 mic) | done | | | |
| Choose "the others" (all audio or one program) and "me" (a microphone or none) and the spoken language before starting; all three remembered for the next meeting and editable in Settings › Meetings › Recording; a detected call's "Record" uses the remembered mic and language | done | `core/sources.rs`, `core/defaults.rs` (`meetings/recording.json`), `commands/meetings_recording.rs`, `ui/Recorder.tsx`, `ui/choice.ts`, `ui/RecordingSettings.tsx` | | |
| Live meters with dBFS, "nothing", peak, on both channels, before and while recording (a recording meters what it writes) | done | `core/meter.rs`, `core/recorder/channel.rs`, `ui/meter.ts` | | |
| Pause / carry on, stop, elapsed time (pauses left out of the clock, the tray and the stored length, also after a cut: `manifest.paused_ms`) | done | `core/recorder.rs`, `core/manifest.rs`, `ui/live.ts` | | |
| Detection of a call and "Record this meeting?" | done | Nexus rule (RF-27): never records without a click; closes with X or after 30 s as "Not now" | | |
| Recovery after a crash: keep or discard | done | Chunks + `manifest.json` (written all or nothing) instead of MT's spool; offered in the prompt window and on the meeting's page in the list ("Cut short"); a kept one stores its length (last chunk write, pauses left out) | | |
| Live captions while recording | done | Nexus only (RF-30); a failure stays on screen with its reason | | |
| "All audio" (whole-machine loopback) as the others' source | done | `AudioSource::System` (default output's loopback, followed when Windows changes it); a channel behind the meeting's clock (a loopback while nothing plays, a source opened late) writes the gap as silence so both channels stay aligned | | |
| Change the others' program (or all audio) or the mic (or none) mid-meeting | done | The card's pickers stay on while recording (`change_meeting_others`, `change_meeting_mic`); the channel opens the new source before letting the old one go, a refusal keeps the old one and says so; each change is a `capture_source_changes` row (MT's table, migration 6) | | |
| A channel that stops on its own / device moved / mic back: told to the user | partial | Done: a channel whose source ends or won't open (`ChannelNow.stopped_at_ms`: "stopped responding at 14:02…, the other is still recording"), the followed program closed (`program_gone`, from the detection tick's processes) or silent for 10 s from the start, with MT's ways out (Change, Record all audio) and "Try again" + "Microphone back" for the mic (`ui/RecorderNotices.tsx`). Missing: "Now recording X instead of Y" when Windows moves the default device mid-meeting (needs the device-change notifications behind the audio port; the default mic is opened once, so an unplugged one stops and "Try again" opens the new default) | S | – |

## Transcription

| Feature | Status | Files | Size | Needs |
| --- | --- | --- | --- | --- |
| Deepgram nova-3, speakers as `chN:speaker_M`, language passed (`multi` default) | done | | | |
| The paid response kept, never re-bought | done | `app.json`/`mic.json` as `deepgram_response` artifacts | | |
| Several meetings at once: mic lines placed in the right one | done | Nexus only (RF-29); doubtful line → `confidence = 0` in D4 | | |
| Cost estimate and approval before paying; "After recording: transcribe / summarise / nothing" | missing | Unblocked: RF-30 now makes it a setting (default automatic). `core/processing.rs`, `core/service.rs` (wait for approval), `cmd`, `ui/MeetingsSettings.tsx`, `ui/DetailSide.tsx`, i18n | M | D4 |
| Clear reasons: no key, no credit, rate limit, refused key, not reached | partial (only missing key) | `adapters/deepgram.rs` (classify), `core/processing.rs`, `ui/MeetingList.tsx`, i18n | S | – |
| Transcribe again (new run, explicit approval) | missing | `core/processing.rs`, `cmd`, `ui/DetailSide.tsx`, i18n | M | D4, cost approval |

## Summary and extraction

| Feature | Status | Files | Size | Needs |
| --- | --- | --- | --- | --- |
| Abstract, title, summary prose | done | `summaries`, `meetings.title` | | |
| Decisions, actions (due date), open questions citing turn, times and quote | done | Shown in the detail; chips that seek are a separate row | | |
| Timestamp chips that seek the player; tick marks on the player | missing | `ui/DetailSide.tsx`, `ui/Player.tsx`, `ui/MeetingsView.css` | S | D7 |
| Summarise again (new extraction run, replaces the Nodex note) | missing | `core/processing.rs`, `cmd`, `ui/DetailSide.tsx`, i18n | S | D5, D6 |
| Choose among earlier summaries ("Summaries" select, latest marked) | missing | `store/read.rs` (runs list, choose), `cmd`, `ui/DetailSide.tsx`, i18n | M | D7 |
| Action item state (open/done/dropped) and owner (`action_item_progress`) | missing | `store/edit.rs`, `cmd`, `ui/DetailSide.tsx`, i18n | M | D7, People |
| Refusal reasons when a summary is rejected (no evidence, no such turn, quote not in turn…) | missing | `core/summary.rs` (checks), `ui/DetailSide.tsx`, i18n | M | D5 |
| Label suggestions after a summary | done | The extraction proposes project labels, reusing existing ones | | |
| Summary model / effort setting | partial | Nexus rule: Nexus's own Claude model setting | – | |

## Meeting detail

| Feature | Status | Files | Size | Needs |
| --- | --- | --- | --- | --- |
| Rename, transcript with names and times, player (play, seek, volume) | done | | | |
| "Who is who": voice → name, listen to a sample | partial | In `speaker_assignments` (names become `people`); missing: the dropdown of people | S | – |
| Labels picker (projects tree) | done | `meeting_labels` over the `labels` tree | | |
| Types on a meeting (#Demo) | missing | `store/` (meeting_types, links), `cmd`, `ui/LabelsPicker.tsx`, i18n | M | D7 |
| Delete audio / transcript / meeting with MT's rules (one half must stay) | done | `store/edit.rs`, `core/edit.rs`; the refusal shows as the generic error (a clear message is S) | | |
| Archive / unarchive; archived hidden from the list | missing | `store/edit.rs`, `cmd`, `ui/DetailSide.tsx`, `ui/MeetingList.tsx`, i18n | S | D7 |
| Corrections card: wrong → right, this meeting / a label / everywhere, applied when shown | missing | new `store/corrections.rs`, `core/` (apply), `cmd`, new `ui/Corrections.tsx`, i18n | M | D7 |
| Correct a word from the transcript (select → Correct) | missing | `ui/Transcript.tsx` | S | Corrections |
| Participants card (people in the meeting) | partial (names only) | `ui/DetailSide.tsx` | S | People |
| Mute button | missing | `ui/Player.tsx` | S | – |

## List and search

| Feature | Status | Files | Size | Needs |
| --- | --- | --- | --- | --- |
| List with date, length and state; show less / show all | done | | | |
| Search titles and tags | done (in the UI) | | | |
| Full-text search over transcripts, summaries, people, labels (FTS5), with where it was found (Title / Summary / Labels) | partial (`store/read.rs::search` over turns, used by the MCP; the list still filters in the UI) | `store/read.rs` (summaries_fts, meetings_fts, labels_fts), `cmd`, `ui/MeetingList.tsx`, i18n | M | D7 |

## People, labels, types (Settings)

| Feature | Status | Files | Size | Needs |
| --- | --- | --- | --- | --- |
| People: list, rename, delete, "me" (your name) | missing | new `store/people.rs`, `cmd`, new `ui/PeopleSettings.tsx`, `ui/MeetingsSettings.tsx`, i18n | M | D7 |
| Labels on people (`person_labels`) | missing | `store/people.rs`, `ui/PeopleSettings.tsx` | S | People |
| Projects tree (3 deep): add, rename, delete | partial (read-only tree from tags) | `store/labels.rs`, `cmd`, `ui/MeetingsSettings.tsx`, i18n | M | D7 |
| Projects: move and merge | missing | `store/labels.rs`, new `ui/LabelMove.tsx`, i18n | M | Projects CRUD |
| Types: add, rename, delete, merge | missing | new `store/types.rs`, `cmd`, `ui/MeetingsSettings.tsx`, i18n | M | D7 |

## Settings pages

| Page | Status | Files | Size | Needs |
| --- | --- | --- | --- | --- |
| Deepgram key | done | Nexus rule: credential store (RNF-05) | | |
| General (theme, language) | done | Nexus's own General | | |
| Nodex (server, key, sync state, sync past meetings) | partial | Nexus rule: one sign-in for every app. Missing: per-meeting sync state list and "sync past meetings" (`nodex_notes`) | M | D6 |
| Summaries (model, effort, after recording) | missing | Unblocked (RF-30 setting); with cost approval | M | D4 |
| Storage (move the meetings folder, export audio/transcripts/summaries) | missing | Nexus keeps meetings in app data; export would be `core/export.rs`, `cmd`, `ui/MeetingsSettings.tsx` | M | D7 |

## Other

| Feature | Status | Notes |
| --- | --- | --- |
| Read-only MCP over the meetings | done | Nexus rule (RF-33): local HTTP, not stdio; `list_meetings`, `get_meeting`, `get_transcript`, `search_meetings` over the tables |
| Command line | missing | Not in the SPEC; not planned |

## Order

D3 → D4 → D5 → (D6, D7, D8) → D9; D10 any time. After D7 the rest splits into independent lanes: (a) chips,
ticks, mute, archive, delete rules; (b) people + who-is-who dropdown + participants; (c) labels CRUD + types;
(d) corrections; (e) FTS search; (f) summarise again + summary choice + refusal reasons; (g) recording extras
(all audio, source change, channel notices). Cost approval and the Summaries page go to lane 2 (RF-30 amended).

## Tester findings (v0.1.5 build)

| Finding | Status | Files | Size |
| --- | --- | --- | --- |
| Page heading and list heading both "Meetings" | done | The v2 view has "Record a meeting" and "Meetings" only | – |
| Recording meetings missing from the list ("No meetings yet" while two recorded) | done | `ui/meetings/entries.ts`, `ui/meetings/MeetingList.tsx` (recording rows with "Recording" and their start) | – |
| Live captions fail silently (`Deepgram live: HTTP error: 405`); the fake Deepgram refuses the live websocket in test mode | done | `core/captions.rs`: every recording has a caption that says connecting, listening, or why not (`live::Trouble`: no key, refused key, no credit, rate limit, unreachable, stopped) while it lasts; `ui/meetings/CaptionText.tsx` in the card, the prompt window and the live view. The fakes' socket answers the `/deepgram/v1/listen` upgrade itself with interim and final results (`testing/fakes/live.rs`; axum's `ws` would need a new crate) | – |
| After Stop, "Summarizing…" / "Nothing to do" forever while waiting for a Deepgram key | done | v2: the step is `deepgram_key` until a key exists; the list says "Missing Deepgram key" and the detail links to Settings › Connections | – |
| Meeting details (date, app, sources) in monospace | done | Prompt details in the text font; mono stays for clocks and meters | – |
| Pink Stop button with dark text, low contrast | partial | Dark theme's `--color-on-danger` on `--color-danger` measures about 10:1; the look (MT's red with white text) is a token change for the UI lane | S |
| No transcript, level meter or per-meeting mic indicator while recording | done | `ui/meetings/LiveRecording.tsx` in the detail: elapsed time, pause/stop, both meters with peak (the recording's own levels), which microphone this meeting gets (none, stopped, or shared with another recording, RF-29), the channel notices and the live captions or why there are none | – |

