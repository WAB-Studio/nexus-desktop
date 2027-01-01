//! RF-58: dictation runs on the GPU pack while it is on, on the CPU otherwise. Any GPU failure (no Vulkan GPU, an
//! old driver, a crash, a timeout) falls back to the CPU for the rest of the session and keeps its reason for
//! Settings: dictation never breaks for it.

use std::sync::{Arc, Mutex};

use crate::ports::PortError;
use crate::ports::speech::{Heard, Listener, SpeechToText};

pub struct Engine {
    cpu: Arc<dyn Listener>,
    gpu: Mutex<Option<Arc<dyn SpeechToText>>>,
    failure: Mutex<Option<String>>,
}

impl Engine {
    pub fn new(cpu: Arc<dyn Listener>) -> Self {
        Self {
            cpu,
            gpu: Mutex::default(),
            failure: Mutex::default(),
        }
    }

    /// `None` turns the GPU off. Either way an earlier failure is forgotten, so turning it on again retries.
    pub fn set_gpu(&self, gpu: Option<Arc<dyn SpeechToText>>) {
        *self.gpu.lock().unwrap() = gpu;
        self.failure.lock().unwrap().take();
    }

    /// The GPU is on and hasn't failed.
    pub fn on_gpu(&self) -> bool {
        self.gpu().is_some()
    }

    pub fn failure(&self) -> Option<String> {
        self.failure.lock().unwrap().clone()
    }

    fn gpu(&self) -> Option<Arc<dyn SpeechToText>> {
        self.gpu.lock().unwrap().clone()
    }

    fn fail(&self, error: PortError) {
        log::warn!("dictation: the GPU failed, back to the CPU: {error}");
        *self.failure.lock().unwrap() = Some(error.to_string());
        // Dropping it stops its server.
        self.gpu.lock().unwrap().take();
    }

    fn run<T>(
        &self,
        task: impl Fn(&dyn SpeechToText) -> Result<T, PortError>,
    ) -> Result<T, PortError> {
        if let Some(gpu) = self.gpu() {
            match task(&*gpu) {
                Ok(result) => return Ok(result),
                Err(error) => self.fail(error),
            }
        }
        task(&*self.cpu)
    }
}

impl SpeechToText for Engine {
    fn prepare(&self) -> Result<(), PortError> {
        self.run(|engine| engine.prepare())
    }

    fn transcribe(&self, samples: &[f32], languages: &[&str]) -> Result<String, PortError> {
        self.run(|engine| engine.transcribe(samples, languages))
    }
}

/// Always on the CPU: how sure the pack's server is of a word was never measured, and what a learner is told rests on it.
impl Listener for Engine {
    fn words(
        &self,
        samples: &[f32],
        language: &str,
        prompt: Option<&str>,
        progress: &dyn Fn(u8),
    ) -> Result<Heard, PortError> {
        self.cpu.words(samples, language, prompt, progress)
    }
}

#[cfg(test)]
mod tests {
    use std::path::PathBuf;

    use super::*;
    use crate::adapters::whisper::server::ServerStt;

    struct FakeCpu;

    impl SpeechToText for FakeCpu {
        fn prepare(&self) -> Result<(), PortError> {
            Ok(())
        }

        fn transcribe(&self, _: &[f32], _: &[&str]) -> Result<String, PortError> {
            Ok("hola".into())
        }
    }

    impl Listener for FakeCpu {
        fn words(
            &self,
            _: &[f32],
            _: &str,
            _: Option<&str>,
            _: &dyn Fn(u8),
        ) -> Result<Heard, PortError> {
            unreachable!("only a dictation here")
        }
    }

    /// RF-58: a GPU server that can't start doesn't break dictation: the CPU transcribes and Settings gets why.
    #[test]
    fn a_gpu_server_that_does_not_start_falls_back_to_the_cpu() {
        let missing = std::env::temp_dir().join("nexus-no-pack");
        let gpu = ServerStt::new(
            missing.join("whisper-server.exe"),
            PathBuf::from("model.bin"),
            Arc::default(),
        );
        let engine = Engine::new(Arc::new(FakeCpu));
        engine.set_gpu(Some(Arc::new(gpu)));

        let text = engine.transcribe(&[0.0; 16_000], &["es", "en"]);

        assert_eq!(text.unwrap(), "hola");
        assert!(!engine.on_gpu());
        assert!(
            engine
                .failure()
                .is_some_and(|why| why.contains("did not start"))
        );
    }
}
