use super::PortError;

/// What to record: one app's audio (its whole process tree), everything the machine plays, a microphone (its
/// device id; `None` is Sound settings' default microphone), or one Chrome tab the Nexus extension sends (the id
/// Nexus gave its connection, RF-75).
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum AudioSource {
    Process(u32),
    System,
    Microphone(Option<String>),
    Tab(u64),
}

/// An audio device as Windows names it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Device {
    pub id: String,
    pub name: String,
}

/// An open capture. Not `Send`: OS audio objects stay on the thread that opened them.
pub trait AudioStream {
    /// Samples per second of the mono 16-bit samples `read` returns.
    fn sample_rate(&self) -> u32;
    /// Waits a short while (about 30 ms) and returns what was captured meanwhile, maybe nothing.
    fn read(&mut self) -> Result<Vec<i16>, PortError>;
}

/// Per-process, whole-machine and microphone capture (RF-28, RF-29). Called from the thread that reads the stream.
pub trait AudioCapture: Send + Sync {
    fn open(&self, source: AudioSource) -> Result<Box<dyn AudioStream>, PortError>;

    /// The device Windows uses by default now: its output (`microphone` false: what `AudioSource::System`
    /// records, following it by itself) or its default microphone (`AudioSource::Microphone(None)`,
    /// opened once). `None` where it can't tell, as in the fakes.
    fn default_device(&self, _microphone: bool) -> Option<Device> {
        None
    }
}
