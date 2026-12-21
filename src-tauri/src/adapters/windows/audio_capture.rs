//! `AudioCapture` with WASAPI: an app's process tree through process loopback (Windows 10
//! 2004+), everything the machine plays through the default output's loopback, and a microphone (the
//! default one, as Sound settings names it, unless one is chosen). Windows converts all of them to 16 kHz mono.

use std::collections::VecDeque;
use std::time::{Duration, Instant};

use serde::Serialize;
use wasapi::{
    AudioCaptureClient, AudioClient, DeviceEnumerator, Direction, Handle, Role, SampleType,
    StreamMode, WaveFormat,
};

use crate::ports::PortError;
use crate::ports::audio::{AudioCapture, AudioSource, AudioStream, Device};

const SAMPLE_RATE: u32 = 16_000;
/// One read: ~33 a second, so the meters (one level per read) move at a display's pace and a transient shows
/// at once; fewer would lag, more would only flood IPC. Events, not polling: the process loopback ignores the
/// requested buffer and keeps only ~30 ms, so a 100 ms poll lost two thirds of the audio.
const READ: Duration = Duration::from_millis(30);

pub struct WasapiCapture;

/// An active capture device, for the Meetings view's microphone choice.
#[derive(Debug, Clone, Serialize)]
pub struct Microphone {
    pub id: String,
    pub name: String,
    /// Windows' default microphone (Sound settings' "Default device", the one Meeting Transcriber picks), what
    /// `AudioSource::Microphone(None)` records.
    pub default: bool,
}

impl WasapiCapture {
    pub fn microphones() -> Result<Vec<Microphone>, PortError> {
        // Fails when this thread already joined COM, the usual case; a real failure fails the next call.
        let _ = wasapi::initialize_mta();
        let enumerator = DeviceEnumerator::new().map_err(failed)?;
        let default = enumerator
            .get_default_device_for_role(Direction::Capture, Role::Console)
            .and_then(|device| device.get_id())
            .ok();
        let devices = enumerator
            .get_device_collection(Direction::Capture)
            .map_err(failed)?;
        Ok((&devices)
            .into_iter()
            .filter_map(Result::ok)
            .filter_map(|device| {
                let id = device.get_id().ok()?;
                Some(Microphone {
                    name: device.get_friendlyname().unwrap_or_default(),
                    default: default.as_deref() == Some(id.as_str()),
                    id,
                })
            })
            .collect())
    }
}

impl AudioCapture for WasapiCapture {
    fn open(&self, source: AudioSource) -> Result<Box<dyn AudioStream>, PortError> {
        // COM stays initialized for the life of the recording thread.
        let _ = wasapi::initialize_mta();
        let mut client = match source {
            // The tree: the audio usually comes out of a child of the window's process.
            AudioSource::Process(pid) => AudioClient::new_application_loopback_client(pid, true),
            // The default output, followed when Windows changes it; capturing a render client is its loopback.
            AudioSource::System => AudioClient::new_default_device_client(Direction::Render),
            AudioSource::Microphone(id) => DeviceEnumerator::new()
                .and_then(|e| match id {
                    Some(id) => e.get_device(&id),
                    None => e.get_default_device_for_role(Direction::Capture, Role::Console),
                })
                .and_then(|device| device.get_iaudioclient()),
            // Chrome tabs come through the extension (`meetings::tabs`), never from Windows.
            AudioSource::Tab(_) => {
                return Err(PortError::Failed("a tab isn't a Windows source".into()));
            }
        }
        .map_err(failed)?;
        let format = WaveFormat::new(16, 16, SampleType::Int, SAMPLE_RATE as usize, 1, None);
        let mode = StreamMode::EventsShared {
            autoconvert: true,
            buffer_duration_hns: 0,
        };
        client
            .initialize_client(&format, Direction::Capture, mode, None)
            .map_err(failed)?;
        let event = client.set_get_eventhandle().map_err(failed)?;
        let capture = client.get_audiocaptureclient().map_err(failed)?;
        client.start_stream().map_err(failed)?;
        Ok(Box::new(WasapiStream {
            client,
            event,
            capture,
            bytes: VecDeque::new(),
        }))
    }

    fn default_device(&self, microphone: bool) -> Option<Device> {
        // As in `microphones`: a real COM failure fails the next call.
        let _ = wasapi::initialize_mta();
        let direction = if microphone {
            Direction::Capture
        } else {
            Direction::Render
        };
        super::audio_defaults::known(microphone, || {
            let device = DeviceEnumerator::new()
                .and_then(|e| e.get_default_device_for_role(direction, Role::Console))
                .ok()?;
            Some(Device {
                id: device.get_id().ok()?,
                name: device.get_friendlyname().unwrap_or_default(),
            })
        })
    }
}

struct WasapiStream {
    client: AudioClient,
    event: Handle,
    capture: AudioCaptureClient,
    bytes: VecDeque<u8>,
}

impl AudioStream for WasapiStream {
    fn sample_rate(&self) -> u32 {
        SAMPLE_RATE
    }

    fn read(&mut self) -> Result<Vec<i16>, PortError> {
        let start = Instant::now();
        loop {
            let left = READ.saturating_sub(start.elapsed());
            if left.is_zero() {
                break;
            }
            // A loopback gets no events while nothing plays: the read still ends on time (it waited up to 500 ms,
            // which froze the meters at two readings a second).
            let wait = u32::try_from(left.as_millis()).unwrap_or(u32::MAX).max(1);
            if self.event.wait_for_event(wait).is_err() {
                break;
            }
            while self.capture.get_next_packet_size().map_err(failed)? > Some(0) {
                self.capture
                    .read_from_device_to_deque(&mut self.bytes)
                    .map_err(failed)?;
            }
        }
        let (front, back) = self.bytes.as_slices();
        let bytes = [front, back].concat();
        self.bytes.clear();
        let (pairs, _) = bytes.as_chunks::<2>();
        Ok(pairs.iter().map(|&pair| i16::from_le_bytes(pair)).collect())
    }
}

impl Drop for WasapiStream {
    fn drop(&mut self) {
        // Dropping the stream: a device already gone has nothing left to stop.
        let _ = self.client.stop_stream();
    }
}

fn failed(e: wasapi::WasapiError) -> PortError {
    PortError::Failed(e.to_string())
}
