//! What the test MCP sees and does on Nexus's own windows (RNF-07): their UI Automation tree, a screenshot, and
//! mouse and keyboard input; and the screen under the cursor for "Hey Nexus, look at this" (RF-57). Blocking COM
//! calls: run them off the UI thread.

use std::io::Cursor;
use std::time::{Duration, Instant};

use uiautomation::inputs::{Keyboard, Mouse, MouseButton};
use uiautomation::types::{Handle, Point};
use uiautomation::{UIAutomation, UIElement, UITreeWalker};
use windows::Win32::Foundation::{HWND, POINT, RECT};
use windows::Win32::Graphics::Gdi::{
    BI_RGB, BITMAPINFO, BITMAPINFOHEADER, BitBlt, CreateCompatibleBitmap, CreateCompatibleDC,
    DIB_RGB_COLORS, DeleteDC, DeleteObject, GetDC, GetDIBits, GetMonitorInfoW, HDC,
    MONITOR_DEFAULTTONEAREST, MONITORINFO, MonitorFromPoint, ReleaseDC, SRCCOPY, SelectObject,
};
use windows::Win32::Storage::Xps::{PRINT_WINDOW_FLAGS, PrintWindow};
use windows::Win32::UI::Input::KeyboardAndMouse::{
    INPUT, INPUT_0, INPUT_KEYBOARD, INPUT_MOUSE, KEYBDINPUT, KEYEVENTF_KEYUP, KEYEVENTF_UNICODE,
    MOUSEEVENTF_WHEEL, MOUSEINPUT, SendInput, VIRTUAL_KEY,
};
use windows::Win32::UI::WindowsAndMessaging::{
    GetCursorPos, GetForegroundWindow, GetWindowRect, GetWindowThreadProcessId,
    PW_RENDERFULLCONTENT, WHEEL_DELTA,
};

use crate::ports::PortError;

/// Enough for every Nexus view; a deeper, larger or slower tree is cut, not an error. A window busy in a modal
/// loop (Windows' system menu open) answers each UI Automation call slowly: the time limit bounds that.
const MAX_DEPTH: usize = 25;
const MAX_NODES: usize = 800;
const MAX_TIME: Duration = Duration::from_secs(5);
/// What the page takes to scroll, smoothly, before it is looked at again.
const SCROLLED: Duration = Duration::from_millis(400);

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

/// PNG of the window's own pixels, drawn by the window itself: a window lying over it on the screen, such as
/// another app's, is never in it. `PW_RENDERFULLCONTENT` is what draws WebView2's content instead of black.
pub fn screenshot(window: isize) -> Result<Vec<u8>, PortError> {
    let hwnd = HWND(window as *mut _);
    let mut rect = RECT::default();
    // SAFETY: plain Win32 call; `rect` outlives it.
    unsafe { GetWindowRect(hwnd, &mut rect) }.map_err(failed)?;
    let frame = grab(&rect, |memory, _| {
        // SAFETY: `memory` is a live DC with a bitmap of the window's size selected.
        unsafe { PrintWindow(hwnd, memory, PRINT_WINDOW_FLAGS(PW_RENDERFULLCONTENT)) }.as_bool()
    })?;
    png(&frame)
}

/// RGBA pixels, rows top-down.
pub struct Frame {
    pub width: u32,
    pub height: u32,
    pub rgba: Vec<u8>,
}

/// What the screen shows right now on the monitor under the mouse cursor (RF-57), as it looks on screen.
pub fn monitor_under_cursor() -> Result<Frame, PortError> {
    let mut cursor = POINT::default();
    let mut info = MONITORINFO {
        cbSize: size_of::<MONITORINFO>() as u32,
        ..Default::default()
    };
    // SAFETY: plain Win32 calls; `cursor` and `info` outlive them.
    unsafe {
        GetCursorPos(&mut cursor).map_err(failed)?;
        let monitor = MonitorFromPoint(cursor, MONITOR_DEFAULTTONEAREST);
        if !GetMonitorInfoW(monitor, &mut info).as_bool() {
            return Err(failed("no monitor under the cursor"));
        }
    }
    let rect = info.rcMonitor;
    grab(&rect, |memory, screen| {
        let (width, height) = (rect.right - rect.left, rect.bottom - rect.top);
        // SAFETY: both DCs are live; `memory` has a bitmap of the monitor's size selected.
        unsafe {
            BitBlt(
                memory,
                0,
                0,
                width,
                height,
                Some(screen),
                rect.left,
                rect.top,
                SRCCOPY,
            )
        }
        .is_ok()
    })
}

