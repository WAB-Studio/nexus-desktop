# Meeting Transcriber → Nexus, by hand

Tools for moving meetings from Meeting Transcriber (MT) into Nexus. Not part of the app, and nothing here changes
MT's data; it only reads it. Nexus keeps its meetings in MT's own tables (`SPEC.md` RF-33), so rows copy as they are.

Close Nexus and MT first. The usual paths:

- MT home: `%USERPROFILE%\MeetingTranscriber` (`corpus.db`, `meetings\<id>\audio.wav`)
- Nexus app data: `%APPDATA%\com.wabstudio.nexus` (`nexus.db`, `meetings\<id>\`)

## nexus-sql

Runs a SQL file against Nexus's encrypted `nexus.db`, with the key Nexus keeps in Windows Credential Manager
(`store-key`, service `com.wabstudio.nexus`). Build it with src-tauri's target folder, so it reuses the SQLCipher and
OpenSSL already compiled there:

```powershell
$env:CARGO_TARGET_DIR = "src-tauri\target"
cargo build --manifest-path tools\mt-migration\nexus-sql\Cargo.toml
src-tauri\target\debug\nexus-sql.exe "$env:APPDATA\com.wabstudio.nexus\nexus.db" file.sql
```

## The Deepgram key

`copy-deepgram-key` (built with `nexus-sql`, same command) copies MT's key (`MeetingTranscriber:deepgram` in
Credential Manager) into Nexus's entry, without printing it. Nexus reads the key on every use: no restart needed.

## Meetings MT already processed

1. Copy each meeting's folder, `<MT home>\meetings\<id>\` (its `audio.wav` and `deepgram.json`), into
   `%APPDATA%\com.wabstudio.nexus\meetings\<id>\`.
2. Put this SQL in a file and run it with `nexus-sql`:

```sql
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
triggers. Only MT meetings with `lifecycle_state = 'active'` show. They arrive with MT's transcript and summary;
Nexus doesn't process them again. A person, label or type that already exists in Nexus under the same name is skipped
by `OR IGNORE`, and the copied rows that point to MT's id of it then point to nothing: move into an empty Nexus, or
rename the clash first.

## A recording for Nexus to process

`copy_recording.py` splits MT's stereo `audio.wav` (channel 0 the others, channel 1 me, 16 kHz 16-bit) into
Nexus's 60 s `app-NNNN.wav` / `mic-NNNN.wav` chunks with a `manifest.json`, in a new folder with a new id, and
writes the SQL for its `meetings` row. On its next start Nexus finds it ended and not processed, and transcribes
and summarises it like one of its own (it needs the Deepgram key).

```powershell
python -I tools\mt-migration\copy_recording.py "$env:USERPROFILE\MeetingTranscriber" <MT meeting id> `
  "$env:APPDATA\com.wabstudio.nexus" row.sql
src-tauri\target\debug\nexus-sql.exe "$env:APPDATA\com.wabstudio.nexus\nexus.db" row.sql
```

To pick a meeting, MT's corpus can be read with Python's `sqlite3` (open it read-only:
`file:corpus.db?mode=ro`): `SELECT id, title, started_at, duration_ms FROM meetings WHERE deleted_at IS NULL`.
To undo one, close Nexus and use Nexus's own Delete on the meeting.
