//! The PC's memory (RF-35).

use windows::Win32::System::SystemInformation::{GlobalMemoryStatusEx, MEMORYSTATUSEX};

/// What no program holds now, as the Task Manager counts it, and all there is, in MB.
pub fn free_and_total_mb() -> Option<(u64, u64)> {
    let mut memory = MEMORYSTATUSEX {
        dwLength: size_of::<MEMORYSTATUSEX>() as u32,
        ..Default::default()
    };
    // SAFETY: it fills the struct, whose size it was given.
    unsafe { GlobalMemoryStatusEx(&mut memory) }.ok()?;
    Some((memory.ullAvailPhys >> 20, memory.ullTotalPhys >> 20))
}
