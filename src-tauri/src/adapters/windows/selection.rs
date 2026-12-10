//! The selected text of the app in front (RF-26). First through UI Automation's TextPattern, which also gives the
//! text around it; apps without one (or that report no selection) get a simulated Ctrl+C, and the clipboard is put
//! back as it was. Nothing read here is logged.

use std::thread::sleep;
use std::time::{Duration, Instant};

use uiautomation::clipboards::{Clipboard, ClipboardFormat};
use uiautomation::inputs::Keyboard;
use uiautomation::patterns::{UITextPattern, UITextRange};
use uiautomation::types::{TextPatternRangeEndpoint, TextUnit};
use uiautomation::{UIAutomation, UIElement};
use windows::Win32::UI::Accessibility::IUIAutomationTextRange;
use windows::Win32::UI::Input::KeyboardAndMouse::{
    GetAsyncKeyState, VK_CONTROL, VK_LWIN, VK_MENU, VK_RWIN, VK_SHIFT,
};

use crate::ports::PortError;
use crate::ports::selection::{Selection, SelectionReader};

/// Characters read on each side of the selection: enough for any sentence the word sits in.
const CONTEXT: i32 = 600;
const MAX_SELECTION: i32 = 500;
/// The focused element may be a link or a span inside the document that owns the text.
const MAX_PARENTS: usize = 4;
/// How long the shortcut's keys may stay down, and the copy take, before giving up.
const KEYS_UP: Duration = Duration::from_secs(1);
const COPY: Duration = Duration::from_millis(500);

/// Must be created on the thread that reads: COM objects belong to it.
pub struct UiaSelection {
    automation: UIAutomation,
}

fn failed(error: uiautomation::Error) -> PortError {
    PortError::Failed(error.to_string())
}

impl UiaSelection {
    pub fn new() -> Result<Self, PortError> {
        Ok(Self {
            automation: UIAutomation::new().map_err(failed)?,
        })
    }

    fn text_pattern(&self) -> Option<UITextPattern> {
        let walker = self.automation.get_control_view_walker().ok()?;
        let mut element: UIElement = self.automation.get_focused_element().ok()?;
        for _ in 0..MAX_PARENTS {
            if let Ok(pattern) = element.get_pattern::<UITextPattern>() {
                return Some(pattern);
            }
            element = walker.get_parent(&element).ok()?;
        }
        None
    }

    fn through_text_pattern(&self) -> Option<Selection> {
        let range = self
            .text_pattern()?
            .get_selection()
            .ok()?
            .into_iter()
            .next()?;
        let text = range.get_text(MAX_SELECTION).ok()?;
        if text.trim().is_empty() {
            return None;
        }
        // Each side: a copy of the selection collapsed onto one of its ends, then stretched outwards.
        let side = |edge: TextPatternRangeEndpoint, count: i32| -> Option<String> {
            let side = copy_of(&range)?;
            side.move_endpoint_by_range(other(edge), &range, edge)
                .ok()?;
            side.move_endpoint_by_unit(edge, TextUnit::Character, count)
                .ok()?;
            side.get_text(CONTEXT).ok()
        };
        Some(Selection {
            before: side(TextPatternRangeEndpoint::Start, -CONTEXT).unwrap_or_default(),
            after: side(TextPatternRangeEndpoint::End, CONTEXT).unwrap_or_default(),
            text,
        })
    }
}

impl SelectionReader for UiaSelection {
    fn read(&self) -> Result<Option<Selection>, PortError> {
        if let Some(selection) = self.through_text_pattern() {
            return Ok(Some(selection));
        }
        // The same cap as UI Automation's: a whole document copied by mistake isn't a word to look up.
        Ok(copy_selection()?.map(|text| Selection {
            text: text.chars().take(MAX_SELECTION as usize).collect(),
            ..Selection::default()
        }))
    }
}

/// `UITextRange`'s `Clone` shares the COM object; moving an endpoint needs a range of its own.
fn copy_of(range: &UITextRange) -> Option<UITextRange> {
    let raw: IUIAutomationTextRange = range.clone().into();
    unsafe { raw.Clone() }.ok().map(UITextRange::from)
}

fn other(edge: TextPatternRangeEndpoint) -> TextPatternRangeEndpoint {
    match edge {
        TextPatternRangeEndpoint::Start => TextPatternRangeEndpoint::End,
        TextPatternRangeEndpoint::End => TextPatternRangeEndpoint::Start,
    }
}

/// Ctrl+C into an emptied clipboard, then the person's clipboard back. Clipboard history (Win+V) still sees the copy.
fn copy_selection() -> Result<Option<String>, PortError> {
    // Ctrl+C with the shortcut's Alt or Shift still down would be another combination.
    wait_for_keys_up();
    let saved = {
        let clipboard = Clipboard::open().map_err(failed)?;
        let saved = clipboard.snapshot(true).map_err(failed)?;
        clipboard.empty().map_err(failed)?;
        saved
    };
    let copied = Keyboard::new()
        .send_keys("{ctrl}(c)")
        .map_err(failed)
        .map(|_| wait_for_text());
    let restored = Clipboard::open()
        .and_then(|clipboard| clipboard.restore(saved))
        .map_err(failed);
    let text = copied?;
    restored?;
    Ok(text.filter(|text| !text.trim().is_empty()))
}

fn wait_for_text() -> Option<String> {
    let start = Instant::now();
    while start.elapsed() < COPY {
        sleep(Duration::from_millis(20));
        let Ok(clipboard) = Clipboard::open() else {
            continue;
        };
        if clipboard
            .is_format_available(ClipboardFormat::UNICODETEXT)
            .unwrap_or(false)
        {
            return clipboard.get_text().ok();
        }
    }
    None
}

fn wait_for_keys_up() {
    let down = |key: windows::Win32::UI::Input::KeyboardAndMouse::VIRTUAL_KEY| unsafe {
        GetAsyncKeyState(key.0.into()) < 0
    };
    let start = Instant::now();
    while start.elapsed() < KEYS_UP
        && [VK_CONTROL, VK_SHIFT, VK_MENU, VK_LWIN, VK_RWIN]
            .into_iter()
            .any(down)
    {
        sleep(Duration::from_millis(10));
    }
}
