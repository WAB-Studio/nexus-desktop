# Night log: UI polish (branch `polish/ui-r1`)

One line per commit, so each change can be reviewed and reverted on its own.

| Commit | Area | Before | After | Why |
| --- | --- | --- | --- | --- |
| d165f20 | Window shell | `.view` had a 640 px max width and no auto margins: at 1920 px every view hugged the sidebar with ~1000 px empty on the right | Views are a centered column (`box-sizing: border-box`, `margin-inline: auto`); History, Sync and Inbox use `view-wide` (1120 px token), Settings keeps its 880 px column | The known "stuck to the left" issue; reading views stay readable, lists use the room |
| ccac9fa | Inbox | "Nothing waiting for review" showed while loading and under a read error | Empty text only once the list was read and without an error; muted like other views | A failed read isn't an empty inbox |
| ec0a349 | Inbox edit | The edit view had no title, only an input | "Edit before accepting" / "Editar antes de aceptar" heading | Same header as every view; tells where you are |
| 2badab4 | Settings | Gmail's and Deepgram's lone buttons stretched across the whole group; Gmail's paragraphs had browser margins | Lone buttons keep their width; paragraphs follow the group's gap | Looked broken next to the other groups |
| 23b3e78 | Settings › Connections | Deepgram key: Enter did nothing; "saved" and errors in plain text; Gmail errors not red | Key box + button in a form (Enter saves); saved is a hint, errors are `settings-error` | Keyboard (RNF-16) and errors that read as errors |
| 0f66f99 | Settings › Data | "Delete…" vanished under keyboard focus; the confirmation had no Esc | Cancel takes focus, Esc cancels, focus returns to "Delete…" | RNF-16; the safe answer takes the keyboard for an irreversible delete |
| 7477764 | Sign-in | Only an "Account" box, no app name | "Nexus" heading above, both centered as one block | First run says what you sign in to |
| 75d327f | Inbox | Hovering Accept turned it grey with white text (unreadable); disabled "Save number" looked enabled | Accept hover uses new token `--color-accent-hover`; disabled buttons muted | Contrast (RNF-16) |
| f47c7ef | Discard (window) | `.row-danger` was used but never defined | Danger color on the confirming button | The class's intent was lost |
| e1a1b10 | Copy | es keyboard list said "Ctrl+Space"; F6 said "sections" (Settings also has sections); bar sent signed-out users to Settings, which they can't reach | "Ctrl+Espacio"; F6 names the sidebar; "Open Nexus to sign in"; "between these dates" | Confusing copy (en and es) |
| dae63ca | Settings, Inbox | 32 px (Settings) and 28 px (Inbox) under the title vs 16 px in History/Sync | 16 px everywhere | Consistent headings |
| 159dfc2 | Embedded sites | Loading was centered in the site's area, its error was a top-left paragraph | Both use `.web-state`, centered | Same place for the same state |
| 53cc003 | History, Sync | A read failure was a muted paragraph, not announced; messages had extra paragraph margins | `role="alert"` on failure; messages at the view's spacing | Screen readers hear the failure (RNF-16) |
| 4636eb9 | Window shell | The spinner used a raw `50%` radius | `var(--radius-round)` | RNF-13: no hand-written radius |
| f409896 | History, Sync | `1fr` columns and no wrapping: a long word (a URL in a sync error) pushed the row past the view | `minmax(0, 1fr)` + `overflow-wrap: anywhere` | Overflowing text |
| e480f1f | Sync | Pending, error, last and next try lines alternated between the row's two columns | They run under the whole row (`row-full`) | Read top to bottom, not zigzag |
| 1009f67 | Sync | Every row's button read just "Retry now" | Accessible name "Retry now: <job>" (en, es) | Buttons with clear labels (RNF-16) |
| d2041d9 | Settings › Testing | Copying the test MCP key gave no feedback | Button reads "Copied" / "Copiada" after it worked | The key is shown only once; you need to know it got copied |
| 05324a2 | Inbox | Each delivery's Accept/Edit/Reject had no context for a screen reader | The buttons are a group labelled by the delivery's summary | Buttons with clear labels (RNF-16) |
