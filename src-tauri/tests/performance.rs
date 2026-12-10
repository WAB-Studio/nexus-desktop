//! Test plan, flow 6: the bar shows in under 100 ms from the shortcut (RNF-01) and Nexus idles under 100 MB of
//! RAM with its window closed (RNF-02). It drives the real app, so it is opt-in: it needs a desktop session (it
//! presses the shortcut) and an executable with the UI inside, from `npx tauri build --no-bundle` (plain `cargo
//! build` loads the UI from the dev server). From `src-tauri/`:
//! `NEXUS_EXE=target/release/nexus.exe cargo test --test performance -- --ignored --nocapture`
#![cfg(windows)]

use std::process::{Child, Command};
use std::thread::sleep;
use std::time::{Duration, Instant};

use nexus_lib::adapters::windows::app_probe::WindowsAppProbe;
use nexus_lib::ports::app_probe::{AppProbe, ProcessInfo};
use windows::Win32::Foundation::CloseHandle;
use windows::Win32::System::ProcessStatus::{
    GetProcessMemoryInfo, PROCESS_MEMORY_COUNTERS, PROCESS_MEMORY_COUNTERS_EX2,
};
use windows::Win32::System::Threading::{OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION};
use windows::Win32::UI::Input::KeyboardAndMouse::{
    INPUT, INPUT_0, INPUT_KEYBOARD, KEYBD_EVENT_FLAGS, KEYBDINPUT, KEYEVENTF_KEYUP, SendInput,
    VIRTUAL_KEY, VK_CONTROL, VK_ESCAPE, VK_MENU, VK_SPACE,
};
use windows::Win32::UI::WindowsAndMessaging::{
    GetForegroundWindow, GetWindowThreadProcessId, IsWindowVisible,
};

const RUNS: usize = 20;
/// Startup is over by then: the bar's webview loaded its page and the TimeLog tracker took its first samples.
const SETTLE: Duration = Duration::from_secs(20);
const MB: usize = 1024 * 1024;

/// The app under test; it never outlives the test, even when an assertion fails.
struct App(Child);

impl Drop for App {
    fn drop(&mut self) {
        // WebView2's processes exit on their own when their host goes.
        let _ = self.0.kill();
    }
}

#[test]
#[ignore = "drives the real app: needs a desktop session and NEXUS_EXE (see the header)"]
fn the_bar_is_fast_and_idle_ram_is_low() {
    let exe = std::env::var("NEXUS_EXE").expect("NEXUS_EXE: a nexus.exe from `npx tauri build`");
    let running = WindowsAppProbe.snapshot().unwrap().processes;
    // Another Nexus would own the shortcut and its RAM isn't ours.
    assert!(
        !running
            .iter()
            .any(|p| p.name.eq_ignore_ascii_case("nexus.exe")),
        "close the running Nexus first"
    );
    let app = App(Command::new(exe).spawn().unwrap());
    let pid = app.0.id();
    sleep(SETTLE);

    let mut ram = 0;
    for process in process_tree(pid) {
        let bytes = private_working_set(process.pid);
        println!("{} ({}): {} MB", process.name, process.pid, bytes / MB);
        ram += bytes;
    }
    let mut times: Vec<_> = (0..RUNS).map(|_| show_bar(pid)).collect();
    times.sort();
    let (p50, p95) = (percentile(&times, 50), percentile(&times, 95));
    println!(
        "bar: p50 {p50:?}, p95 {p95:?}, max {:?}; idle RAM: {} MB",
        times[RUNS - 1],
        ram / MB
    );
    assert!(p95 < Duration::from_millis(100), "RNF-01");
    assert!(ram < 100 * MB, "RNF-02");
}

/// Presses the bar's default shortcut (`bar::DEFAULT_SHORTCUT`) and times from the Space key-down until a window of
/// Nexus is visible and in front, then hides it again for the next run.
fn show_bar(pid: u32) -> Duration {
    key(VK_CONTROL, false);
    key(VK_MENU, false);
    let start = Instant::now();
    key(VK_SPACE, false);
    for k in [VK_SPACE, VK_MENU, VK_CONTROL] {
        key(k, true);
    }
    let bar = wait_for("the bar to come to the front", || {
        let window = unsafe { GetForegroundWindow() };
        let mut owner = 0;
        unsafe { GetWindowThreadProcessId(window, Some(&mut owner)) };
        (owner == pid && unsafe { IsWindowVisible(window) }.as_bool()).then_some(window)
    });
    let shown = start.elapsed();
    // Hidden through the app, as the person does: a window hidden from outside is never shown again.
    key(VK_ESCAPE, false);
    key(VK_ESCAPE, true);
    wait_for("Esc to hide the bar", || {
        (!unsafe { IsWindowVisible(bar) }.as_bool()).then_some(())
    });
    sleep(Duration::from_millis(300));
    shown
}

fn wait_for<T>(what: &str, mut done: impl FnMut() -> Option<T>) -> T {
    let start = Instant::now();
    loop {
        if let Some(value) = done() {
            return value;
        }
        assert!(
            start.elapsed() < Duration::from_secs(5),
            "waited too long for {what}"
        );
        std::thread::yield_now();
    }
}

/// One event per call: the shortcut plugin misses a combination sent as a single batch.
fn key(key: VIRTUAL_KEY, up: bool) {
    let input = INPUT {
        r#type: INPUT_KEYBOARD,
        Anonymous: INPUT_0 {
            ki: KEYBDINPUT {
                wVk: key,
                dwFlags: if up {
                    KEYEVENTF_KEYUP
                } else {
                    KEYBD_EVENT_FLAGS(0)
                },
                ..Default::default()
            },
        },
    };
    let sent = unsafe { SendInput(&[input], size_of::<INPUT>() as i32) };
    assert_eq!(sent, 1, "no desktop session to type in");
}

/// Nearest rank.
fn percentile(sorted: &[Duration], p: usize) -> Duration {
    sorted[(sorted.len() * p).div_ceil(100) - 1]
}

/// `root` and everything it started, WebView2's processes included.
fn process_tree(root: u32) -> Vec<ProcessInfo> {
    let processes = WindowsAppProbe.snapshot().unwrap().processes;
    let mut tree: Vec<_> = processes
        .iter()
        .filter(|p| p.pid == root)
        .cloned()
        .collect();
    let mut next = 0;
    while next < tree.len() {
        let parent = tree[next].pid;
        tree.extend(processes.iter().filter(|p| p.parent == parent).cloned());
        next += 1;
    }
    tree
}

/// What Task Manager shows as a process's memory; 0 for one that already exited.
fn private_working_set(pid: u32) -> usize {
    let mut counters = PROCESS_MEMORY_COUNTERS_EX2 {
        cb: size_of::<PROCESS_MEMORY_COUNTERS_EX2>() as u32,
        ..Default::default()
    };
    unsafe {
        let Ok(process) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) else {
            return 0;
        };
        let read = GetProcessMemoryInfo(
            process,
            &mut counters as *mut _ as *mut PROCESS_MEMORY_COUNTERS,
            counters.cb,
        );
        let _ = CloseHandle(process);
        read.map_or(0, |_| counters.PrivateWorkingSetSize)
    }
}
