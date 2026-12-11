//! Every live meeting's transcript so far (RF-44), and the changes the view gets, each one only for its meeting.

use serde::Serialize;
use uuid::Uuid;

use crate::modules::meetings::live::TURN_PAUSE_MS;

/// Chime pairs the view has: a meeting takes the first one free when it starts.
pub const SLOTS: u8 = 3;
/// About two hours of turns; older ones leave the live view (the final transcript keeps everything).
const MAX_LINES: usize = 2_000;
/// The latest answers stay under the panel.
const MAX_ANSWERS: usize = 3;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Speaker {
    /// The meeting app's channel.
    Others,
    /// The microphone.
    Me,
}

/// A turn: one voice's final results until another voice speaks or it pauses for `TURN_PAUSE_MS`; the last one may
/// still grow. `at_ms`: when it began, in recorded time (pauses left out), as the final transcript counts it.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Line {
    pub seq: u32,
    pub at_ms: u64,
    /// When its last word ended.
    #[serde(skip)]
    pub end_ms: u64,
    pub speaker: Speaker,
    /// Which of the others (Deepgram's diarization, from 0); `None` for me or when Deepgram didn't tell.
    pub voice: Option<u32>,
    pub text: String,
    /// Someone asked me something here.
    pub question: bool,
}

/// What a channel is saying now, still changing.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Partial {
    pub speaker: Speaker,
    pub voice: Option<u32>,
    pub at_ms: u64,
    /// Empty: nothing being said.
    pub text: String,
}

/// Claude's answer: suggested for a question someone asked me (`line`), or to my own question (`line` is `None`).
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Answer {
    pub id: u32,
    pub line: Option<u32>,
    pub question: String,
    /// So far, while `done` is false.
    pub text: String,
    pub done: bool,
    pub failed: bool,
}

/// One meeting's live view.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Live {
    pub meeting: Uuid,
    pub slot: u8,
    pub lines: Vec<Line>,
    pub partials: Vec<Partial>,
    pub answers: Vec<Answer>,
}

/// One change for one meeting's view.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct LiveEvent {
    pub meeting: Uuid,
    pub change: Change,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Change {
    /// A new turn, or the last one grown (same `seq`); its speaker's partial is over.
    Line {
        line: Line,
    },
    Partial {
        partial: Partial,
    },
    /// Someone asked me something in `seq`; `chime` in this meeting's `slot`, unless it chimed a moment ago.
    Question {
        seq: u32,
        slot: u8,
        chime: bool,
    },
    Answer {
        answer: Answer,
    },
}

#[derive(Default)]
pub struct Board {
    meetings: Vec<Live>,
    next_seq: u32,
}

impl Board {
    /// The meeting's chime slot: the first one no other live meeting has.
    pub fn open(&mut self, meeting: Uuid) -> u8 {
        if let Some(live) = self.get(meeting) {
            return live.slot;
        }
        let slot = (0..SLOTS)
            .find(|s| self.meetings.iter().all(|m| m.slot != *s))
            .unwrap_or(self.meetings.len() as u8 % SLOTS);
        self.meetings.push(Live {
            meeting,
            slot,
            lines: Vec::new(),
            partials: Vec::new(),
            answers: Vec::new(),
        });
        slot
    }

    pub fn close(&mut self, meeting: Uuid) {
        self.meetings.retain(|m| m.meeting != meeting);
    }

    /// The live meetings, in the order they began.
    pub fn meetings(&self) -> Vec<Uuid> {
        self.meetings.iter().map(|m| m.meeting).collect()
    }

    pub fn get(&self, meeting: Uuid) -> Option<&Live> {
        self.meetings.iter().find(|m| m.meeting == meeting)
    }

    fn get_mut(&mut self, meeting: Uuid) -> Option<&mut Live> {
        self.meetings.iter_mut().find(|m| m.meeting == meeting)
    }

    /// What Deepgram heard on one of the meeting's channels; `None` for a meeting no longer live.
    #[allow(clippy::too_many_arguments)]
    pub fn heard(
        &mut self,
        meeting: Uuid,
        speaker: Speaker,
        voice: Option<u32>,
        text: &str,
        is_final: bool,
        at_ms: u64,
        end_ms: u64,
    ) -> Option<LiveEvent> {
        let seq = self.next_seq;
        let live = self.get_mut(meeting)?;
        let text = text.trim().to_string();
        live.partials.retain(|p| p.speaker != speaker);
        let change = if is_final && !text.is_empty() {
            let line = match live.lines.last_mut() {
                Some(last)
                    if last.speaker == speaker
                        && last.voice == voice
                        && at_ms <= last.end_ms + TURN_PAUSE_MS =>
                {
                    last.text.push(' ');
                    last.text.push_str(&text);
                    last.end_ms = end_ms;
                    last.clone()
                }
                _ => {
                    let line = Line {
                        seq,
                        at_ms,
                        end_ms,
                        speaker,
                        voice,
                        text,
                        question: false,
                    };
                    live.lines.push(line.clone());
                    let extra = live.lines.len().saturating_sub(MAX_LINES);
                    live.lines.drain(..extra);
                    self.next_seq += 1;
                    line
                }
            };
            Change::Line { line }
        } else {
            let partial = Partial {
                speaker,
                voice,
                at_ms,
                text: if is_final { String::new() } else { text },
            };
            if !partial.text.is_empty() {
                live.partials.push(partial.clone());
            }
            Change::Partial { partial }
        };
        Some(LiveEvent { meeting, change })
    }

