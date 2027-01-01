//! RF-34: a break taken in studyAid that ends while the person looks at something else: a small capybara comes up from a
//! corner of their screen, says it and goes. The page tells the break and the core waits for its end, also with the window
//! closed. It comes only when nothing says not to, and one that could not come is lost.

use std::sync::{Mutex, MutexGuard, PoisonError};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use chrono::{Local, Timelike};
use serde::Deserialize;
use tauri::{App, AppHandle, Emitter, Listener, Manager};

use super::ID;
use crate::adapters::windows::toast::NOTIFICATION_ACTION;
use crate::adapters::windows::{desktop, focus::WindowsProcesses, fullscreen};
use crate::core::reminders::LONGEST_WAIT;
use crate::core::settings::BreakNotice;
use crate::main_window::{self, LABEL};
use crate::modules::focus::game_of;
use crate::modules::meetings;
use crate::notifications;
use crate::other_screen::{self, Off};
use crate::ports::focus::Processes;
use crate::settings::{SettingsError, SettingsState};

/// What a click on it sends: this and the exercise that waits.
const OPEN: &str = "studyaid.rest.open:";
/// What its "Don't show again" sends.
const OFF: &str = "studyaid.rest.off";
/// To the window, a `BreakNotice`, when it changes.
const CHANGED: &str = "studyaid-break-notice";
/// A break that ended longer ago, with the PC asleep, is no news. Two ends closer than this are one break's, as the page's
/// clock and the server's tell it.
const MINUTE: u64 = 60_000;

/// A break being taken, as the page tells it, with what the notice says in the student's language.
#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Break {
    /// The exercise that waits.
    pub exercise_id: String,
    /// Unix ms.
    pub ends: u64,
    pub line: String,
    pub off: String,
}

#[derive(Default)]
pub struct Breaks {
    now: Option<Break>,
    /// When the last one that was waited for ended.
    last: u64,
}

impl Breaks {
    /// In place of the one before; `None`: the student went on. Answers the end to wait for, none for a break that already
    /// ended here.
    pub fn take(&mut self, next: Option<Break>) -> Option<u64> {
        self.now = next.filter(|rest| rest.ends > self.last + MINUTE);
        self.now.as_ref().map(|rest| rest.ends)
    }

    /// The break that ends at `ends`, once, unless it is no longer the one being taken.
    pub fn end(&mut self, ends: u64) -> Option<Break> {
        let ended = self.now.take_if(|rest| rest.ends == ends)?;
        self.last = ended.ends;
        Some(ended)
    }
}

/// What is going on as a break ends. What could not be told counts against the notice.
#[derive(Debug, Clone, Default)]
pub struct Moment {
    /// Unix ms.
    pub now: u64,
    /// This PC's, 0 to 23.
    pub hour: u32,
    pub looking: bool,
    pub muted: bool,
    pub meeting: bool,
    pub full_screen: bool,
    pub game: bool,
}

/// Why the notice of a break that ended at `ends` doesn't show; `None`: it does.
pub fn refused(notice: &BreakNotice, ends: u64, at: &Moment) -> Option<&'static str> {
    [
        (!notice.on, "turned off"),
        (!within(notice, at.hour), "outside its hours"),
        (at.now > ends + MINUTE, "it ended a while ago"),
        (at.looking, "studyAid is in front"),
        (at.muted, "notifications are muted"),
        (at.meeting, "maybe in a meeting"),
        (at.full_screen, "full screen or do not disturb"),
        (at.game, "maybe a game in front"),
    ]
    .into_iter()
    .find_map(|(no, why)| no.then_some(why))
}

fn within(notice: &BreakNotice, hour: u32) -> bool {
    let BreakNotice { from, to, .. } = *notice;
    if from < to {
        (from..to).contains(&hour)
    } else {
        hour >= from || hour < to
    }
}

#[derive(Default)]
struct State {
    breaks: Breaks,
    /// The window shows studyAid's view, and not another entry's.
    shown: bool,
}

pub fn setup(app: &App) {
    app.manage(Mutex::new(State::default()));
    let handle = app.handle().clone();
    app.listen(NOTIFICATION_ACTION, move |event| {
        let Ok(action) = serde_json::from_str::<String>(event.payload()) else {
            return;
        };
        if let Some(exercise) = action.strip_prefix(OPEN) {
            main_window::open_view(&handle, &format!("{ID}/exercises/{exercise}"));
        } else if action == OFF {
            let notice = BreakNotice {
                on: false,
                ..handle.state::<SettingsState>().get().break_notice
            };
            if let Err(e) = set_notice(&handle, notice) {
                log::warn!("studyAid's break notice not turned off: {e}");
            }
        }
    });
}

fn state(app: &AppHandle) -> MutexGuard<'_, State> {
    (app.state::<Mutex<State>>().inner().lock()).unwrap_or_else(PoisonError::into_inner)
}

/// The page shows a break, or the student went on. `None` also when studyAid is left.
pub fn take(app: &AppHandle, rest: Option<Break>) {
    let Some(ends) = state(app).breaks.take(rest) else {
        return;
    };
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        // In short waits: a timer can stand still while the PC sleeps.
        while let left @ 1.. = ends.saturating_sub(now()) {
            tokio::time::sleep(Duration::from_millis(left).min(LONGEST_WAIT)).await;
        }
        let Some(ended) = state(&app).breaks.end(ends) else {
            return;
        };
        // Off the pool that runs the rest: it asks Windows.
        tauri::async_runtime::spawn_blocking(move || tell(&app, &ended));
    });
}

