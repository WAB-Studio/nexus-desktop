# Night log

## Meetings: people and labels

| Commit | Feature | Before | After | Why |
| --- | --- | --- | --- | --- |
| f9798e0 | Settings › People | No way to see or fix the people named in "Who is who" | People listed (me first, meetings and labels counted); add, rename, merge, mark me, delete (never me) | MT's People page; merge added so duplicate names from free-text naming can be joined |
| c298588 | Settings › Labels (projects tree) and labels on people | Read-only tree built from the meetings' tags; labels with no meeting invisible; "TechSed" and "techsed" could both exist | Whole tree with counts; add (top or inside), rename, move, merge onto a same-name label, delete with what is inside; person labels set from People | MT's Labels page and its rules (case ignored, 3 deep, deepest label kept) |
| 0db2081 | "Who is who" dropdown and participants | Free text with suggestions; participants one row per voice | A dropdown of people (me marked, "New…" to type somebody new); the mic starts as me; participants join voices of the same person | MT's speaker names page and participants card |
| 26a32f1 | Meeting types (#Demo) | Types table unused | Types listed with counts in Settings (add, rename, merge by renaming onto another, delete); ticked or created from the labels picker; chips on the detail | MT's Types section and picker; not yet a tag on the Nodex note |
| 7a90caf | Labels, types and people in the meetings list | `#tag` matched labels only; nothing shown on the rows | Rows show `#label › sub #Type`; `#name` keeps a label (or under it) or a type; chips for both; words also find who spoke | The list is where the person looks for a meeting by project, kind or person |
