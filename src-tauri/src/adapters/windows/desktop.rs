//! What the test MCP sees and does on Nexus's own windows (RNF-07): their UI Automation tree, a screenshot, and
//! mouse and keyboard input. Blocking COM calls: run them off the UI thread.

use std::io::Cursor;
use std::time::{Duration, Instant};

use uiautomation::inputs::{Keyboard, Mouse};
use uiautomation::screenshots::Screenshot;
use uiautomation::types::{Handle, Point};
use uiautomation::{UIAutomation, UIElement, UITreeWalker};
use windows::Win32::UI::Input::KeyboardAndMouse::{
    INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYEVENTF_KEYUP, KEYEVENTF_UNICODE, SendInput,
    VIRTUAL_KEY,
};
use windows::Win32::UI::WindowsAndMessaging::{GetForegroundWindow, GetWindowThreadProcessId};

use crate::ports::PortError;

/// Enough for every Nexus view; a deeper, larger or slower tree is cut, not an error. A window busy in a modal
/// loop (Windows' system menu open) answers each UI Automation call slowly: the time limit bounds that.
const MAX_DEPTH: usize = 25;
const MAX_NODES: usize = 800;
const MAX_TIME: Duration = Duration::from_secs(5);

#[derive(Debug, Clone)]
pub struct Node {
    pub depth: usize,
    pub role: String,
    pub name: String,
    pub automation_id: String,
    /// Screen pixels: left, top, width, height.
    pub rect: [i32; 4],
    pub focused: bool,
    pub enabled: bool,
}

impl Node {
    pub fn center(&self) -> (i32, i32) {
        let [x, y, w, h] = self.rect;
        (x + w / 2, y + h / 2)
    }
}

/// The control view of each window, depth first; offscreen elements are left out. `true`: the tree was cut.
pub fn tree(windows: &[isize]) -> Result<(Vec<Node>, bool), PortError> {
    let automation = UIAutomation::new().map_err(failed)?;
    let walker = automation.get_control_view_walker().map_err(failed)?;
    let mut walk = Walk {
        walker,
        nodes: Vec::new(),
        until: Instant::now() + MAX_TIME,
        cut: false,
    };
    for &window in windows {
        let root = automation
            .element_from_handle(Handle::from(window))
            .map_err(failed)?;
        if !walk.visit(&root, 0) {
            break;
        }
    }
    Ok((walk.nodes, walk.cut))
}

struct Walk {
    walker: UITreeWalker,
    nodes: Vec<Node>,
    until: Instant,
    cut: bool,
}

impl Walk {
    /// `false` once the walk must stop altogether (too many nodes, out of time).
    fn visit(&mut self, element: &UIElement, depth: usize) -> bool {
        if self.nodes.len() >= MAX_NODES || Instant::now() > self.until {
            self.cut = true;
            return false;
        }
        if element.is_offscreen().unwrap_or(false) {
            return true;
        }
        self.nodes.push(node(element, depth));
        if depth >= MAX_DEPTH {
            self.cut = true;
            return true;
        }
        let mut child = self.walker.get_first_child(element).ok();
        while let Some(current) = child {
            if !self.visit(&current, depth + 1) {
                return false;
            }
            child = self.walker.get_next_sibling(&current).ok();
        }
        true
    }
}

fn node(element: &UIElement, depth: usize) -> Node {
    let rect = element.get_bounding_rectangle().ok();
    Node {
        depth,
        role: element.get_localized_control_type().unwrap_or_default(),
        name: element.get_name().unwrap_or_default(),
        automation_id: element.get_automation_id().unwrap_or_default(),
        rect: rect.map_or([0; 4], |r| {
            [r.get_left(), r.get_top(), r.get_width(), r.get_height()]
        }),
        focused: element.has_keyboard_focus().unwrap_or(false),
        enabled: element.is_enabled().unwrap_or(true),
    }
}

/// PNG of the screen area the window covers; the window should be in front.
pub fn screenshot(window: isize) -> Result<Vec<u8>, PortError> {
    let automation = UIAutomation::new().map_err(failed)?;
    let element = automation
        .element_from_handle(Handle::from(window))
        .map_err(failed)?;
    let shot = Screenshot::capture_element(&element)
        .map_err(failed)?
        .to_rgba();
    let mut pixels = shot.pixels().to_vec();
    // GDI leaves the alpha byte at 0, which would make the PNG transparent.
    pixels
        .as_chunks_mut::<4>()
        .0
        .iter_mut()
        .for_each(|p| p[3] = u8::MAX);
    let mut png = Vec::new();
    let mut encoder = png::Encoder::new(Cursor::new(&mut png), shot.width(), shot.height());
    encoder.set_color(png::ColorType::Rgba);
    encoder.set_depth(png::BitDepth::Eight);
    let mut writer = encoder.write_header().map_err(failed)?;
    writer.write_image_data(&pixels).map_err(failed)?;
    writer.finish().map_err(failed)?;
    Ok(png)
}

pub fn click(x: i32, y: i32) -> Result<(), PortError> {
    Mouse::new().click(&Point::new(x, y)).map_err(failed)
}

/// Literal text, no special keys. Every character goes as a Unicode key event, whatever the keyboard layout: the
/// layout's own keys left accented letters ("gasté") out. Before each one `go` is asked; once it says no, the rest
/// is dropped and it fails.
pub fn type_text(text: &str, go: impl Fn() -> bool) -> Result<(), PortError> {
    let key = |unit: u16, flags| INPUT {
        r#type: INPUT_KEYBOARD,
        Anonymous: INPUT_0 {
            ki: KEYBDINPUT {
                wVk: VIRTUAL_KEY(0),
                wScan: unit,
                dwFlags: flags,
                time: 0,
                dwExtraInfo: 0,
            },
        },
    };
    for unit in text.encode_utf16() {
        if !go() {
            return Err(failed(
                "stopped typing: Nexus is no longer in front, or the call ran out of time",
            ));
        }
        let inputs = [
            key(unit, KEYEVENTF_UNICODE),
            key(unit, KEYEVENTF_UNICODE | KEYEVENTF_KEYUP),
        ];
        // SAFETY: plain Win32 call with a local array of the declared size.
        let sent = unsafe { SendInput(&inputs, size_of::<INPUT>() as i32) };
        if sent as usize != inputs.len() {
            return Err(failed("input blocked"));
        }
        std::thread::sleep(Duration::from_millis(10));
    }
    Ok(())
}

/// `uiautomation`'s key syntax: `{enter}`, `{ctrl}{shift}(k)`.
pub fn send_keys(keys: &str) -> Result<(), PortError> {
    Keyboard::new().send_keys(keys).map_err(failed)
}

pub fn foreground_window() -> isize {
    // SAFETY: no arguments; the handle is only compared.
    unsafe { GetForegroundWindow() }.0 as isize
}

/// The process that owns the window in front.
pub fn foreground_process() -> u32 {
    let mut pid = 0;
    // SAFETY: plain Win32 calls; `pid` outlives the call.
    unsafe { GetWindowThreadProcessId(GetForegroundWindow(), Some(&mut pid)) };
    pid
}

fn failed(e: impl std::fmt::Display) -> PortError {
    PortError::Failed(e.to_string())
}
