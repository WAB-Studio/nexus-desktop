# Meeting Transcriber â†’ Nexus, by hand

Tools for moving meetings from Meeting Transcriber (MT) into Nexus while the migration lasts. Not part of the app:
**delete this folder once the migration is done.** Nothing here changes MT's data; it only reads it.

Close Nexus first: it reads its meetings folder only when it starts. The usual paths:

- MT home: `%USERPROFILE%\MeetingTranscriber` (`corpus.db`, `meetings\<id>\audio.wav`)
- Nexus app data: `%APPDATA%\com.wabstudio.nexus` (`nexus.db`, `meetings\<id>\`)

## nexus-sql

Runs a SQL file against Nexus's encrypted `nexus.db`, with the key Nexus keeps in Windows Credential Manager. Build
it with src-tauri's target folder, so it reuses the SQLCipher and OpenSSL already compiled there:

```powershell
$env:CARGO_TARGET_DIR = "src-tauri\target"
cargo build --manifest-path tools\mt-migration\nexus-sql\Cargo.toml
src-tauri\target\debug\nexus-sql.exe "$env:APPDATA\com.wabstudio.nexus\nexus.db" file.sql
```

## The Deepgram key

`copy-deepgram-key` (built with `nexus-sql`, same command) copies MT's key (`MeetingTranscriber:deepgram` in
Credential Manager) into Nexus's entry, without printing it. Nexus reads the key on every use: no restart needed.

## Meetings MT already processed

Follow `SPEC.md` â€º "Moving meetings over from Meeting Transcriber, by hand": copy the folders, then put that SQL
(from `PRAGMA key` on, without the `PRAGMA key` line) in a file and run it with `nexus-sql`. They arrive with
MT's transcript and summary; Nexus doesn't process them again.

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
