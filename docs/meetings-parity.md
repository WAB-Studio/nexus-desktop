# Meetings: parity with Meeting Transcriber

What Meeting Transcriber (MT, `meeting-transcriber-net`) does for the user, and where Nexus stands. Nexus takes MT's
behaviour and data model, not its code. Status: **done**, **partial** or **missing**. Where Nexus differs on purpose
(`SPEC.md` wins), the row says so under "Nexus rule".

## Recording

| Feature | Status | Notes |
| --- | --- | --- |
| Record two sources: the others (one program's audio) and the microphone | done | Per-process loopback + chosen mic; MT's channel order (0 others, 1 mic) |
| "All audio" (whole machine loopback) as the others' source | missing | Needs a loopback-of-the-default-render-device capture in the WASAPI adapter |
| Choose the program, the microphone and the spoken language before starting | done | Language remembered for next time |
| Live level meters with dBFS reading, "nothing" and the peak | done | Measures only; nothing is written |
| Pause / carry on, stop, elapsed time | done | |
| Change the others' program or the mic while recording | missing | MT keeps `capture_source_changes`; Nexus fixes both at start |
| A channel that stops on its own is reported and the other keeps recording | partial | The other channel keeps recording; nothing tells the user |
| Detection of a call and "Record this meeting?" | done | Nexus rule (RF-27): Nexus also detects calls, but never records without a click |
| Recovery after a crash: keep or discard what was recorded | done | Chunks + `manifest.json` (MT: spool blocks) |
| Live captions while recording | done | Nexus only (RF-30) |

## Transcription

| Feature | Status | Notes |
| --- | --- | --- |
| Deepgram nova-3, both channels, speakers per channel as `chN:speaker_M` | done | Nexus sends each channel on its own (the app channel diarized) |
| Spoken language passed to Deepgram | done | `multi` when none chosen |
| The paid response kept and never re-bought | done | `app.json` / `mic.json` beside the audio, as `deepgram_response` artifacts |
| Cost estimate and approval before paying | missing | MT asks before every paid run; Nexus transcribes automatically (RF-30) |
| Clear messages for no key, no credit, rate limit, refused key | partial | Missing key shown; the others show as "Processing failed" |
| Several meetings at once: mic lines placed in the right meeting | done | Nexus only (RF-29); a doubtful line keeps `confidence = 0` |

## Summary and extraction

| Feature | Status | Notes |
| --- | --- | --- |
| Abstract, title, summary prose | done | |
| Decisions, actions (due date), open questions, each citing its turn (ordinal, start/end ms, quote) | done | Items whose citation doesn't match a turn are dropped, as MT's check refuses them |
| Action item state (open/done/dropped) and owner | missing | Table mirrored (`action_item_progress`); no UI yet |
| Summarise again (a new extraction run; the latest is shown) | done | Replaces the Nodex note |
| Choosing among earlier summaries | missing | Every run is kept; the view shows the latest |
| Summary model and effort settings | partial | Nexus uses its own Claude model setting (Settings › Claude) |
| Label suggestions after a summary | partial | The summary proposes project labels, reusing existing ones |
| Refusal reasons shown when a summary is rejected | missing | |

## Meeting detail

| Feature | Status | Notes |
| --- | --- | --- |
| Rename | done | |
| Timestamp chips that seek the audio; tick marks on the player | done | |
| Player: play/pause, seek, volume | done | Mute is the volume at 0 |
| Transcript with speaker names and times | done | |
| Correct a word from the transcript | missing | Corrections are edited from the Corrections card instead |
| Participants and "Who is who" (voice → person, sample to listen to) | done | |
| Labels (projects tree) and types on the meeting | done | |
| Corrections (wrong → right, this meeting / a label / everywhere) | done | Applied when showing the transcript, summary and items |
| Archive / unarchive | done | |
| Delete audio / delete transcript / delete meeting, with MT's rules | done | Audio and transcript can't both go; transcript deletion takes the summary with it |

## List and search

| Feature | Status | Notes |
| --- | --- | --- |
| List with date, length and state | done | |
| Search over titles, summaries, transcripts, labels (FTS5) | done | |
| Show less / show all | done | Collapse button |
| Archived meetings hidden from the list | done | Shown with the search |

## People, labels, types

| Feature | Status | Notes |
| --- | --- | --- |
| People: list, rename, delete, "me" | done | Settings › Meetings |
| Labels on people | missing | Table mirrored (`person_labels`) |
| Projects tree (3 levels): add, rename, move, delete, merge | partial | Add, rename, delete; move and merge missing |
| Types: add, rename, delete | done | |

## Settings

| Page | Status | Notes |
| --- | --- | --- |
| General (theme, language, your name) | partial | Nexus's own General; "your name" is the `me` person in People |
| Deepgram key | done | Nexus rule: in the credential store (RNF-05) |
| Summaries (model, effort, after recording: transcribe / summarise / nothing) | missing | Nexus always transcribes and summarises |
| Nodex (server, key, sync state, sync past meetings) | partial | Nexus rule: one sign-in for every app; the note's state is shown on the meeting |
| Storage (move the meetings folder, export) | missing | Nexus keeps meetings in its app data; Settings › Data exports Nexus's database |
| People, Labels, Types | done | Settings › Meetings |

## Other

| Feature | Status | Notes |
| --- | --- | --- |
| Read-only MCP over the meetings | done | Nexus rule (RF-33): local HTTP MCP, not stdio |
| Command line | missing | Not in the SPEC |
| Same data model as MT (tables and columns) | done | Old MT meetings move over by copying rows: see `SPEC.md` › Meetings |
