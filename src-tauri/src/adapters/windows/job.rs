//! A Windows Job Object around a child process: closing it kills the whole tree, so what Nexus starts (Claude's
//! sidecar, the GPU dictation server) dies with it or with Nexus, never orphaned (RNF-02).

use std::os::windows::io::RawHandle;

use windows::Win32::Foundation::{CloseHandle, HANDLE};
use windows::Win32::System::JobObjects::{
    AssignProcessToJobObject, CreateJobObjectW, JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
    JOBOBJECT_EXTENDED_LIMIT_INFORMATION, JobObjectExtendedLimitInformation,
    SetInformationJobObject,
};
use windows::core::PCWSTR;

pub struct Job(HANDLE);

// A handle is a plain kernel reference, usable from any thread.
unsafe impl Send for Job {}
unsafe impl Sync for Job {}

impl Job {
    /// `None` if Windows refuses (the tree is then only stopped through the sidecar).
    pub fn around(process: RawHandle) -> Option<Self> {
        let process = HANDLE(process);
        // SAFETY: the job handle is owned by `Job` and closed once; `info` outlives the call.
        unsafe {
            let job = Self(CreateJobObjectW(None, PCWSTR::null()).ok()?);
            let mut info = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
            info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
            SetInformationJobObject(
                job.0,
                JobObjectExtendedLimitInformation,
                (&raw const info).cast(),
                size_of_val(&info) as u32,
            )
            .ok()?;
            AssignProcessToJobObject(job.0, process).ok()?;
            Some(job)
        }
    }
}

impl Drop for Job {
    fn drop(&mut self) {
        // SAFETY: the handle came from CreateJobObjectW and is closed only here.
        let _ = unsafe { CloseHandle(self.0) };
    }
}
