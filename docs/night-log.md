# Night log

One line per commit: what changed, how it was, how it is, and why.

## Meetings: detail

| Commit | Feature | Before | After | Why |
| --- | --- | --- | --- | --- |
| a7fe57a | Time chips, tick marks, mute | Items showed only who said them; the player had no marks and no mute | Each item has its time: it seeks the player and unfolds the cited turn ±2; ticks on the track; a transcript line's time seeks; mute gives back the volume | MT's detail (LeftItem.Open, PlayerViewModel.Marks/Mute); no speed control because MT has none |
| 6fbe950 | Archive | No archive; the button was a TODO | Archive / Unarchive in the detail (archiving goes back to the list); the list hides archived meetings, with a toggle to show them | MT's MeetingRemoval.Archive/PutBack and its list filter; the toggle is the only way back in Nexus, which has no full-text list search yet |
| 6819252 | Delete rules | Delete audio/transcript always offered; a refusal showed as the generic error; the transcript question said the summary stays | Each half's button shows only while the other half stays; a refusal says why (`not_removable`); deleting the audio stops the player; the question says the summary goes too | MT's MeetingRemoval.WhyNot and its Removable set; the store already deleted the summary with the transcript |
| 3d177d3 | Choose a summary | Only the newest summary was shown; the facts card said "Deepgram nova-3" / "Claude" as fixed text | A "Summaries" select (newest marked latest) shows an earlier one with MT's run-that-counts rule; the Nodex note is edited to match (or written if it never was); the card shows each run's model and time | MT's ShowSummary + NodexOutbox.Requeue; Nexus has no note versions, so it edits the last body it sent |
| 35ffe23 | Summarise again | A TODO in the detail; a processed meeting could not be summarised again | "Summarise again" makes a new extraction run from the turns while the person waits, shown over the earlier ones, and edits the Nodex note; refused while it records or processes, or in a test run | MT's SummariseAgain; Nexus has no job queue for a processed meeting, so it runs in the command |
| f5109b7 | Action items | Action items showed statement, voice and due date only | Each pending item has its state (open/done/dropped; done and dropped are struck through), an owner among the meeting's named voices, and an editable due date | MT's action_item_progress table (MT has no screen for it); the due date is corrected on the item row |
| 7fb03af | Refusal reasons | An answer Claude gave out of shape failed the action with the generic error and left no trace | The run is kept unaccepted with MT's condition (`last_error`); the detail says "Summary refused" / "The last one was refused" with MT's nine reasons in en+es | MT's ExtractionCondition texts; SPEC leaves extraction_refusals out, so the condition goes in an existing column; D5's lenient citation checks stay |
| f7d3cd9 | Sync gate | Summarise again checked the test-run pause, then let it go while Claude worked | Both commands hold the background gate for their whole run, as processing does | A test run must not start while a real meeting's note goes to Nodex |
