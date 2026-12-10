# Night log

One line per commit: what changed, how it was, how it is, and why.

## Meetings: detail

| Commit | Feature | Before | After | Why |
| --- | --- | --- | --- | --- |
| a7fe57a | Time chips, tick marks, mute | Items showed only who said them; the player had no marks and no mute | Each item has its time: it seeks the player and unfolds the cited turn ±2; ticks on the track; a transcript line's time seeks; mute gives back the volume | MT's detail (LeftItem.Open, PlayerViewModel.Marks/Mute); no speed control because MT has none |
