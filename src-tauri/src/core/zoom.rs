//! RF-63: an app's website zoom, in percent: 50 % to 200 % in steps of 10 %.

pub const DEFAULT: u32 = 100;
const MIN: u32 = 50;
const MAX: u32 = 200;
const STEP: u32 = 10;

/// `percent` on the grid: rounded to a step and kept within the range.
pub fn clamp(percent: f64) -> u32 {
    let steps = (percent.max(0.0) / f64::from(STEP)).round() as u32;
    steps.saturating_mul(STEP).clamp(MIN, MAX)
}

/// One step from `current`, closer or away.
pub fn step(current: u32, closer: bool) -> u32 {
    let next = if closer {
        current + STEP
    } else {
        current.saturating_sub(STEP)
    };
    next.clamp(MIN, MAX)
}

/// WebView2 zooms by its own steps (… 90, 100, 110, 125, 150 …) on Ctrl +/− and Ctrl+wheel: Nexus keeps the
/// direction and makes it one 10 % step from `current`. Landing on 100 % is Ctrl 0 or a step onto 100 %: 100 %.
/// `native` is WebView2's factor (1.0 is 100 %); one equal to `current` is Nexus's own and changes nothing.
pub fn follow(current: u32, native: f64) -> u32 {
    let native = native * 100.0;
    let current_f = f64::from(current);
    if (native - f64::from(DEFAULT)).abs() < 0.5 {
        DEFAULT
    } else if native > current_f + 0.5 {
        step(current, true)
    } else if native < current_f - 0.5 {
        step(current, false)
    } else {
        current
    }
}
