# Night log

## Tester round 1

Fixes for the findings in the tester's round 1 (found on v0.1.8). Each line is one commit; it is written by the commit
after it.

| Commit | Finding | Before | After | Why |
| --- | --- | --- | --- | --- |
| 98fbdf8 | F01 | HomeFund, Nodex, TimeLog, WordBook and studyAid views showed the owner's real data during a test run | Each view shows 'Hidden while the test MCP is on'; the core refuses to show a website in test mode | The websites are signed in to real accounts; the fakes only cover the MCPs |
| 271cf63 | F19 | Accepted delivery stayed listed; a second Accept after Edit sent a new command id | Decided items leave the list; Edit and Accept of one delivery share one id (sent once) | The outbox dedupes by id; Edit used a random id |
| 1d248aa | F37 | Splits summing 24,000 against a 20,000 total were saved silently | The card says what they add up to; the first Enter stops, a second confirms | HomeFund's rule is that splits add up exactly to the total |
| 1f8c3dd | F07, F08, F10, F38 | '0 pesos' and reminders with no amount became 0.01; 10^19 cents was sent; '-5' saved as 5 | Schema max 10^12 cents and card refuses <=0, over the cap or a minus; Claude answers asking for the amount | HomeFund's create_planned_payment requires amountCents, so the amount is asked for rather than left out |
| 8706ef9 | F11 | Date was free text; 2026-02-31 was sent to HomeFund | A date picker on the card (field error while incomplete); schema validation checks format date | The pattern alone let impossible days through |
| 0bde6db | F04, F12 | Expense card had no Date row; a dropped date was only mentioned inside the account option | occurredAt is required for expense and income, shown as a date picker like the transfer's | The person must see the day before it is saved |
| 88288b7 | F35 | Enter in a note's Text saved the note at once | Enter adds a line; Ctrl+Enter saves; a hint says so | A note's body needs line breaks |
| 8bade76 | F36 | Invalid Kind 'foo' showed 'HomeFund refused it' though nothing was sent | '"Kind" isn't valid, so nothing was sent to HomeFund' | The refusal was local schema validation |
| 1cc69aa | F20 | Accept stayed enabled under 'Thinking…' with no card shown | Accept disabled and Enter ignored until the corrected card is back | What would be accepted wasn't on screen |
| 2f11c2b | F29 | type timed out at 20 s but kept typing in the background, into later inputs or other windows | Each character checks the call is still waited on and a Nexus window is in front; else the rest is dropped | The blocking typing thread can't be killed, so it is told to stop |
| 7b229d6 | F02, F12 | Options and History read 'Test fund (no savings account found)' | Labels are only names/currencies; Claude's notes show as a hint under the field; old-style '(…)' is moved to the note | Labels are what lists and the History show |
| 2726a97 | F03 | History label '/amountCents' stayed '200000 COP' after the amount was edited to 1,000.50, dropping the currency | Money labels are reduced to the 3-letter code (or dropped); History formats the saved amount with it | A label is display only; the amount comes from the payload |
| 13bad83 | F09 | 'Other account unknown  true' as raw text, widening the label column | A checkbox that can be toggled with the keyboard; Enter saves | Booleans were shown with String(value) |
| 573620f | F31 | studyAid's entry showed a broken image in release builds | Vite emits every asset as a file (assetsInlineLimit 0) | studyaid.svg is under Vite's 4 KB inline limit, so it became a data: URL that default-src 'self' refuses |
| 06cfff2 | F25 | Settings › Updates could stay on 'Looking for updates…' with no way to retry | The check times out at 30 s (download untouched); a failed check shows the error and a Check again button | The updater's check had no time limit |
| f799290 | F22 | 'Next try' shown in the past while paused; error 'unavailable: no session yet' | Next try only when it is ahead and sync isn't paused; 'The app or the connection isn't available yet.' | Paused jobs have no next try; internal detail is for the log |
| fbff101 | F06 | Name stayed 'What do you want to do?' with a card open; Spanish words got red squiggles | Name and placeholder match; no spellcheck | Screen readers read the wrong prompt; phrases mix languages |
| 6a01ee1 | F14 | The input emptied when an answer or choices appeared | The phrase stays, selected: typing replaces it | The person couldn't see what was asked or fix a typo |
| d4a878c | F05 | The bar closed at once on Enter; a save looked like a dismissal | 'Saved to HomeFund.' for 0.7 s, then it closes (read_state reports 'saved') | The person couldn't tell saved from dismissed |
| e4e5612 | F13, F40 | Picking WordBook from the choices got 'not sure what you want'; with WordBook off, 'guarda la palabra' became a Nodex note | A pick adds 'the user picked <module>: reply with its command'; off modules are listed so Claude answers that one is off | Claude only saw the same phrase again, and never knew a module was off |
| a841041 | F30 | A 2,000-character note became a one-sentence body with no warning | The prompt says field text is never shortened silently: a cut is said in the field's note | The person's words are the note; the length cap and its notice are the hardening lane's |
| b4e53d0 | F33, F24 (amounts) | Spanish showed '3300 COP', '1000,50' next to '30.000 COP' | useGrouping 'always' in formatMoney; tsconfig gets the ES2023.Intl lib for its type | The es locale's minimum grouping digits skip 4-digit numbers |
| d89fb81 | F32, F24 (pill) | Icons-only showed an empty pink bar; hidden sidebar showed no indicator; Spanish orphaned the time | 'Test'/'Prueba' pill with the full text as tooltip in both modes; balanced wrapping | RNF-07 requires a visible indicator while it is on |
| fab9c52 | F21 | Rows showed delivery UUIDs, 'true', ISO days next to localized times, 'Inbox delivery' for accepts | Unnamed ids dropped, a true flag shows its field name, days localized, 'Accept Inbox delivery' | The History should read like the card did |
| 6e7c56c | F26, F39 | 70vh editor plus page scroll gave two scrollbars and hid Save below the fold; hard and soft wraps alternated long/short lines | 50vh (min 12 lines); white-space pre, scrolling sideways for a long line | The rules files are hard-wrapped at ~110 characters |
| aa9cd17 | F37 (layout) | 'Products' label vertically centered beside three product boxes | Fields align on the baseline | A centered label reads as belonging to the middle item |
| 82d8b27 | R2-10, R2-11 | After a correction the card showed the delivery UUID and Kind as editable boxes; 'invented-delivery-1' was sent and marked sent | Schema marks id/kind x-hidden; propose keeps the current id; the id is a list_inbox pick checked on confirm (wrapped MCP lists unwrapped) | The 0.1.9 fix only filtered the first card; nothing checked the delivery id |
| d798686 | R2-12 | History open during a save stayed empty; '5000' with no currency | Re-read every 5 s while visible; amounts fall back to /amountCents' currency (notes, 'true' and grouping were fixed in F02, F21, F33) | Saves send no event to the window |
| 175ffc9 | R2-13 | Picking WordBook from the choices brought the same question back (relied on a prompt hint) | propose passes picked; the interpreter offers only that module's MCP tools and the sidecar drops the answer variant | A pick must not depend on Claude following a prompt line |
