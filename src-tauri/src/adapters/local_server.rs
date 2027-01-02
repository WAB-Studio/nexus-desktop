//! An engine that runs as a program of its own (Whisper's and Qwen's servers): a child process that answers HTTP on
//! 127.0.0.1 and a random port, and dies with this value or with Nexus.

use std::net::TcpListener;
use std::process::{Child, Command, Stdio};
use std::thread;
use std::time::{Duration, Instant};

use super::wait;
use crate::ports::PortError;

/// One `/health` call: a server that takes the connection and never answers must not hold the start forever.
const HEALTH: Duration = Duration::from_secs(2);

pub struct LocalServer {
    child: Child,
    name: &'static str,
    url: String,
    #[cfg(windows)]
    _job: Option<crate::adapters::windows::job::Job>,
}

impl Drop for LocalServer {
    fn drop(&mut self) {
        // It may have exited already, and its Job Object ends it with Nexus anyway.
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

impl LocalServer {
    /// Starts `command`, which gets its address here; `name` is for the errors. Its stderr is piped: whoever starts it
    /// reads it to the end, or it blocks once the pipe fills.
    pub fn start(name: &'static str, mut command: Command) -> Result<Self, PortError> {
        let port = TcpListener::bind("127.0.0.1:0")
            .and_then(|listener| listener.local_addr())
            .map_err(|e| PortError::Unavailable(e.to_string()))?
            .port();
        command
            .args(["--host", "127.0.0.1", "--port", &port.to_string()])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::piped());
        #[cfg(windows)]
        std::os::windows::process::CommandExt::creation_flags(&mut command, 0x0800_0000); // CREATE_NO_WINDOW
        let child = command
            .spawn()
            .map_err(|e| PortError::Unavailable(format!("{name} did not start: {e}")))?;
        #[cfg(windows)]
        let job = crate::adapters::windows::job::Job::around(
            std::os::windows::io::AsRawHandle::as_raw_handle(&child),
        );
        Ok(Self {
            child,
            name,
            url: format!("http://127.0.0.1:{port}"),
            #[cfg(windows)]
            _job: job,
        })
    }

    pub fn url(&self, path: &str) -> String {
        format!("{}{path}", self.url)
    }

    pub fn stderr(&mut self) -> std::process::ChildStderr {
        self.child.stderr.take().expect("piped stderr, read once")
    }

    pub fn running(&mut self) -> bool {
        matches!(self.child.try_wait(), Ok(None))
    }

    /// Until `/health` answers; fails if the process exits or it takes over `limit`.
    pub fn wait_ready(&mut self, limit: Duration) -> Result<(), PortError> {
        let started = Instant::now();
        while started.elapsed() < limit {
            if let Ok(Some(status)) = self.child.try_wait() {
                return Err(PortError::Unavailable(format!(
                    "{} exited ({status})",
                    self.name
                )));
            }
            let ready = wait(async {
                reqwest::Client::new()
                    .get(self.url("/health"))
                    .timeout(HEALTH)
                    .send()
                    .await
                    .is_ok_and(|r| r.status().is_success())
            });
            if ready {
                return Ok(());
            }
            thread::sleep(Duration::from_millis(100));
        }
        Err(PortError::Unavailable(format!(
            "{} did not start in time",
            self.name
        )))
    }
}

#[cfg(test)]
mod tests {
    use std::process::Command;
    use std::time::Duration;

    use super::LocalServer;

    /// As a command that isn't async does (RF-35): it used to panic, which closes the installed Nexus.
    #[test]
    fn a_server_is_waited_for_on_a_thread_of_the_runtime() {
        let script = std::env::temp_dir().join("nexus-local-server.cjs");
        let serve = r#"require("node:http").createServer((_, answer) => answer.end()).listen(process.argv.at(-1), "127.0.0.1");"#;
        std::fs::write(&script, serve).unwrap();
        let mut command = Command::new("node");
        command.arg(&script);
        let mut server = LocalServer::start("node", command).unwrap();
        let ready =
            tauri::async_runtime::spawn(async move { server.wait_ready(Duration::from_secs(20)) });
        tauri::async_runtime::block_on(ready).unwrap().unwrap();
    }
}
