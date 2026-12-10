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
| Choose "the others" (all audio or one program) and "me" (a microphone or none) and the spoken language before starting; the sources remembered for the next meeting and editable in Settings › Meetings › Recording, the language is Settings › Meetings › Deepgram's (the card's picker edits it); a detected call's "Record" uses the remembered mic and that language | done | `core/sources.rs`, `core/defaults.rs` (`meetings/recording.json`), `commands/meetings_recording.rs`, `ui/Recorder.tsx`, `ui/choice.ts`, `ui/RecordingSettings.tsx` | | |
| Live meters with dBFS, "nothing", peak, on both channels, before and while recording (a recording meters what it writes) | done | `core/meter.rs` (20 readings/s, reopens a failed source, follows the default mic), `core/recorder/channel.rs`, `ui/meter.ts`, `ui/LevelMeter.tsx` (MT's segmented bar, 20 dB/1.5 s fall, loudest-peak marker) | | |
| Pause / carry on, stop, elapsed time (pauses left out of the clock, the tray and the stored length, also after a cut: `manifest.paused_ms`) | done | `core/recorder.rs`, `core/manifest.rs`, `ui/live.ts` | | |
| Detection of a call and "Record this meeting?" | done | Nexus rule (RF-27): never records without a click; closes with X or after 30 s as "Not now" | | |
| Recovery after a crash: keep or discard | done | Chunks + `manifest.json` (written all or nothing) instead of MT's spool; offered in the prompt window and on the meeting's page in the list ("Cut short"); a kept one stores its length (last chunk write, pauses left out) | | |
| Live captions while recording | done | Nexus only (RF-30); a failure stays on screen with its reason | | |
| "All audio" (whole-machine loopback) as the others' source | done | `AudioSource::System` (default output's loopback, followed when Windows changes it); a channel behind the meeting's clock (a loopback while nothing plays, a source opened late) writes the gap as silence so both channels stay aligned | | |
| Change the others' program (or all audio) or the mic (or none) mid-meeting | done | The card's pickers stay on while recording (`change_meeting_others`, `change_meeting_mic`); the channel opens the new source before letting the old one go, a refusal keeps the old one and says so; each change is a `capture_source_changes` row (MT's table, migration 6) | | |
| A channel that stops on its own / device moved / mic back: told to the user | done | A channel whose source ends or won't open (`ChannelNow.stopped_at_ms`: "stopped responding at 14:02…, the other is still recording"), the followed program closed (`program_gone`, from the detection tick's processes) or silent for 10 s from the start, with MT's ways out (Change, Record all audio) and "Try again" + "Microphone back" for the mic (`ui/RecorderNotices.tsx`). Windows moving the default device: polled on the detection tick (every 3 s) through the audio port (`AudioCapture::default_device`, WASAPI's default output and default (console) mic) instead of MT's `IMMNotificationClient`, which would need a COM object in the `windows` crate; under "all audio" the loopback follows by itself and the card says MT's "Now recording ‘X’ instead of ‘Y’." for 30 s with a `capture_source_changes` row; a recording on the default mic (opened once) is switched to the new default (`Change::Mic`, as the picker does) and then says so (`Meetings::defaults_now`, `runtime::follow_default_mic`, `Stage::Recording.moved`). A move is seen up to 3 s late | – | – |

## Transcription

