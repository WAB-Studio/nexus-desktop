//! Test plan, flow 6: the performance targets on the real app. Each of `LAUNCHES` starts measures the start with
//! Windows to `ready` (RNF-03), the idle RAM with every module on and the window closed (RNF-02) and `PRESSES` times
//! the bar from its shortcut (RNF-01); it exits with an error on a p95 over a target. It needs a desktop session
//! (it presses the shortcut) and an executable with the UI inside, from `npx tauri build --no-bundle` (plain
//! `cargo build` loads the UI from the dev server). From the repository's root:
//! `cargo run --release --manifest-path perf/Cargo.toml -- src-tauri/target/release/nexus.exe`
//! It turns every module on and the terms accepted in the person's `settings.json`, and puts the file back
//! afterwards. Nothing is interpreted: no phrase reaches Claude or an app.

use std::io::{BufRead, BufReader};
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::mpsc;
use std::thread::sleep;
use std::time::{Duration, Instant};

use windows::Win32::Foundation::{CloseHandle, HWND};
use windows::Win32::System::Diagnostics::ToolHelp::{
    CreateToolhelp32Snapshot, PROCESSENTRY32W, Process32FirstW, Process32NextW, TH32CS_SNAPPROCESS,
};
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

const LAUNCHES: usize = 5;
const PRESSES: usize = 20;
/// Startup is over by then: the bar's webview loaded its page and the TimeLog tracker took its first samples.
const SETTLE: Duration = Duration::from_secs(20);
const MODULES: [&str; 6] = [
    "homefund", "meetings", "nodex", "studyaid", "timelog", "wordbook",
];
const MB: f64 = 1024.0 * 1024.0;

/// One start of the app.
struct Run {
    start: Duration,
    ram: usize,
    ram_main: usize,
    bar: Vec<Duration>,
}

fn main() {
    let exe = std::env::args()
        .nth(1)
        .expect("usage: nexus-perf <nexus.exe from `npx tauri build`>");
    // Another Nexus would own the shortcut and its RAM isn't ours.
    assert!(
        process_named("nexus.exe").is_empty(),
        "close the running Nexus first"
    );
    let _settings = AllModulesOn::new();
    // The first start ever creates the database and its key: not what a start with Windows does.
    drop(launch(&exe));
    let runs: Vec<Run> = (0..LAUNCHES).map(|_| measure(&exe)).collect();

    let ms = |d: &Duration| d.as_secs_f64() * 1000.0;
    let bar: Vec<f64> = runs.iter().flat_map(|r| r.bar.iter().map(ms)).collect();
    let start: Vec<f64> = runs.iter().map(|r| ms(&r.start)).collect();
    let ram: Vec<f64> = runs.iter().map(|r| r.ram as f64 / MB).collect();
    let ram_main: Vec<f64> = runs.iter().map(|r| r.ram_main as f64 / MB).collect();
    let rows = [
        (
            "RNF-01 bar shown after the shortcut",
            "ms",
            Some(100.0),
            bar,
        ),
        ("RNF-02 idle RAM, Nexus + WebView2", "MB", Some(100.0), ram),
        ("RNF-02 idle RAM, nexus.exe alone", "MB", None, ram_main),
        (
            "RNF-03 start with Windows to ready",
            "ms",
            Some(2000.0),
            start,
        ),
    ];
    let mut report = String::from(
        "### Performance (release build)\n\n| Metric | Target | Median | p95 | Samples | |\n|---|---|---|---|---|---|\n",
    );
    let mut missed = Vec::new();
    for (name, unit, target, mut values) in rows {
        values.sort_by(f64::total_cmp);
        let (median, p95) = (percentile(&values, 50), percentile(&values, 95));
        let pass = target.is_none_or(|t| p95 < t);
        if !pass {
            missed.push(name);
        }
        report += &format!(
            "| {name} | {} | {median:.0} {unit} | {p95:.0} {unit} | {} | {} |\n",
            target.map_or("-".into(), |t| format!("< {t:.0} {unit}")),
            values.len(),
            if pass { "pass" } else { "FAIL" }
        );
    }
    println!("{report}");
    if let Ok(summary) = std::env::var("GITHUB_STEP_SUMMARY") {
        use std::io::Write;
        let mut file = std::fs::OpenOptions::new()
            .append(true)
            .create(true)
            .open(summary)
            .unwrap();
        file.write_all(report.as_bytes()).unwrap();
    }
    if !missed.is_empty() {
        eprintln!("targets missed: {missed:?}");
        std::process::exit(1);
    }
}