/// Draws `rect`'s size with `paint(memory, screen)` into a bitmap and reads it back as RGBA.
fn grab(rect: &RECT, paint: impl FnOnce(HDC, HDC) -> bool) -> Result<Frame, PortError> {
    let (width, height) = (rect.right - rect.left, rect.bottom - rect.top);
    if width <= 0 || height <= 0 {
        return Err(failed("nothing to draw"));
    }
    let mut pixels = vec![0u8; width as usize * height as usize * 4];
    let mut info = BITMAPINFO {
        bmiHeader: BITMAPINFOHEADER {
            biSize: size_of::<BITMAPINFOHEADER>() as u32,
            biWidth: width,
            // Negative: rows top-down.
            biHeight: -height,
            biPlanes: 1,
            biBitCount: 32,
            biCompression: BI_RGB.0,
            ..Default::default()
        },
        ..Default::default()
    };
    // SAFETY: GDI objects created here, used on this thread and released before returning; `pixels` holds
    // exactly the 32-bit rows `info` asks for.
    let drawn = unsafe {
        let screen = GetDC(None);
        let memory = CreateCompatibleDC(Some(screen));
        let bitmap = CreateCompatibleBitmap(screen, width, height);
        let old = SelectObject(memory, bitmap.into());
        let painted = paint(memory, screen);
        SelectObject(memory, old);
        let rows = GetDIBits(
            memory,
            bitmap,
            0,
            height as u32,
            Some(pixels.as_mut_ptr().cast()),
            &mut info,
            DIB_RGB_COLORS,
        );
        // Freeing GDI objects fails only for invalid ones: nothing to recover.
        let _ = DeleteObject(bitmap.into());
        let _ = DeleteDC(memory);
        ReleaseDC(None, screen);
        painted && rows == height
    };
    if !drawn {
        return Err(failed("the screen could not be drawn"));
    }
    // GDI gives BGRA with the alpha byte at 0, which would make the PNG transparent.
    pixels.as_chunks_mut::<4>().0.iter_mut().for_each(|p| {
        p.swap(0, 2);
        p[3] = u8::MAX;
    });
    Ok(Frame {
        width: width as u32,
        height: height as u32,
        rgba: pixels,
    })
}

pub fn png(frame: &Frame) -> Result<Vec<u8>, PortError> {
    let mut png = Vec::new();
    let mut encoder = png::Encoder::new(Cursor::new(&mut png), frame.width, frame.height);
    encoder.set_color(png::ColorType::Rgba);
    encoder.set_depth(png::BitDepth::Eight);
    encoder.set_compression(png::Compression::Fast);
    let mut writer = encoder.write_header().map_err(failed)?;
    writer.write_image_data(&frame.rgba).map_err(failed)?;
    writer.finish().map_err(failed)?;
    Ok(png)
}

pub fn click(x: i32, y: i32) -> Result<(), PortError> {
    Mouse::new().click(&Point::new(x, y)).map_err(failed)
}

/// The left button pressed at `from`, moved to `to` as a hand would and let go there.
pub fn drag(from: (i32, i32), to: (i32, i32)) -> Result<(), PortError> {
    let point = |(x, y)| Point::new(x, y);
    Mouse::set_cursor_pos(&point(from)).map_err(failed)?;
    Mouse::new()
        .drag_to(MouseButton::LEFT, &point(to))
        .map_err(failed)
}

