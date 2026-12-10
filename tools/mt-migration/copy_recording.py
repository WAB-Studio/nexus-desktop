"""Puts one Meeting Transcriber recording into Nexus as if Nexus had recorded it, to be transcribed and summarised
by Nexus. Reads MT's corpus and audio.wav without changing them; writes a new folder under Nexus's meetings and the
SQL for its row, which nexus-sql then runs (see README.md).

python -I copy_recording.py <MT home> <MT meeting id> <Nexus app data> <out.sql>
"""
import json
import os
import sqlite3
import sys
import uuid
import wave
from datetime import datetime, timezone

RATE = 16000
CHUNK = 60 * RATE  # Nexus records 60 s chunks per channel (docs/decisions.md, "Meetings audio")


def iso(ms):
    """MT's UtcTimestamp text, as Nexus writes it: 2026-12-03T14:01:00.000Z."""
    return datetime.fromtimestamp(ms / 1000, timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.") + f"{ms % 1000:03}Z"


def main(mt_home, mt_id, nexus_data, out_sql):
    corpus = sqlite3.connect(f"file:{mt_home}/corpus.db?mode=ro", uri=True)
    row = corpus.execute(
        "SELECT title, started_at, duration_ms, language FROM meetings WHERE upper(id) = upper(?)", (mt_id,)
    ).fetchone()
    if row is None:
        sys.exit(f"no meeting {mt_id} in {mt_home}/corpus.db")
    title, started_at, duration_ms, language = row
    started_ms = int(datetime.fromisoformat(started_at.replace("Z", "+00:00")).timestamp() * 1000)

    new_id = str(uuid.uuid4())
    folder = os.path.join(nexus_data, "meetings", new_id)
    os.makedirs(folder)
    with wave.open(os.path.join(mt_home, "meetings", mt_id.lower(), "audio.wav"), "rb") as source:
        if (source.getnchannels(), source.getframerate(), source.getsampwidth()) != (2, RATE, 2):
            sys.exit("expected MT's audio.wav: 2 channels, 16 kHz, 16-bit")
        index = 0
        while frames := source.readframes(CHUNK):
            # MT's channel 0 is the others (Nexus's app), channel 1 is me (Nexus's mic); 2 bytes a sample.
            channels = {
                "app": b"".join(frames[i:i + 2] for i in range(0, len(frames), 4)),
                "mic": b"".join(frames[i + 2:i + 4] for i in range(0, len(frames), 4)),
            }
            for name, data in channels.items():
                with wave.open(os.path.join(folder, f"{name}-{index:04}.wav"), "wb") as chunk:
                    chunk.setnchannels(1)
                    chunk.setsampwidth(2)
                    chunk.setframerate(RATE)
                    chunk.writeframes(data)
            index += 1

    # As modules/meetings/manifest.rs writes it; ended, so Nexus processes it on its next start.
    manifest = {"id": new_id, "app": "other", "title": title, "process_id": 0,
                "started_at_ms": started_ms, "ended_at_ms": started_ms + duration_ms}
    if language in ("es", "en"):
        manifest["language"] = language
    with open(os.path.join(folder, "manifest.json"), "w", encoding="utf-8") as f:
        json.dump(manifest, f, ensure_ascii=False, indent=2)

    # The row Nexus writes when a recording starts and ends (adapters/meeting_store/write.rs `begin`, `end`).
    now = iso(int(datetime.now(timezone.utc).timestamp() * 1000))
    quote = lambda text: "'" + text.replace("'", "''") + "'"
    values = [quote(new_id.upper()), quote(f"other · {title}"), quote(now), quote(manifest.get("language", "multi")),
              "'active'", "'multichannel'", quote(iso(started_ms)), quote(now), str(duration_ms)]
    with open(out_sql, "w", encoding="utf-8") as f:
        f.write("INSERT OR IGNORE INTO meetings (id, context, created_at, language, lifecycle_state, source_profile, "
                f"started_at, updated_at, duration_ms)\nVALUES ({', '.join(values)});\n")
    print(f"{new_id}: {index} chunks per channel; row in {out_sql}")


if __name__ == "__main__":
    if len(sys.argv) != 5:
        sys.exit(__doc__)
    main(*sys.argv[1:])