fn measure(exe: &str) -> Run {
    let (app, start) = launch(exe);
    let pid = app.pid();
    sleep(SETTLE.saturating_sub(start));
    let tree = process_tree(pid);
    let ram = tree.iter().map(|p| private_working_set(p.pid)).sum();
    let ram_main = private_working_set(pid);
    let bar = (0..PRESSES).map(|_| show_bar(pid)).collect();
    let run = Run {
        start,
        ram,
        ram_main,
        bar,
    };
    println!(
        "start {:?}, idle RAM {:.0} MB ({:.0} MB nexus.exe, {} processes), bar {:?}",
        run.start,
        run.ram as f64 / MB,
        run.ram_main as f64 / MB,
        tree.len(),
        run.bar
    );
    run
}

/// The app under test, started as Windows starts it with the session (in the tray, no window open); it never
/// outlives the test, even when an assertion fails.
struct App(Child);

impl App {
    fn pid(&self) -> u32 {
        self.0.id()
    }
}

impl Drop for App {
    fn drop(&mut self) {
        let tree = process_tree(self.pid());
        let _ = self.0.kill();
        // WebView2's processes exit on their own when their host goes; the next start waits for them.
        let gone = until(Duration::from_secs(15), || {
            let alive = processes();
            (!tree.iter().any(|p| alive.iter().any(|a| a.pid == p.pid))).then_some(())
        });
        if gone.is_none() {
            println!("WebView2 still running after Nexus was stopped");
        }
    }
}

/// Starts Nexus and times until it logs `ready` (the tray icon is there and setup is over).
fn launch(exe: &str) -> (App, Duration) {
    let started = Instant::now();
    let mut child = Command::new(exe)
        .arg("--autostart")
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    let stdout = child.stdout.take().unwrap();
    let app = App(child);
    let (ready, read) = mpsc::channel();
    // Keeps reading to the end: a full pipe would block Nexus's logging.
    std::thread::spawn(move || {
        for line in BufReader::new(stdout).lines().map_while(Result::ok) {
            if line.trim_end().ends_with("nexus_lib: ready") {
                let _ = ready.send(Instant::now());
            }
            println!("  {line}");
        }
    });
    let at = read
        .recv_timeout(Duration::from_secs(60))
        .expect("Nexus never logged `ready`");
    (app, at - started)
}

/// Presses the bar's default shortcut (`bar::DEFAULT_SHORTCUT`) and times from the Space key-down until a window of
/// Nexus is visible and in front (with no other window open, the bar), then hides it again for the next run.
fn show_bar(pid: u32) -> Duration {
    key(VK_CONTROL, false);
    key(VK_MENU, false);
    let start = Instant::now();
    key(VK_SPACE, false);
    let bar = until(Duration::from_secs(5), || {
        let window = unsafe { GetForegroundWindow() };
        let mut owner = 0;
        unsafe { GetWindowThreadProcessId(window, Some(&mut owner)) };
        (owner == pid && visible(window)).then_some(window)
    });
    let shown = start.elapsed();
    for k in [VK_SPACE, VK_MENU, VK_CONTROL] {
        key(k, true);
    }
    let bar = bar.expect("the shortcut did not bring the bar to the front");
    // Hidden through the app, as the person does: a window hidden from outside is never shown again. Esc again if
    // the first one came before the page had the keyboard.
    let hidden = (0..3).any(|_| {
        key(VK_ESCAPE, false);
        key(VK_ESCAPE, true);
        until(Duration::from_secs(2), || (!visible(bar)).then_some(())).is_some()
    });
    assert!(hidden, "Esc did not hide the bar");
    sleep(Duration::from_millis(300));
    shown
}