/// The wheel turned over `at` to move what is under it by `pixels` of the page; down when positive.
pub fn scroll(at: (i32, i32), pixels: f64) -> Result<(), PortError> {
    /// `WHEEL_DELTA` is a notch, which Chromium takes as this many pixels with Windows' own setting.
    const NOTCH: f64 = 100.0;
    let (x, y) = at;
    Mouse::set_cursor_pos(&Point::new(x, y)).map_err(failed)?;
    let turn = (-pixels / NOTCH * f64::from(WHEEL_DELTA)) as i32;
    let wheel = INPUT {
        r#type: INPUT_MOUSE,
        Anonymous: INPUT_0 {
            mi: MOUSEINPUT {
                mouseData: turn as u32,
                dwFlags: MOUSEEVENTF_WHEEL,
                ..Default::default()
            },
        },
    };
    // SAFETY: plain Win32 call with a local array of the declared size.
    if unsafe { SendInput(&[wheel], size_of::<INPUT>() as i32) } != 1 {
        return Err(failed("input blocked"));
    }
    std::thread::sleep(SCROLLED);
    Ok(())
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

#[cfg(test)]
mod tests {
    use windows::Win32::Foundation::{COLORREF, LPARAM, LRESULT, WPARAM};
    use windows::Win32::Graphics::Gdi::CreateSolidBrush;
    use windows::Win32::System::LibraryLoader::GetModuleHandleW;
    use windows::Win32::UI::WindowsAndMessaging::{
        CreateWindowExW, DefWindowProcW, DestroyWindow, DispatchMessageW, LWA_ALPHA, MSG,
        PM_REMOVE, PeekMessageW, RegisterClassW, SW_SHOWNOACTIVATE, SetLayeredWindowAttributes,
        ShowWindow, WINDOW_EX_STYLE, WNDCLASSW, WS_EX_LAYERED, WS_EX_TOOLWINDOW, WS_EX_TOPMOST,
        WS_EX_TRANSPARENT, WS_POPUP,
    };
    use windows::core::{PCWSTR, w};

    use super::*;

    unsafe extern "system" fn plain(hwnd: HWND, msg: u32, wp: WPARAM, lp: LPARAM) -> LRESULT {
        unsafe { DefWindowProcW(hwnd, msg, wp, lp) }
    }

    /// A popup filled with one color (0x00BBGGRR), at the same place every time. Wholly transparent and out of the
    /// mouse's way, so whoever is at the PC doesn't notice it: Windows still paints it, and a copy of the screen lacks it.
    fn filled(class: PCWSTR, color: u32, topmost: bool) -> HWND {
        // SAFETY: plain Win32 calls on windows this test owns.
        unsafe {
            let instance = GetModuleHandleW(None).unwrap().into();
            RegisterClassW(&WNDCLASSW {
                lpfnWndProc: Some(plain),
                hInstance: instance,
                hbrBackground: CreateSolidBrush(COLORREF(color)),
                lpszClassName: class,
                ..Default::default()
            });
            let style = WS_EX_TOOLWINDOW
                | WS_EX_LAYERED
                | WS_EX_TRANSPARENT
                | if topmost {
                    WS_EX_TOPMOST
                } else {
                    WINDOW_EX_STYLE(0)
                };
            let hwnd = CreateWindowExW(
                style,
                class,
                None,
                WS_POPUP,
                100,
                100,
                200,
                200,
                None,
                None,
                Some(instance),
                None,
            )
            .unwrap();
            SetLayeredWindowAttributes(hwnd, COLORREF(0), 0, LWA_ALPHA).unwrap();
            // Returns whether it was visible before, not an error.
            let _ = ShowWindow(hwnd, SW_SHOWNOACTIVATE);
            hwnd
        }
    }

    /// The privacy rule of RNF-07: another window lying over a Nexus window never ends up in its screenshot.
    #[test]
    fn screenshot_leaves_out_a_window_lying_over_it() {
        let below = filled(w!("NexusTestBelow"), 0x0000FF, false);
        let over = filled(w!("NexusTestOver"), 0xFF0000, true);
        let until = Instant::now() + Duration::from_millis(500);
        let mut msg = MSG::default();
        while Instant::now() < until {
            // SAFETY: plain message pump for this thread's windows.
            while unsafe { PeekMessageW(&mut msg, None, 0, 0, PM_REMOVE) }.as_bool() {
                unsafe { DispatchMessageW(&msg) };
            }
            std::thread::sleep(Duration::from_millis(10));
        }
        let png = screenshot(below.0 as isize);
        // SAFETY: windows created above.
        unsafe {
            // Already destroyed with their owner is fine: they only have to be gone.
            let _ = DestroyWindow(over);
            let _ = DestroyWindow(below);
        }
        let mut reader = png::Decoder::new(Cursor::new(png.unwrap()))
            .read_info()
            .unwrap();
        let mut pixels = vec![0; reader.output_buffer_size().unwrap()];
        let info = reader.next_frame(&mut pixels).unwrap();
        let center = ((info.height / 2 * info.width + info.width / 2) * 4) as usize;
        assert_eq!(
            &pixels[center..center + 4],
            &[255, 0, 0, 255],
            "red window, not the blue one over it"
        );
    }
}
