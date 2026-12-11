//! What the soak samples of its own process every ten simulated minutes, and the report: a table and a trend in the
//! job summary, with any growth flagged.

use std::fmt::Write as _;
use std::path::Path;
use std::time::Instant;

use windows::Win32::Foundation::{CloseHandle, FILETIME};
use windows::Win32::System::Diagnostics::ToolHelp::{
    CreateToolhelp32Snapshot, TH32CS_SNAPTHREAD, THREADENTRY32, Thread32First, Thread32Next,
};
use windows::Win32::System::ProcessStatus::{
    GetProcessMemoryInfo, PROCESS_MEMORY_COUNTERS, PROCESS_MEMORY_COUNTERS_EX2,
};
use windows::Win32::System::Threading::{
    GetCurrentProcess, GetCurrentProcessId, GetProcessHandleCount, GetProcessTimes,
};

const MB: f64 = 1024.0 * 1024.0;

#[derive(Clone)]
pub struct Sample {
    pub minute: u64,
    pub working_set: usize,
    pub private: usize,
    pub cpu_percent: f64,
    pub handles: u32,
    pub threads: usize,
    pub db_bytes: u64,
    /// What was going on: "meeting", "whisper loaded"… Empty when nothing heavy was.
    pub note: String,
}

/// CPU is measured between two samples.
pub struct Probe {
    last_cpu: u64,
    last_at: Instant,
    cpus: f64,
}

impl Probe {
    pub fn new() -> Self {
        Self {
            last_cpu: cpu_100ns(),
            last_at: Instant::now(),
            cpus: std::thread::available_parallelism().map_or(1, |n| n.get()) as f64,
        }
    }

    pub fn sample(&mut self, minute: u64, db: &Path, note: String) -> Sample {
        let (cpu, at) = (cpu_100ns(), Instant::now());
        let busy = (cpu - self.last_cpu) as f64 / 1e7;
        let cpu_percent = 100.0 * busy / (at - self.last_at).as_secs_f64() / self.cpus;
        (self.last_cpu, self.last_at) = (cpu, at);
        let (working_set, private) = memory();
        Sample {
            minute,
            working_set,
            private,
            cpu_percent,
            handles: handles(),
            threads: threads(),
            db_bytes: db_bytes(db),
            note,
        }
    }
}

/// Working set and private bytes of this process.
pub fn memory() -> (usize, usize) {
    let mut counters = PROCESS_MEMORY_COUNTERS_EX2 {
        cb: size_of::<PROCESS_MEMORY_COUNTERS_EX2>() as u32,
        ..Default::default()
    };
    // SAFETY: the pseudo handle of this process and a counters struct with its size set.
    unsafe {
        GetProcessMemoryInfo(
            GetCurrentProcess(),
            &mut counters as *mut _ as *mut PROCESS_MEMORY_COUNTERS,
            counters.cb,
        )
        .unwrap();
    }
    (counters.WorkingSetSize, counters.PrivateUsage)
}

/// Kernel plus user time, in 100 ns units.
fn cpu_100ns() -> u64 {
    let [mut created, mut exited, mut kernel, mut user] = [FILETIME::default(); 4];
    // SAFETY: the pseudo handle of this process and four FILETIMEs to fill.
    unsafe {
        GetProcessTimes(
            GetCurrentProcess(),
            &mut created,
            &mut exited,
            &mut kernel,
            &mut user,
        )
        .unwrap();
    }
    let ticks = |t: FILETIME| (u64::from(t.dwHighDateTime) << 32) | u64::from(t.dwLowDateTime);
    ticks(kernel) + ticks(user)
}

fn handles() -> u32 {
    let mut count = 0;
    // SAFETY: the pseudo handle of this process.
    unsafe { GetProcessHandleCount(GetCurrentProcess(), &mut count).unwrap() };
    count
}

fn threads() -> usize {
    let mut count = 0;
    // SAFETY: a thread snapshot walked with an entry whose size is set, then closed.
    unsafe {
        let pid = GetCurrentProcessId();
        let snapshot = CreateToolhelp32Snapshot(TH32CS_SNAPTHREAD, 0).unwrap();
        let mut entry = THREADENTRY32 {
            dwSize: size_of::<THREADENTRY32>() as u32,
            ..Default::default()
        };
        let mut more = Thread32First(snapshot, &mut entry).is_ok();
        while more {
            count += usize::from(entry.th32OwnerProcessID == pid);
            more = Thread32Next(snapshot, &mut entry).is_ok();
        }
        let _ = CloseHandle(snapshot);
    }
    count
}