fn visible(window: HWND) -> bool {
    unsafe { IsWindowVisible(window) }.as_bool()
}

fn until<T>(limit: Duration, mut done: impl FnMut() -> Option<T>) -> Option<T> {
    let start = Instant::now();
    while start.elapsed() < limit {
        if let Some(value) = done() {
            return Some(value);
        }
        std::thread::yield_now();
    }
    None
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
fn percentile(sorted: &[f64], p: usize) -> f64 {
    sorted[(sorted.len() * p).div_ceil(100) - 1]
}

/// Every module on (RNF-02) and running, in the settings Nexus reads at start; the person's file comes back on drop.
struct AllModulesOn {
    path: PathBuf,
    before: Option<String>,
}

impl AllModulesOn {
    fn new() -> Self {
        let dir = PathBuf::from(std::env::var("APPDATA").unwrap()).join("com.wabstudio.nexus");
        let path = dir.join("settings.json");
        let before = std::fs::read_to_string(&path).ok();
        let mut settings: serde_json::Value = before
            .as_deref()
            .and_then(|text| serde_json::from_str(text).ok())
            .unwrap_or_else(|| serde_json::json!({}));
        for module in MODULES {
            settings["modules"][module] = true.into();
        }
        // Terms to accept keep the modules stopped and open the window at every start (RF-64). Any later policy too.
        settings["consent"] = serde_json::json!({ "version": u32::MAX, "acceptedAt": "" });
        std::fs::create_dir_all(dir).unwrap();
        std::fs::write(&path, settings.to_string()).unwrap();
        Self { path, before }
    }
}

impl Drop for AllModulesOn {
    fn drop(&mut self) {
        let _ = match &self.before {
            Some(text) => std::fs::write(&self.path, text),
            None => std::fs::remove_file(&self.path),
        };
    }
}

#[derive(Clone)]
struct ProcessInfo {
    pid: u32,
    parent: u32,
    name: String,
}

fn processes() -> Vec<ProcessInfo> {
    let mut found = Vec::new();
    unsafe {
        let snapshot = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0).unwrap();
        let mut entry = PROCESSENTRY32W {
            dwSize: size_of::<PROCESSENTRY32W>() as u32,
            ..Default::default()
        };
        let mut more = Process32FirstW(snapshot, &mut entry).is_ok();
        while more {
            let length = entry.szExeFile.iter().position(|&c| c == 0).unwrap_or(0);
            found.push(ProcessInfo {
                pid: entry.th32ProcessID,
                parent: entry.th32ParentProcessID,
                name: String::from_utf16_lossy(&entry.szExeFile[..length]),
            });
            more = Process32NextW(snapshot, &mut entry).is_ok();
        }
        let _ = CloseHandle(snapshot);
    }
    found
}

fn process_named(name: &str) -> Vec<ProcessInfo> {
    let processes = processes();
    processes
        .into_iter()
        .filter(|p| p.name.eq_ignore_ascii_case(name))
        .collect()
}

/// `root` and everything it started, WebView2's processes included.
fn process_tree(root: u32) -> Vec<ProcessInfo> {
    let processes = processes();
    let mut tree: Vec<_> = processes
        .iter()
        .filter(|p| p.pid == root)
        .cloned()
        .collect();
    let mut next = 0;
    while next < tree.len() {
        let parent = tree[next].pid;
        // Windows reuses process ids, so a parent id can point back into the tree: each process once, or the
        // loop never ends (CI once died allocating 16 GB here).
        let children: Vec<_> = processes
            .iter()
            .filter(|p| p.parent == parent && !tree.iter().any(|t| t.pid == p.pid))
            .cloned()
            .collect();
        tree.extend(children);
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