| Feature | Status | Files | Size | Needs |
| --- | --- | --- | --- | --- |
| Deepgram nova-3, speakers as `chN:speaker_M`, language passed (`multi` default) | done | | | |
| The paid response kept, never re-bought | done | `app.json`/`mic.json` as `deepgram_response` artifacts | | |
| Several meetings at once: mic lines placed in the right one | done | Nexus only (RF-29); doubtful line → `confidence = 0` in D4 | | |
| Cost estimate and approval before paying; "After a meeting: automatic / ask me first" | done | Nexus rule (RF-30 amended): two choices, not MT's three. Settings › Meetings › Summaries; with "ask", `approval::may_pay` holds the group (`Meetings::hold`, step `approval`) unless already paid (transcribed or both Deepgram answers kept); the detail shows the estimate (`meeting_cost`, `core/cost.rs`) and "Transcribe and summarise" (`approve_meeting`). Approval lives in memory: after a restart it is asked again (nothing was paid) | – | – |
| Clear reasons: no key, no credit, rate limit, refused key, not reached | done | `adapters/deepgram/mod.rs` classifies the answer (401/403 refused key, 402 no credit, 429 rate limit, 408/5xx or no answer not reached, the rest "refused the request") as `live::Trouble`, carried in the error and read back by `Trouble::of` where processing fails (`runtime.rs` → `Meetings::troubled`, `Stage::Processing.trouble`); the list row says it short and the detail says MT's text ("…Nothing was charged.") and what to do, with "Open Settings › Connections" for a key (`ui/MeetingList.tsx`, `ui/MeetingDetail.tsx`, i18n `meetings.deepgram`) | – | – |
| Transcribe again (new run, explicit approval) | done | Nexus only (MT has none). `ui/TranscribeAgain.tsx` in the summary card asks first with the estimate (`meeting_cost`): "Transcribe again (≈ $x)"; `transcribe_meeting_again` (`commands/meeting_detail.rs`) is refused while the meeting is recorded or processed or during a test run; `core/again.rs` sends both channels without the cache (`transcript::transcribe`), keeps both answers only once both came, and saves a new `transcription_run` whose turns replace the old ones (`store/write.rs`). The summary shown stays, marked older than the transcript with "Summarise again" offered, its text only: no time chips, unfolded turns, voices or player ticks until summarised again (`ui/Insights.tsx` `isStale`); its items are re-pointed to a turn that exists (or dropped when none is left) in the same transaction, foreign keys deferred, so it holds whether SQLite checks them or not; a Deepgram refusal says why with the list's reasons and changes nothing. The meetings held at the same time aren't looked at again (no line marked doubtful, RF-29) | – | – |

## Summary and extraction