/// The database with its journal, as it sits on disk.
fn db_bytes(db: &Path) -> u64 {
    ["", "-journal", "-wal"]
        .iter()
        .filter_map(|suffix| std::fs::metadata(format!("{}{suffix}", db.display())).ok())
        .map(|m| m.len())
        .sum()
}

/// One line of the table.
pub fn row(s: &Sample) -> String {
    format!(
        "| {:02}:{:02} | {:.1} | {:.1} | {:.1} | {} | {} | {} | {} |",
        8 + s.minute / 60,
        s.minute % 60,
        s.working_set as f64 / MB,
        s.private as f64 / MB,
        s.cpu_percent,
        s.handles,
        s.threads,
        s.db_bytes / 1024,
        s.note
    )
}

/// Least-squares slope of `y` over `x`, per unit of `x`.
fn slope(points: &[(f64, f64)]) -> f64 {
    let n = points.len() as f64;
    let (mx, my) = points
        .iter()
        .fold((0.0, 0.0), |(x, y), p| (x + p.0 / n, y + p.1 / n));
    let (num, den) = points.iter().fold((0.0, 0.0), |(num, den), (x, y)| {
        (num + (x - mx) * (y - my), den + (x - mx).powi(2))
    });
    if den == 0.0 { 0.0 } else { num / den }
}

/// The growth limits per simulated hour, over the quiet samples (nothing heavy loaded). Above any of them is a
/// flag: an 8-hour day would end that much bigger, and the next day bigger again.
const LIMITS: [(&str, f64); 4] = [
    ("private MB/h", 2.0),
    ("working set MB/h", 2.0),
    ("handles/h", 5.0),
    ("threads/h", 0.5),
];

/// The markdown report and the flags raised.
pub fn report(samples: &[Sample], checks: &[(String, bool)], speed: u32) -> (String, Vec<String>) {
    let mut out = format!(
        "## Soak: a simulated 8-hour day (RNF-02)\n\n{speed}x the wall clock. TimeLog all day, an Inbox delivery \
         every 12 min over Realtime (its socket dropped every 90 min), 3 Whisper dictations, a 1-hour meeting with \
         live captions. Whisper lets its model go 60 s of wall time after its last use: {speed} simulated min.\n\n"
    );
    out += "| sim time | working set MB | private MB | CPU % | handles | threads | SQLite KB | going on |\n";
    out += "| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |\n";
    for s in samples {
        out += &row(s);
        out.push('\n');
    }
    // The first hour warms up (tokio, SQLite's cache, TLS roots): the trend starts after it.
    let quiet: Vec<&Sample> = samples
        .iter()
        .filter(|s| s.minute >= 60 && s.note.is_empty())
        .collect();
    let hours = |s: &Sample| s.minute as f64 / 60.0;
    let trend = |value: &dyn Fn(&Sample) -> f64| {
        slope(
            &quiet
                .iter()
                .map(|s| (hours(s), value(s)))
                .collect::<Vec<_>>(),
        )
    };
    let slopes = [
        trend(&|s| s.private as f64 / MB),
        trend(&|s| s.working_set as f64 / MB),
        trend(&|s| f64::from(s.handles)),
        trend(&|s| s.threads as f64),
    ];
    let db = slope(
        &samples
            .iter()
            .map(|s| (hours(s), s.db_bytes as f64 / 1024.0))
            .collect::<Vec<_>>(),
    );
    let mut flags = Vec::new();
    let _ = write!(
        out,
        "\n### Trend over the {} quiet samples after the first hour\n\n| measure | per sim hour | limit | |\n| --- | ---: | ---: | --- |\n",
        quiet.len()
    );
    for ((name, limit), value) in LIMITS.iter().zip(slopes) {
        let grows = value > *limit;
        let _ = writeln!(
            out,
            "| {name} | {value:+.2} | {limit} | {} |",
            if grows { "**GROWS**" } else { "ok" }
        );
        if grows {
            flags.push(format!("{name} grows {value:+.2} per hour"));
        }
    }
    let _ = writeln!(
        out,
        "| SQLite KB/h | {db:+.1} | — | expected: TimeLog keeps every event (RNF-10) |"
    );
    out += "\n### Leak checks\n\n";
    for (check, passed) in checks {
        let _ = writeln!(
            out,
            "- {} {check}",
            if *passed { "ok:" } else { "**FAILED:**" }
        );
        if !passed {
            flags.push(check.clone());
        }
    }
    (out, flags)
}
