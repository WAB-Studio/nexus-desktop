use super::PortError;

/// What to record: one app's audio (its whole process tree), everything the machine plays, or a
/// microphone (its device id; `None` is the default communications microphone).
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum AudioSource {
    Process(u32),
    System,
    Microphone(Option<String>),
}

/// An open capture. Not `Send`: OS audio objects stay on the thread that opened them.
pub trait AudioStream {
    /// Samples per second of the mono 16-bit samples `read` returns.
    fn sample_rate(&self) -> u32;
    /// Waits a short while (about 100 ms) and returns what was captured meanwhile, maybe nothing.
    fn read(&mut self) -> Result<Vec<i16>, PortError>;
}

/// Per-process, whole-machine and microphone capture (RF-28, RF-29). Called from the thread that reads the stream.
pub trait AudioCapture: Send + Sync {
    fn open(&self, source: AudioSource) -> Result<Box<dyn AudioStream>, PortError>;
}
