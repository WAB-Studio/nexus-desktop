# Contract: meeting notes in Nodex's trash

Status: implemented. Nodex side (`WAB-Studio/shelf` main, PRs #1123 and #1126): RC-08, RC-97, RC-105. Nexus side:
RF-65 (`SPEC.md`). Where the built code differs from the proposal below, "As built" says so; the code wins.

## As built

Nodex (read from `apps/nodex/app/api/notas/[id]/{papelera,restaurar}/route.ts`, `lib/notes/trash-reply.ts`,
`lib/mcp/server.ts`, `lib/mcp/shape.ts`):

- Restore answers 200 `{ "status": "restored", "id", "title" }`, with no `version` (§4.3 said `version`).
- Auth is `doorCaller` in `trash-reply.ts` (401 `{ error: "token" }` for no token, a bad one or an `ndk_` key; 503
  `{ error: "unavailable" }`), then `badId` (400 `{ error: "id" }`), both before any database call. A trash failure
  other than `note_not_found` is 500 `{ error: "server" }`.
- The MCP refusal is built by `missingNote` in `shape.ts` (called through `missing(ref)` in `server.ts`), as §3.1.
  `write_note` with `baseVersion` refuses a missing title with it too, so that path only ever answers `notFound`.

Nexus:

- State: `nexus_note_states (meeting_id, state 'trashed'|'gone', at)`; no row means the note is in Nodex. The note id
  stays in MT's `nodex_notes.note_id`. No `owner_user_id` and no `removed_by`: the account guard of §5.1 is not built.
- Id backfill (§5.1) runs when a meeting is opened, or on Remove / Restore, not as a background job: `read_note` by
  title, kept only when the body holds `meeting_id: <meeting>`.
- Commands: `remove_meeting_note`, `restore_meeting_note`, `check_meeting_note` (on opening, at most every 5 min per
  meeting), and "Send again" is `send_meeting_note` for a gone note (`sync::send_again`, command id
  `v5(meeting, "again <ms>")`). A Nodex that doesn't answer shows the meeting's usual "unavailable" error; there is
  no separate Retry.
- Settings › Meetings › Nodex shows "In Nodex's trash" / "Deleted in Nodex" with no Send button for those rows.
- The confirm says only "Move this meeting's note to Nodex's trash?" (no title, no "you can restore it").
- Tests: one flow in `src-tauri/tests/meetings_processing.rs` (a `trashed` refusal marks the note and nothing writes it
  again), not the three of §5.6.

## 1. Context

A processed meeting writes one note to Nodex and then keeps it in step with its summary (RF-32): `processing::send`
creates it with `write_note`, and `renote::replace` edits it with `edit_note` (from `note_wait`, a summary change and
Settings › Meetings › Nodex "Send again", `sync::resend`). Nexus keeps the link in the meetings store:
`nodex_notes.note_id` (the id `write_note` answered; empty for notes edited before Nexus kept it),
`nodex_notes.title`/`synced_at`, and `nexus_note_bodies` (title and body Nodex has, the `passage` of the next edit).
Every note body also carries `- meeting_id: <uuid>` (`modules/meetings/note.rs:62`).

The person wants:

1. "Remove from Nodex" on a meeting moves its note to Nodex's trash («Papelera»), recoverable; never a purge.
2. Nexus knows which meeting notes are trashed, never writes them again by itself, and offers "Restore".
3. A meeting note trashed in Nodex's web UI (not from Nexus) gets the same state, with Restore. A note purged from
   the trash is never recreated automatically either; only a manual "Send again" makes a new one.
4. What Nodex's MCP may do stays MCP; only what RC-38 forbids goes through a new REST door.

### The RC-38 constraint

`apps/nodex/lib/mcp/tools.ts:6-7`:

> None deletes, empties the trash, restores a version, exports or touches a key (RC-38): a tool that does is not here.

`docs/nodex/SPEC.md` RC-38: "No tool deletes, empties the trash, restores a version, exports, mints or revokes a
key." RC-08 defines deleting a note as moving it to «Papelera» and ends "Claude cannot delete (RC-38)". The test
`apps/nodex/lib/mcp/tools.test.ts` ("the table holds the ten tools and none that deletes…") asserts no tool name
matches `/delete|trash|purge|restore|export|key/`. Any tool on `/mcp` is also offered to Claude on claude.ai, so a
trash or restore tool would hand those powers to Claude. Both therefore go through REST, open only to the person's
Supabase session token, never to a Nodex key (`ndk_`), which is what Claude holds.

## 2. Operations

| Operation | Channel | Why |
|---|---|---|
| Trash a note | REST `POST /api/notas/{id}/papelera` | Trashing is "deleting" in RC-08; RC-38 forbids it on MCP. |
| Restore a note from the trash | REST `POST /api/notas/{id}/restaurar` | RC-38 names "restores a version", not this, but the tools test forbids `restore` in a tool name and a restore tool would let Claude undo the person's delete. Kept beside trash. |
| Read a note's state (live / trashed / gone) | MCP `read_note` by id (changed, §3) | A read; nothing in RC-38 forbids it. No body of a trashed note is served. |
| Learn that an automatic edit hit a trashed or gone note | MCP `edit_note` refusal code (changed, §3) | Same call Nexus already makes; the check and the write share Nodex's transaction, so there is no race. |
| List trashed notes Nexus created | Not needed | Nexus addresses its notes by the ids it stores (§6.1). See open question 4. |
| Purge | Never from Nexus | The person's own «Eliminar para siempre» in Nodex only. |

## 3. MCP changes (Nodex)

These are the only MCP changes: no tool is added, so the tools test stays as it is.

### 3.1 A refusal for a missing note says why

Today every `openNote` miss answers `refuse(say("mcp.errors.notFound"))` (`lib/mcp/server.ts:110, 153, 183, 194, 210,
235`). `openNote` (`server.ts:52`) reads through `readNote` (`lib/notes/note-queries.ts:43`) and `noteByTitle`
(`lib/notes/queries.ts:61`), both `deleted_at is null`, so a trashed note, a purged one and a typo look the same.

New helper in `server.ts`, used by every `openNote` miss:

```ts
// The ref is an id of the person's note in Papelera: say so, with no body (RC-08 keeps it out of everything else).
async function missing(ref: string): Promise<Answer> {
  const trashed = await readTrashedNote(ref); // note-queries.ts:120; null for a non-UUID ref, another owner's note or no note
  return trashed
    ? refuse(say("mcp.errors.trashed"), { code: "trashed", id: trashed.id, title: trashed.title, trashedAt: trashed.deletedAt.toISOString() })
    : refuse(say("mcp.errors.notFound"), { code: "notFound" });
}
```

Answer shapes (first text block, `isError: true`, as RC-97's refusals):

```json
{ "error": "La nota está en la papelera.", "code": "trashed", "id": "<uuid>", "title": "2026-12-10 Weekly", "trashedAt": "2026-12-11T14:02:00.000Z" }
{ "error": "No hay una nota así.", "code": "notFound" }
```

- Only a ref that is a UUID can answer `trashed`. A title never does: a trashed note's title is free (RC-08), so a
  title may name another, live note.
- `trashed` carries no body, tags, links or secrets.
- RLS scopes `readTrashedNote` to the key's or token's owner (`actAsKeyOwner`, `lib/session.ts:32`), so another
  person's trashed id answers `notFound`.
- `read_note`'s input and success answer are unchanged.
- New message `mcp.errors.trashed` in `messages/es.json`. `"La nota está en la papelera."` already exists as
  `note_trashed` and can be reused.
- Claude on claude.ai sees the same refusal. It can't act on it: no tool restores.

`edit_note`, `rename_note`, `save_secret` and `list_backlinks` (and `write_note` with `baseVersion`) get the same
refusal through the same helper.

New Nodex requirement: **RC-105** (next free code). "A tool that names a note by an id of the person's note in
Papelera refuses with `code: "trashed"`, its id, title and `trashedAt`, never its text; any other miss refuses with
`code: "notFound"`." RC-97's list of refusal codes adds `notFound` and `trashed`.

Nexus compatibility: `adapters/mcp/client.rs` maps an `isError` result whose `code` isn't `failed` to
`PortError::Failed(text)`, where `text` is the JSON above. Old Nexus builds keep working.

## 4. REST endpoints (Nodex)

Paths follow Nodex's existing routes (`app/api/alertas`, `app/api/revision`: Spanish nouns, one `route.ts` each):

- `apps/nodex/app/api/notas/[id]/papelera/route.ts`: `POST` (trash)
- `apps/nodex/app/api/notas/[id]/restaurar/route.ts`: `POST` (restore)

`export const runtime = "nodejs"`. Every response sets `Cache-Control: no-store`. No request body.

### 4.1 Auth and owner scoping

This is the same check as TimeLog's `/api/ingest` (`apps/timelog/app/api/ingest/route.ts:22-26`) and Nodex's own
`/mcp` (`apps/nodex/app/mcp/route.ts`):

```ts
const signedInUser = accessTokenVerifier(supabaseConfig, isEmailAllowed); // packages/supabase-auth/src/bearer.ts:25, lib/auth.ts
const caller = await signedInUser(request.headers.get("authorization"));
if (caller === "unavailable") return unavailable();                    // bearer.ts:63, 503
if (!caller) return json(401, { error: "token" });
return actAsKeyOwner(caller.id, () => trashNote(id));                  // lib/session.ts:32 → withNodexDb settles on the person
```

- Only `Authorization: Bearer <Supabase access token>` of the shared project, for an address on
  `nodex.allowed_emails` (RC-27). A Nodex key (`ndk_…`) is **refused** (`accessTokenVerifier` answers `undefined`
  for anything that isn't a JWT, and unlike `/mcp` there is no key path). Claude's keys can't trash or restore
  (RC-38).
- The owner is the token's `sub`, never anything in the request. `trash_note` and `restore_note` also check
  `owner_user_id = nodex.person()`. Another person's id is `404`.
- **CORS: none, confirmed.** Nexus calls from Rust (`reqwest`), which sends no `Origin` and needs no preflight.
  The routes export no `OPTIONS` and set no `Access-Control-*` headers, so a browser page on another origin can't
  send `Authorization` to them (the preflight fails). Same as `/api/ingest`.
- **Rate limits: none exist** on Nodex's REST or MCP for a signed-in person. The only throttle is OAuth client
  registration (`oauth_calls`, RC-16) and `read_secret`'s gate (RC-48). None is added: each call is one row,
  scoped to the owner, made by the person's click.

### 4.2 `POST /api/notas/{id}/papelera`: trash

Calls `trashNote(id)` (`lib/notes/write.ts:44` → `nodex.trash_note`, migration `0000_first_notes.sql:595`).

| Case | Status | Body |
|---|---|---|
| Live note moved to the trash | 200 | `{ "status": "trashed", "id", "title", "already": false }` |
| Already in the trash (idempotent) | 200 | `{ "status": "trashed", "id", "title", "already": true }` |
| `id` not a UUID | 400 | `{ "error": "id" }` |
| No such note for this person (purged, never existed, another person's) | 404 | `{ "error": "note_not_found" }` |
| Token missing, bad or not allowed; a Nodex key | 401 | `{ "error": "token" }` |
| Auth or the allow-list didn't answer | 503 | `{ "error": "unavailable" }` |
| Database error | 500 | `{ "error": "server" }` (name only in the log, as ingest) |

Idempotency (new): `trash_note` raises `note_not_found` for a note already in the trash. On that refusal the
route asks `readTrashedTitle(id)` (`note-queries.ts:129`). A title means it is already trashed (`200`,
`already: true`); `null` means `404`. No SQL change.

What trashing does (unchanged RC-08 behaviour): sets `deleted_at` and writes **no new version**. The history
stays with the note. The note leaves the index, search and backlinks, and its title is free at once. Other notes'
`[[title]]` links become pending links. `notes_vigencia` runs on `deleted_at`, so the note replaces nothing and its
open `topic_hints` go. Its secrets stay but can't be reached. After the write the route calls
`revalidatePath("/", "layout")` as `app/actions/notes.ts` does, so open web screens drop the note.

### 4.3 `POST /api/notas/{id}/restaurar`: restore

Calls `restoreNote(id)` (`lib/notes/write.ts:45` → `nodex.restore_note`, `0000_first_notes.sql:615`).

| Case | Status | Body |
|---|---|---|
| Restored from the trash | 200 | `{ "status": "restored", "id", "title", "version" }` |
| Already live (idempotent; `restore_note` answers `restored` without a change) | 200 | same |
| Title taken meanwhile by another live note (RC-08) | 409 | `{ "error": "title_taken", "otherId": "<uuid>" }` |
| `id` not a UUID | 400 | `{ "error": "id" }` |
| No such note for this person (purged, never existed) | 404 | `{ "error": "note_not_found" }` |
| 401 / 503 / 500 | as §4.2 | as §4.2 |

A restore puts the note back under its title with its body, version and history as they were, and writes no new
version. Backlinks resolve again because they are computed from bodies. Its secrets come back.

### 4.4 What's new and what's reused (Nodex)

| Piece | Reused | New |
|---|---|---|
| Trash, restore | `trashNote`/`restoreNote` (`lib/notes/write.ts:44-45`), the SQL functions, `answer`/`refusalOf` (`lib/notes/results.ts`) | Two route files (≈ 40 lines each). A pure `trashReply(result, alreadyTitle)` / `restoreReply(result)` in `lib/notes/trash-reply.ts` mapping a `WriteResult` to status and body. |
| Auth | `accessTokenVerifier`, `unavailable` (`packages/supabase-auth/src/bearer.ts`), `isEmailAllowed` (`lib/auth.ts`), `actAsKeyOwner` (`lib/session.ts:32`), `idSchema` (`lib/notes/schema.ts`) | Nothing. |
| Already-trashed check | `readTrashedTitle` (`note-queries.ts:129`) | Nothing. |
| MCP refusal | `readTrashedNote` (`note-queries.ts:120`), `refuse`, `say` | The `missing(ref)` helper in `lib/mcp/server.ts`, the message, RC-105, RC-97's code list. |
| Docs | | RC-105 and a line in RC-08 naming the two REST doors as the person's own, token-only, never a key. |

### 4.5 Tests Nodex should add (its convention: `node:test` units next to the code)

1. The existing `tools.test.ts` "ten tools and none that deletes…" stays unchanged and green. It is the RC-38 proof.
2. `lib/notes/trash-reply.test.ts`: trashed → 200 `already:false`; `note_not_found` with a trashed title → 200
   `already:true`; `note_not_found` without one → 404; restore `title_taken` → 409 with `otherId`; `failed` → 500.
3. One test that the doors refuse a Nodex key: `ndk_…` in `Authorization` gives 401 `{ error: "token" }` before
   any database call (the auth step extracted as a pure function taking the verifier).
4. In `tools.test.ts` (or `shape.test.ts`): the `trashed` refusal carries `code`, `id`, `title` and `trashedAt`, and
   no `body`. `notFound` carries `code: "notFound"`.

## 5. Nexus-side plan (brief)

### 5.1 Local state of a meeting's note

New Nexus table beside `nexus_note_bodies` (`adapters/meeting_store/notes.rs`), one migration:

```sql
CREATE TABLE nexus_note_links (
    meeting_id TEXT NOT NULL PRIMARY KEY,
    note_id TEXT NOT NULL,          -- Nodex's id; every trash/restore/read goes by it
    owner_user_id TEXT NOT NULL,    -- the session's `sub` when the note was written
    removed TEXT NULL CHECK (removed IN ('trashed', 'gone')),
    removed_by TEXT NULL CHECK (removed_by IN ('nexus', 'nodex')),
    removed_at TEXT NULL
);
```

States: **linked** (`removed` null), **trashed**, **gone** (purged, or an id Nodex no longer knows). "Restored"
means back to linked.

- The row is written when `write_note` answers an id (`renote::replace` / `processing::send`, through `note_sent`).
- **Id backfill, once:** notes with a link but no `note_id` (edited before Nexus kept ids) get one `read_note` by
  title. The id is kept only if the body holds `meeting_id: <this meeting>`. This runs in the background while
  they are still live. Without an id a note can't be trashed or restored from Nexus. Its menu says why.
- **Account guard:** `owner_user_id` is compared with the current session's `sub` (keep `user.id` from GoTrue's
  session answer). Under another account nothing is interpreted: no `gone` is inferred from a `notFound`, and
  Remove/Restore are disabled.

### 5.2 One gate before every automatic write or edit

`renote::replace` (called by `note_wait::run`, `note_wait::follow`, a summary change and `sync::resend`) and
`processing::send` first read the local state:

- `trashed` or `gone` → no MCP call. Return a new `Renoted::Removed`, and clear the wait (`note_waits(id, false)`)
  so `note_wait` drops it and the Sync view doesn't count it.
- linked → edit by `note_id` (never by title once an id is known). If `edit_note` refuses with `code: "trashed"`,
  record `trashed` (`removed_by: nodex`). If it refuses with `notFound` (same owner, ref is the stored id), record
  `gone`. Either way return `Renoted::Removed`, write nothing and don't wait. This is how a note trashed or purged
  in Nodex's web UI is caught at the exact moment Nexus would have written it.
- A meeting with a link (or a `nodex_notes.synced_at`) **never** gets a new `write_note` automatically, whatever
  the state. Only the manual "Send again" on a `gone` meeting creates one (§5.4).

### 5.3 When Nexus checks a note's state

| When | How | Cost |
|---|---|---|
| Before any automatic edit (note_wait round, summary change, Send again) | The `edit_note` refusal code (§5.2) | No extra call |
| Meeting detail opened | One `read_note { note: note_id }`; `trashed` → trashed, `notFound` → gone, success → linked (clears a stale `trashed` if the person restored it in Nodex) | One call, at most once per meeting per 5 min |
| Settings › Meetings › Nodex list | Shows the last known state; its rows are refreshed only as the person opens a meeting | None |
| After Remove / Restore | The REST answer sets the state | None |

`read_note` runs with the session token, like every Nexus MCP call (`adapters/mcp/mod.rs`). `Unavailable` and
`SignInRequired` change nothing.

### 5.4 Menu items (meeting detail's Nodex card and the meeting's menu)

- **Remove from Nodex** (state linked, id known): a confirm that names the note ("moves «title» to Nodex's trash;
  you can restore it"). Then `POST /api/notas/{note_id}/papelera`. On 200 the state is `trashed` (`removed_by: nexus`).
  On 404 the state is `gone`. On 401 the session refreshes once and then asks to sign in. On 503 or no network the
  card shows "Nodex isn't answering" with Retry (RF-39: sent while the person waits, no background retry).
- **Restore** (state trashed): `POST /api/notas/{note_id}/restaurar`. On 200 the state is linked, then `follow`
  brings the note up to the summary shown now. Its stored body is still what Nodex has, so the edit's passage
  matches. On 409 it shows "Another note in Nodex already has this title". On 404 the state is `gone`.
- **Send again** (state gone, manual only): writes a new note with `write_note` (new command id) and replaces the
  link.
- The card shows the state: "In Nodex", "In Nodex's trash" (since `removed_at`, by Nexus or in Nodex), "Deleted in
  Nodex".
- Adapter: `adapters/nodex_trash.rs`, shaped like `adapters/timelog_ingest.rs` (bearer, 401 → refresh once → `SignInRequired`,
  400/404/409 → `Failed` with the code, other → `Unavailable`). URL `<connections.apps.nodex>/api/notas/{id}/…`.
  Tauri commands `meeting_note_remove`, `meeting_note_restore`. i18n strings in `ui/i18n/{es,en}`.

### 5.5 The "Sync to Nodex" switch

- Off (RF-32): no note is written, updated or queued; the gate in §5.2 runs after the switch check, as today.
- Remove and Restore are explicit clicks, not sync, so they work with the switch off. With it off a restore makes
  no follow-up edit, and the note keeps the body it had when trashed.
- Turning the switch on never resends a `trashed` or `gone` meeting.
- Deleting a meeting in Nexus (RF-42) keeps "its Nodex note stays"; the link row goes with the meeting
  (`ON DELETE CASCADE` semantics, deleted with the meeting's rows).

### 5.6 Nexus tests (few, one flow file, fake Nodex)

`src-tauri/tests/meetings_nodex_trash.rs`, with the fake Nodex MCP and fake REST doors:

1. Remove → `trashed`. A summary change makes no MCP call. Restore → linked and the note follows the summary.
2. A note trashed in the fake (as from the web) → the next `note_wait` edit gets `code: "trashed"` → `trashed`,
   nothing written, nothing waiting.
3. A purged note → `notFound` → `gone`. No automatic write. A manual Send again writes a new note.

## 6. Open questions for the user

1. **Requirement code in Nexus:** extend RF-32, or a new RF-65 "Remove a meeting's note to Nodex's trash and
   restore it; a note trashed or deleted in Nodex is never written again by itself"? `SPEC.md` must say it either
   way (CLAUDE.md: SPEC is the source of truth).
2. **Restore through REST:** RC-38 forbids "restores a version", not literally restoring from the trash. This
   contract puts restore on REST too (the tools test forbids `restore` in a tool name, and Claude shouldn't undo
   the person's delete). Agreed?
3. **Route names:** Spanish nouns like `alertas`/`revision` (`/api/notas/{id}/papelera`, `/api/notas/{id}/restaurar`), or
   English (`/api/notes/{id}/trash`, `/restore`)?
4. **Bulk check:** Settings › Meetings › Nodex shows last known states and refreshes a note only when its meeting
   opens or an edit runs. If the list must be current on open, a bulk read is needed. It could be REST `GET
   /api/papelera?ids=…` (keeps the trash off Claude) or a new MCP read tool (an 11th tool, visible to Claude). Is
   either wanted?
5. **Remove with Sync off:** allowed, as proposed?
6. **Deleting a meeting in Nexus:** should it offer to also move its note to the trash (today the note stays)?