pub fn shown(app: &AppHandle, shown: bool) {
    state(app).shown = shown;
}

fn tell(app: &AppHandle, ended: &Break) {
    let settings = app.state::<SettingsState>().get();
    let front = fullscreen::front_screen();
    let game = WindowsProcesses
        .path(desktop::foreground_process())
        .is_none_or(|path| game_of(&path, &settings.focus.games).is_some());
    let moment = Moment {
        now: now(),
        hour: Local::now().hour(),
        looking: looking(app),
        muted: notifications::muted(app).is_some(),
        meeting: meetings::runtime::maybe_in_call(app),
        full_screen: fullscreen::do_not_disturb() || front.as_ref().is_none_or(|f| f.covered),
        game,
    };
    if let Some(why) = refused(&settings.break_notice, ended.ends, &moment) {
        log::info!("studyAid: a break ended, not told: {why}");
        return;
    }
    let screen = front.and_then(|f| {
        app.monitor_from_point(f64::from(f.at.0), f64::from(f.at.1))
            .ok()
            .flatten()
    });
    let Some(screen) = screen else {
        log::warn!("studyAid: a break ended, not told: no screen");
        return;
    };
    log::info!("studyAid: a break ended, told");
    let off = Off {
        label: &ended.off,
        action: OFF,
    };
    let open = format!("{OPEN}{}", ended.exercise_id);
    other_screen::peek(app, screen, &ended.line, &open, off);
}

fn looking(app: &AppHandle) -> bool {
    // Its own line: the lock goes before the window is asked, which waits for the main thread.
    let shown = state(app).shown;
    shown
        && app
            .get_window(LABEL)
            .and_then(|window| window.hwnd().ok())
            .is_some_and(|window| window.0 as isize == desktop::foreground_window())
}

/// Saves it and tells the window, wherever it was changed.
pub fn set_notice(app: &AppHandle, notice: BreakNotice) -> Result<(), SettingsError> {
    if let Some(hour) = [notice.from, notice.to].into_iter().find(|&hour| hour > 23) {
        return Err(SettingsError::InvalidValue(hour.to_string()));
    }
    log::info!("settings: studyAid's break notice → {notice:?}");
    let saved = (app.state::<SettingsState>()).update(|s| s.break_notice = notice.clone());
    if let Err(e) = app.emit_to(LABEL, CHANGED, notice) {
        log::warn!("studyAid's break notice not sent to the window: {e}");
    }
    saved
}

fn now() -> u64 {
    let since = SystemTime::now().duration_since(UNIX_EPOCH);
    since.unwrap_or_default().as_millis() as u64
}

#[cfg(test)]
mod tests {
    use super::*;

    const ENDS: u64 = 1_800_000_000_000;

    fn rest(ends: u64) -> Option<Break> {
        Some(Break {
            exercise_id: "loops".into(),
            ends,
            line: "Your break is over".into(),
            off: "Don't show again".into(),
        })
    }

    #[test]
    fn it_comes_only_when_nothing_says_not_to() {
        let notice = BreakNotice::default();
        let fine = Moment {
            now: ENDS,
            hour: 10,
            ..Moment::default()
        };
        assert_eq!(refused(&notice, ENDS, &fine), None);
        let off = BreakNotice {
            on: false,
            ..notice.clone()
        };
        assert!(refused(&off, ENDS, &fine).is_some());
        let against: [fn(&mut Moment); 7] = [
            |m| m.now += 2 * MINUTE,
            |m| m.hour = 18,
            |m| m.looking = true,
            |m| m.muted = true,
            |m| m.meeting = true,
            |m| m.full_screen = true,
            |m| m.game = true,
        ];
        for (index, change) in against.into_iter().enumerate() {
            let mut moment = fine.clone();
            change(&mut moment);
            assert!(refused(&notice, ENDS, &moment).is_some(), "reason {index}");
        }
    }

    #[test]
    fn its_hours_may_cross_midnight() {
        let open = |from, to| {
            let notice = BreakNotice { on: true, from, to };
            (0..24)
                .filter(|&hour| within(&notice, hour))
                .collect::<Vec<u32>>()
        };
        assert_eq!(open(7, 18), (7..18).collect::<Vec<_>>());
        assert_eq!(open(22, 2), [0, 1, 22, 23]);
        assert_eq!(open(8, 8), (0..24).collect::<Vec<_>>());
    }

    #[test]
    fn a_break_ends_once_and_not_at_all_for_who_went_on() {
        let mut breaks = Breaks::default();
        assert_eq!(breaks.take(rest(ENDS)), Some(ENDS));
        // The server's own end of the same break, a little later, takes its place.
        assert_eq!(breaks.take(rest(ENDS + 800)), Some(ENDS + 800));
        assert_eq!(breaks.end(ENDS), None);
        assert_eq!(breaks.end(ENDS + 800), rest(ENDS + 800));
        assert_eq!(breaks.end(ENDS + 800), None);
        // The page shows it still: it is the same one.
        assert_eq!(breaks.take(rest(ENDS)), None);
        // Another one, and the student doesn't wait for its end.
        let next = ENDS + 60 * MINUTE;
        assert_eq!(breaks.take(rest(next)), Some(next));
        assert_eq!(breaks.take(None), None);
        assert_eq!(breaks.end(next), None);
    }
}