| Feature | Status | Files | Size | Needs |
| --- | --- | --- | --- | --- |
| Abstract, title, summary prose | done | `summaries`, `meetings.title` | | |
| Decisions, actions (due date), open questions citing turn, times and quote | done | Shown in the detail; chips that seek are a separate row | | |
| Timestamp chips that seek the player; tick marks on the player | done | `ui/Insights.tsx` (chip seeks and unfolds the cited turn ±2, as MT), `ui/Player.tsx` (ticks), `ui/Transcript.tsx` (a line's time seeks), `ui/Detail.css` | – | |
| Summarise again (new extraction run, replaces the Nodex note), with MT's Stop | done | `core/again.rs` (new run from the turns as they stand), `core/renote.rs` (note edited), `commands/meeting_detail.rs` (`summarise_meeting_again`: refused while the meeting is recorded or processed, or during a test run; `stop_meeting_summary` drops Claude's run before anything is saved, R5-26), `ui/SummaryCard.tsx` ("Summarising…" with Stop). Nexus runs it while the person waits instead of queuing a job, so MT's Ignore (decline a queued step) has nothing to act on | – | |
| Choose among earlier summaries ("Summaries" select, latest marked) | done | `store/runs.rs` (MT's "run that counts", versions, choose), `core/renote.rs` (the Nodex note follows: `edit_note` replaces the last body sent, or the note is written if it never was), `commands/meeting_detail.rs` (`show_meeting_summary`), `ui/SummaryCard.tsx` (also shows who transcribed/summarised and when) | – | |
| Action item state (open/done/dropped) and owner (`action_item_progress`) | done | `store/actions.rs` (progress per item of the summary shown; owner by name, made a person if new; due date corrected on the item), `commands/meeting_detail.rs` (`set_meeting_action`), `ui/ActionControls.tsx`. MT keeps this table but has no screen for it; the owner list is the meeting's named voices until People (lane B) lists everyone | – | |
| Refusal reasons when a summary is rejected (no evidence, no such turn, quote not in turn…) | done | A refused run is kept unaccepted with MT's condition in `extraction_runs.last_error` (`store/runs.rs`; SPEC leaves `extraction_refusals` out), and the detail says "Summary refused" / "The last one was refused" with MT's reason texts (`ui/SummaryCard.tsx`). Nexus refuses only `not_the_schema`: on "Summarise again", and now also on first processing (`core/processing.rs` keeps the refused run; the failed meeting's card says "Summary refused. What came back is not in the shape of a summary." with Try again, `Stage::Processing.refused`). Where MT would refuse for a citation (`no_such_turn`, `not_the_turn_cited`, `quote_not_in_the_turn`) D5 mends instead; `core/summary.rs` counts each and the accepted run keeps them in its `last_error` (`mended no_such_turn=2 …`, MT leaves it empty once accepted), so the summary card says "Meeting Transcriber would have refused this summary; Nexus mended it instead:" with what and how many | – | – |
| Label suggestions after a summary | done | The extraction proposes project labels, reusing existing ones | | |
| Summary model / effort setting | done | Settings › Meetings › Summaries (`MeetingsSettings.summary_model`, `summary_effort` → `ClaudeInterpreter::set_extract`, the sidecar's `effort`); default Opus, high | – | |

## Meeting detail

| Feature | Status | Files | Size | Needs |
| --- | --- | --- | --- | --- |
| Rename, transcript with names and times, player (play, seek, volume) | done | The sticky player covers the view's bottom padding, so no transcript row shows under it (R4-03); Esc in the volume pop-up closes it only (R5-11) | | |
| "Who is who": voice → name, listen to a sample | done | A dropdown of people ("Nobody yet", everybody with me marked, "New…" to type somebody new, who becomes a person on Save); the mic starts as me | – | – |
| Labels picker (projects tree) | done | `meeting_labels` over the `labels` tree | | |
| Types on a meeting (#Demo) | done | In the labels picker ("Create «#X» as a type", ticks with counts) and as chips on the detail; `types` on each listed meeting. Not yet a tag on the Nodex note (MT adds it there) | – | – |
| Delete audio / transcript / meeting with MT's rules (one half must stay) | done | `store/read.rs` (`removable`, MT's `WhyNot`), `core/edit.rs` (`not_removable` refusal), `ui/DetailSide.tsx` (a half's button shows only while it may go, as MT); deleting the audio stops the player | | |
| Archive / unarchive; archived hidden from the list | done | `store/edit.rs`, `commands/meeting_detail.rs` (`archive_meeting`), `ui/DetailSide.tsx` (archiving goes back to the list, as MT), `ui/MeetingList.tsx` (Nexus addition: a "show archived" toggle, since MT has no way back to an archived meeting but search) | – | |
| Corrections: wrong → right, this meeting / a label / everywhere, exact or any case, applied when shown | done | Settings › Meetings › Corrections (list, add, edit, delete; `ui/meetings/settings/Corrections.tsx`); `core/corrections.rs` applies them as MT (whole words, longest first, narrowest scope) to titles, abstracts, summaries, items and turns when read (`meetings_history`, `meeting_transcript`); port `MeetingLibrary`, `store/corrections.rs`. Not applied to the Nodex note nor the MCP; added from the detail by selecting words in the transcript | – | – |
| Correct a word from the transcript (select → Correct) | done | Selecting a few words of a line (up to 80 characters, one line) shows "Correct “…”…" by the transcript's title (`ui/Transcript.tsx`); `ui/CorrectWord.tsx` takes how it is written, where (this meeting by default, one of its labels, or every meeting) and the match, and saves it with `save_meeting_correction` as the Corrections page does; the transcript and the meeting are read again, corrected | – | – |
| Corrections card on the meeting and "Words that come out wrong" (how a word came out written, tick and save; possible mistakes; already fixed) | done | R5-10: `ui/CorrectionsCard.tsx` (corrections seen in the transcript, ×n, and Edit; `meeting_corrections_seen`), `ui/WordReview.tsx` (MT's CorrectionsView), `core/mistakes.rs` (MT's `LikeTyped` and suspects: rare words of the meeting alike to one said 5× as often), `commands/meeting_words.rs`. Nexus keeps no confidence per word, so suspects are only rare and alike; "No" hides one while the view is open (MT stores a right spelling) | – | – |
| Participants card (people in the meeting) | done | Voices put on the same person are one row, with their turns | – | – |
| Player memory: a 3 h meeting isn't loaded whole (the mixed WAV is ~345 MB) | done | Nexus only. The `meeting_audio` command that returned the whole WAV is gone; the player's `<audio>` streams `meeting-audio://localhost/<id>` (`commands/meeting_player.rs`, registered in `lib.rs`, `media-src` in `tauri.conf.json`'s CSP), which answers byte ranges of at most 2 MB: MT's `audio.wav` read from disk, or both channels' chunks mixed as each range is asked for (`core/player.rs`, a WAV header then the mixed samples). Only a meeting's folder is reachable (the path must be a meeting id). The export writes `audio.wav` the same way, 8 MB at a time | – | – |
| Mute button | done | `ui/Player.tsx` (gives back the volume it had, as MT); MT has no speed control, so neither does Nexus | – | |

## List and search

| Feature | Status | Files | Size | Needs |
| --- | --- | --- | --- | --- |
| List with date, length and state; show less / show all | done | | | |
| Search titles and tags | done (in the UI) | | | |
| Labels, types and people in the list: each row shows its labels and types; `#name` keeps a label (and what is under it) or a type, chips for both while searching; other words also find labels, types and who spoke | done | `ui/entries.ts`, `ui/MeetingList.tsx`. MT opens a label's own page from the search instead; Nexus filters the list | – | – |
| Full-text search over titles, summaries, decisions, actions, open questions, transcripts, labels and people (FTS5), with where it was found and the matched words highlighted; a hit opens the meeting with "Play from there" at the moment it was said | done | `find_meetings` (`core/search.rs`, `store/search.rs`, prefix match on every word), `ui/meetings/Found.tsx`, `ui/MeetingList.tsx` (past meetings from the search while words are typed), `MeetingDetail.tsx` (`atMs`). Snippets show the stored text, before corrections | – | – |

## People, labels, types (Settings)

| Feature | Status | Files | Size | Needs |
| --- | --- | --- | --- | --- |
| People: list, add, rename, merge, delete, "me" (your name) | done | Port `ports/meeting_directory.rs` (kept apart from `MeetingStore`), `store/people.rs`, `commands/meeting_directory.rs`, `ui/PeopleSettings.tsx`; names are unique (case ignored) because "Who is who" names voices by name; merge is Nexus only (MT has none). Me counts the meetings where the mic spoke unnamed, and a person called You/Tú/Yo is me when nobody is marked (R5-22) | – | – |
| Labels on people (`person_labels`) | done | Set by hand from Settings › People (the same picker as a meeting's); the ones learned from their meetings show apart, none for me | – | – |
| Projects tree (3 deep): add, rename, delete | done | `store/tree.rs`, `ui/LabelsSettings.tsx`; names told apart regardless of case; a meeting or person keeps only the deepest label of a path; the picker reads the whole tree with its counts | – | – |
| Projects: move and merge | done | Moving onto a label of the same name merges the two, sub-labels too (MT's rule); refused too deep or inside itself | – | – |
| Types: add, rename, delete, merge | done | `store/types.rs`, `ui/TypesSettings.tsx`; renamed to another type's name, the two merge (MT's rule); case ignored | – | – |

## Settings pages

| Page | Status | Files | Size | Needs |
| --- | --- | --- | --- | --- |
| Deepgram (key, language, model, cost) | done | Settings › Meetings › Deepgram: the key card as MT's (box, Save, "Saved · Remove" or "No key saved"; credential store only, RNF-05; R5-20 fixed its raw i18n keys), the language of detected meetings (`Meetings::language`), the model (Nova-3, shown) and an hour's estimated cost (`core/cost.rs`) | | |
| General (theme, language) | done | Nexus rule: language and theme are Nexus's own General; Settings › Meetings › General points there and shows the read-only MCP address and its key (RF-33). "You" (your name) is People's | | |
| Nodex (server, key, sync state, sync past meetings) | done | Nexus rule: one sign-in for every app (server and key are Nexus's). Settings › Meetings › Nodex lists each meeting's note (in Nodex / not written with Nodex's reason / waiting / not sent), "Send again" per meeting and "Send the past meetings not in Nodex"; a waiting note that reaches Nodex rereads the history, so the meeting's card stops saying it waits (R5-25) (`sync::resend` through the outbox, corrections applied; MT meetings without a folder get their app from `context`) | – | – |
| Summaries (model, effort, after a meeting, suggest labels, test) | done | `ui/meetings/settings/Summaries.tsx`: MT's four after-meeting choices (`after_meeting`: automatic, transcribe_only, ask with cost approval, nothing), models incl. Fable 5.2 (`claude::SUMMARY_MODELS`), effort, "Suggest labels" (`suggest_labels`), "Test" (`test_meeting_summaries`) (R5-21) | – | – |
| Storage (where, size, export, free space) | done | Nexus rule: the folder stays in app data (SPEC › Meetings data), so no move; shown with its size and "Open the folder". Export as MT's (`core/export.rs`: a folder per meeting with `meeting.json`, ticked `audio.wav` / `transcript.md` / `summary.md`, corrections at the root, `.partial` until whole). Free space: delete the recordings of transcribed meetings older than 30/90/180/365 days, with a preview (`core/storage.rs`, MT's one-half rule) | – | – |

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

