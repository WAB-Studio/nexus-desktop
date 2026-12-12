# Contract: meeting notes in Nodex's trash

What Nexus and Nodex (`WAB-Studio/shelf`, Nodex RC-08, RC-38, RC-97, RC-105) agree on for RF-65: a meeting's note can
be moved to Nodex's trash («Papelera») and back from Nexus, and a note trashed or deleted on Nodex's website is
never written again by itself.

## Why REST

No Nodex MCP tool deletes, trashes or restores (RC-38): every tool on `/mcp` is also offered to Claude. Trash and
restore are two REST doors open only to the person's Supabase session token, never to a Nodex key (`ndk_…`). Reading a
note's state stays on MCP.

## Nodex's REST doors

`POST <nodex>/api/notas/{id}/papelera` (trash) and `POST <nodex>/api/notas/{id}/restaurar` (restore). No body, no
CORS, `Cache-Control: no-store`. `Authorization: Bearer <Supabase access token>`; the owner is the token's `sub`.

| Case | Status | Body |
| --- | --- | --- |
| Trashed (`already: true` if it was in the trash) | 200 | `{ "status": "trashed", "id", "title", "already" }` |
| Restored (or already live) | 200 | `{ "status": "restored", "id", "title" }` |
| Restore: another live note has the title | 409 | `{ "error": "title_taken", "otherId" }` |
| `id` not a UUID | 400 | `{ "error": "id" }` |
| No such note for this person (purged, never existed, another person's) | 404 | `{ "error": "note_not_found" }` |
| No token, a bad one, or a Nodex key | 401 | `{ "error": "token" }` |
| Auth didn't answer | 503 | `{ "error": "unavailable" }` |
| Database error | 500 | `{ "error": "server" }` |

Trashing writes no new version and frees the title; restoring puts the note back as it was.

## Nodex's MCP refusals (RC-105)

A tool that names a note by id (`read_note`, `edit_note`, `rename_note`, `save_secret`, `list_backlinks`,
`write_note` with `baseVersion`) refuses a miss with an `isError` result whose first text block is:

```json
{ "error": "La nota está en la papelera.", "code": "trashed", "id": "<uuid>", "title": "…", "trashedAt": "<ISO>" }
{ "error": "No hay una nota así.", "code": "notFound" }
```

Only a UUID ref can answer `trashed`; it never carries the note's text.

## Nexus

- State: `nexus_note_states (meeting_id, state 'trashed'|'gone', at)` in the meetings store; no row means the note is
  in Nodex (`at` keeps when the current state began). The note's id stays in `nodex_notes.note_id`.
- Adapter `src-tauri/src/adapters/nodex_trash.rs`: the URL is `<connections.apps.nodex>/api/notas/{id}/…`, 30 s
  timeout. 200 → done, 404 → gone, 409 → title taken, 401 → refresh the session once, then `SignInRequired`, 400 →
  `Failed`, anything else or no network → `Unavailable`.
- Commands (`src-tauri/src/commands/meeting_note.rs`), in the meeting's ⋯ menu (`ui/meetings/DetailSide.tsx`); they
  work with "Sync to Nodex" off; during a test run only the run's own meetings are allowed (`meeting_detail::gate`):
  - `remove_meeting_note` ("Remove from Nodex", after a confirm): trashed, or gone on 404; the note stops waiting.
  - "Send to Nodex", one item for a note out of Nodex, picked by the meeting's `note_removed`:
    - trashed: `restore_meeting_note`, back in Nodex, then the note follows the summary shown now; 409 is the refusal
      `title_taken`; 404 marks it gone.
    - gone: `send_meeting_note` (`sync::send_again`), a new note with command id `v5(meeting, "again <ms>")`, so a
      retry writes it once; when Nodex has it, the state is cleared.
  - `check_meeting_note`: on opening a meeting with a sent note, at most every 5 min per meeting, `read_note` by id:
    success clears the state, `trashed`/`notFound` set it; Nodex not answering changes nothing.
- A note's id unknown (sent before Nexus kept ids) is found once by `read_note` with its title and kept only when the
  body holds `meeting_id: <meeting>`.
- One gate: `renote::replace`, `sync::resend` and `processing::process` write nothing for a meeting with a state.
  `sync::removed_by` reads the RC-105 codes from an edit by the note's id, so a note trashed or purged on the website
  is caught by the edit Nexus would have made.
- Meetings ⚙ › Summaries › Nodex lists "In Nodex's trash" / "Deleted in Nodex" without a Send button.
- Test mode: the fake Nodex (`src-tauri/src/testing/fakes/nodex.rs`) keeps the run's notes and a trash, answers the
  doors and refusals as above, and the test MCP's `nodex_note(note, state)` (`trashed`, `restored`, `deleted`) does
  what the person does on Nodex's website. The flow test is in `src-tauri/tests/meetings_processing.rs`.
