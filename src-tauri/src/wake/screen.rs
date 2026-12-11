//! "Hey Nexus, mira esto" (RF-57): the monitor under the cursor is captured the moment the word is heard, before
//! the bar covers it, and handed to the bar in memory. The bar sends it with the command only when the command
//! points at the screen (`points_at_screen`); otherwise it drops it. Nothing is written to disk or the log.

use std::thread;

use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};

use crate::adapters::windows::desktop::{self, Frame};
use crate::bar;
use crate::settings::SettingsState;

/// Event to the bar with the capture, `{ data }`: a base64 PNG.
pub const SCREEN: &str = "wake-screen";

/// Phrases that point at what is on the screen, after `normalize`. Whole words only.
const CUES: &[&str] = &[
    "mira esto",
    "mira esta",
    "mira eso",
    "mira aqui",
    "mira lo que",
    "lo que ves",
    "lo que estoy viendo",
    "lo que tengo abierto",
    "en pantalla",
    "la pantalla",
    "mi pantalla",
    "esta pantalla",
    "esta imagen",
    "esta foto",
    "esta pagina",
    "esta ventana",
    "este correo",
    "este recibo",
    "esta factura",
    "look at this",
    "look at that",
    "look here",
    "see this",
    "my screen",
    "this screen",
    "the screen",
    "on screen",
    "what im seeing",
    "what i see",
    "what you see",
    "this page",
    "this window",
    "this email",
    "this receipt",
    "this invoice",
    "this image",
    "this picture",
];

#[derive(Clone, Serialize)]
struct Screen {
    data: String,
}

/// The screen as it is now, when the setting is on (the default). Call it before the bar shows.
pub fn grab(app: &AppHandle) -> Option<Frame> {
    let on = app
        .state::<SettingsState>()
        .get()
        .wake_screenshot
        .unwrap_or(true);
    if !on {
        return None;
    }
    desktop::monitor_under_cursor()
        .inspect_err(|e| log::warn!("wake screenshot not taken: {e}"))
        .ok()
}

/// Encodes the capture off the UI thread and hands it to the bar.
pub fn send(app: &AppHandle, frame: Frame) {
    let app = app.clone();
    thread::spawn(move || {
        let png = match desktop::png(&frame) {
            Ok(png) => png,
            Err(e) => return log::warn!("wake screenshot not encoded: {e}"),
        };
        let screen = Screen {
            data: STANDARD.encode(png),
        };
        if let Err(e) = app.emit_to(bar::LABEL, SCREEN, screen) {
            log::warn!("wake screenshot not given to the bar: {e}");
        }
    });
}

/// Whether a dictated command refers to the screen ("mira esto", "what's on my screen").
pub fn points_at_screen(text: &str) -> bool {
    let text = format!(" {} ", normalize(text));
    CUES.iter().any(|cue| text.contains(&format!(" {cue} ")))
}

/// Lower case, no accents or apostrophes, punctuation as single spaces.
fn normalize(text: &str) -> String {
    let plain: String = text
        .to_lowercase()
        .chars()
        .filter(|c| !matches!(c, '\'' | '’'))
        .map(|c| match c {
            'á' => 'a',
            'é' => 'e',
            'í' => 'i',
            'ó' => 'o',
            'ú' | 'ü' => 'u',
            c if c.is_alphanumeric() => c,
            _ => ' ',
        })
        .collect();
    plain.split_whitespace().collect::<Vec<_>>().join(" ")
}

#[cfg(test)]
mod tests {
    use super::points_at_screen;

    #[test]
    fn a_command_pointing_at_the_screen_takes_the_capture() {
        assert!(points_at_screen("Mira esto y guárdalo en Nodex"));
        assert!(points_at_screen("registra lo que tengo en pantalla"));
        assert!(points_at_screen("What's on my screen?"));
        assert!(points_at_screen("look at this, add the words to WordBook"));
        assert!(!points_at_screen("gasté 41000 en el almuerzo"));
        assert!(!points_at_screen("remind me to look at thistles"));
        assert!(!points_at_screen("cuánto gasté esto mes en Rappi"));
    }
}
