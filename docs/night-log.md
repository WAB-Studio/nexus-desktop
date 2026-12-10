# Night log

## Meetings: search and settings

| Commit | Feature | Before | After | Why |
| --- | --- | --- | --- | --- |
| Terminology corrections in Settings, applied when meetings are read (RF-30, RF-32) | Corrections | No way to fix a word Deepgram gets wrong | Settings › Meetings › Corrections: wrong → right, everywhere / under a label / one meeting, any case or exact; titles, summaries, items and transcripts show them corrected, the stored text stays | MT's terminology corrections, same table and rules |
| Full-text search across meetings with highlighted hits that open the meeting at that moment (RF-33) | Search | The list filtered titles and #tags in the UI; the FTS index served only the MCP's transcript search | Typed words search titles, summaries, decisions, actions, open questions, transcripts, labels and people; each hit says where it was found, highlights the words, and opens the meeting with "Play from there" | MT's search over its FTS5 index |
| Meetings settings pages General, Deepgram and Summaries (RF-30, RF-32, RF-33) | Settings pages | Settings › Meetings had only the Deepgram key and the label tree; summaries always used Opus at the default effort; detected meetings always mixed languages | Tabs as MT's: General (MCP address, where language and theme live), Deepgram (key kept or not and remove, language of detected meetings, model, cost per hour), Summaries (model and effort, applied to the next summary) | MT's settings pages |
| After a meeting: automatic or ask first with Deepgram's estimated cost (RF-30) | Cost approval | Every ended meeting was sent to Deepgram and Claude at once | Settings › Meetings › Summaries: "Transcribe and summarise it automatically" (default) or "Ask me first"; asked, the meeting waits as "Waiting for your approval" and its detail shows the estimated cost with "Transcribe and summarise" | RF-30 as amended by Wilson, after MT's post-recording setting and its approval press |