    /// Marks the line someone asked me something in.
    pub fn flag(&mut self, meeting: Uuid, seq: u32, chime: bool) -> Option<LiveEvent> {
        let live = self.get_mut(meeting)?;
        if let Some(line) = live.lines.iter_mut().find(|l| l.seq == seq) {
            line.question = true;
        }
        let slot = live.slot;
        Some(LiveEvent {
            meeting,
            change: Change::Question { seq, slot, chime },
        })
    }

    /// Adds or updates an answer.
    pub fn answer(&mut self, meeting: Uuid, answer: Answer) -> Option<LiveEvent> {
        let live = self.get_mut(meeting)?;
        match live.answers.iter_mut().find(|a| a.id == answer.id) {
            Some(shown) => *shown = answer.clone(),
            None => {
                live.answers.push(answer.clone());
                let extra = live.answers.len().saturating_sub(MAX_ANSWERS);
                live.answers.drain(..extra);
            }
        }
        Some(LiveEvent {
            meeting,
            change: Change::Answer { answer },
        })
    }

    /// The transcript for Claude, one turn per line, its last `max_chars` at most.
    pub fn transcript(&self, meeting: Uuid, max_chars: usize) -> String {
        let Some(live) = self.get(meeting) else {
            return String::new();
        };
        let mut lines: Vec<String> = Vec::new();
        let mut size = 0;
        for line in live.lines.iter().rev() {
            let who = match (line.speaker, line.voice) {
                (Speaker::Me, _) => "Me".to_string(),
                (Speaker::Others, Some(voice)) => format!("Speaker {}", voice + 1),
                (Speaker::Others, None) => "Others".to_string(),
            };
            let text = format!("[{}] {who}: {}", minutes(line.at_ms), line.text);
            size += text.len() + 1;
            if size > max_chars {
                break;
            }
            lines.push(text);
        }
        lines.reverse();
        lines.join("\n")
    }
}

/// `mm:ss`, as the view shows a line's time.
fn minutes(ms: u64) -> String {
    let s = ms / 1000;
    format!("{:02}:{:02}", s / 60, s % 60)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Two meetings at once: each one's lines, partials and alerts reach only its own view (RF-44).
    #[test]
    fn routes_each_line_to_its_own_meeting() {
        let (teams, zoom) = (Uuid::new_v4(), Uuid::new_v4());
        let mut board = Board::default();
        assert_eq!(board.open(teams), 0);
        assert_eq!(board.open(zoom), 1);

        let said = board.heard(
            teams,
            Speaker::Others,
            None,
            "Entonces el 18 queda",
            false,
            1_000,
            1_000,
        );
        assert_eq!(said.unwrap().meeting, teams);
        let line = board.heard(
            zoom,
            Speaker::Me,
            None,
            "Te envío la cotización",
            true,
            2_000,
            3_000,
        );
        assert_eq!(line.as_ref().unwrap().meeting, zoom);
        let line = board.heard(
            teams,
            Speaker::Others,
            None,
            "Entonces el 18 queda como fecha",
            true,
            1_000,
            2_500,
        );
        let Some(LiveEvent {
            meeting,
            change: Change::Line { line },
        }) = line
        else {
            panic!("a final line");
        };
        assert_eq!(meeting, teams);
        assert_eq!(
            board.flag(teams, line.seq, true).unwrap().change,
            Change::Question {
                seq: line.seq,
                slot: 0,
                chime: true
            }
        );

        let teams_view = board.get(teams).unwrap();
        assert_eq!(teams_view.lines.len(), 1);
        assert!(teams_view.lines[0].question);
        assert!(
            teams_view.partials.is_empty(),
            "the final line ends its partial"
        );
        let zoom_view = board.get(zoom).unwrap();
        assert_eq!(zoom_view.lines.len(), 1);
        assert_eq!(zoom_view.lines[0].speaker, Speaker::Me);
        assert!(!zoom_view.lines[0].question);
        assert_eq!(
            board.transcript(zoom, 1_000),
            "[00:02] Me: Te envío la cotización"
        );

        // A meeting that ended gets nothing more, and its slot goes to the next one.
        board.close(teams);
        assert!(
            board
                .heard(teams, Speaker::Others, None, "hola", true, 3_000, 3_500)
                .is_none()
        );
        assert_eq!(board.open(Uuid::new_v4()), 0);
    }

    /// Short finals of one voice a second apart are one turn; another voice or a long pause starts the next (RF-44).
    #[test]
    fn joins_a_voices_finals_into_one_turn() {
        let meeting = Uuid::new_v4();
        let mut board = Board::default();
        board.open(meeting);
        let mut say = |speaker, voice, text, at_ms: u64| {
            board.heard(meeting, speaker, voice, text, true, at_ms, at_ms + 800);
        };
        say(Speaker::Me, None, "Empezar grabación.", 0);
        say(Speaker::Me, None, "¿Sí lo está haciendo?", 1_800);
        say(Speaker::Others, Some(0), "Sí, ya graba.", 3_000);
        say(Speaker::Others, Some(1), "Perfecto.", 4_000);
        say(
            Speaker::Others,
            Some(1),
            "Sigamos.",
            4_800 + TURN_PAUSE_MS + 1,
        );

        let lines: Vec<_> = board
            .get(meeting)
            .unwrap()
            .lines
            .iter()
            .map(|l| (l.speaker, l.voice, l.text.as_str()))
            .collect();
        assert_eq!(
            lines,
            [
                (
                    Speaker::Me,
                    None,
                    "Empezar grabación. ¿Sí lo está haciendo?"
                ),
                (Speaker::Others, Some(0), "Sí, ya graba."),
                (Speaker::Others, Some(1), "Perfecto."),
                (Speaker::Others, Some(1), "Sigamos."),
            ]
        );
        assert!(
            board
                .transcript(meeting, 1_000)
                .contains("Speaker 2: Perfecto.")
        );
    }
}
