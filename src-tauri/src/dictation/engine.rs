//! RF-58: what studyAid hears runs on the GPU pack while it is on, on the CPU otherwise. Any GPU failure (no Vulkan GPU, an
//! old driver, a crash, a timeout) falls back to the CPU for the rest of the session and keeps its reason for
//! Settings: nothing said is lost for it.

use std::sync::{Arc, Mutex};

use crate::ports::PortError;
use crate::ports::speech::{Heard, Hearing, Listener};

pub struct Engine {
    cpu: Arc<dyn Listener>,
    gpu: Mutex<Option<Arc<dyn Listener>>>,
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
    pub fn set_gpu(&self, gpu: Option<Arc<dyn Listener>>) {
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

    fn gpu(&self) -> Option<Arc<dyn Listener>> {
        self.gpu.lock().unwrap().clone()
    }

    fn fail(&self, error: PortError) {
        log::warn!("dictation: the GPU failed, back to the CPU: {error}");
        *self.failure.lock().unwrap() = Some(error.to_string());
        // Dropping it stops its server.
        self.gpu.lock().unwrap().take();
    }

    fn run<T>(&self, task: impl Fn(&dyn Listener) -> Result<T, PortError>) -> Result<T, PortError> {
        if let Some(gpu) = self.gpu() {
            match task(&*gpu) {
                Ok(result) => return Ok(result),
                Err(error) => self.fail(error),
            }
        }
        task(&*self.cpu)
    }
}

impl Listener for Engine {
    fn hearing(&self) -> Option<Hearing> {
        let gpu = self.gpu().and_then(|gpu| gpu.hearing());
        gpu.or_else(|| self.cpu.hearing())
    }

    fn prepare(&self) -> Result<(), PortError> {
        self.run(|engine| engine.prepare())
    }

    fn words(
        &self,
        samples: &[f32],
        language: &str,
        prompt: Option<&str>,
    ) -> Result<Heard, PortError> {
        self.run(|engine| engine.words(samples, language, prompt))
    }
}

#[cfg(test)]
mod tests {
    use std::path::PathBuf;

    use super::*;
    use crate::adapters::whisper::server::ServerStt;

    struct FakeCpu;

    impl Listener for FakeCpu {
        fn hearing(&self) -> Option<Hearing> {
            let model = "small";
            Some(Hearing { model, card: false })
        }

        fn prepare(&self) -> Result<(), PortError> {
            Ok(())
        }

        fn words(&self, _: &[f32], _: &str, _: Option<&str>) -> Result<Heard, PortError> {
            Ok(Heard {
                model: "small",
                words: Vec::new(),
                pauses: 0,
                speech: None,
            })
        }
    }

    /// RF-58: a GPU server that can't start loses nothing: the CPU hears it and Settings gets why.
    #[test]
    fn a_gpu_server_that_does_not_start_falls_back_to_the_cpu() {
        let missing = std::env::temp_dir().join("nexus-no-pack");
        let gpu = ServerStt::new(
            missing.join("whisper-server.exe"),
            PathBuf::from("ggml-large-v3-turbo-q8_0.bin"),
            Arc::default(),
        );
        let engine = Engine::new(Arc::new(FakeCpu));
        engine.set_gpu(Some(Arc::new(gpu)));

        assert!(engine.hearing().is_some_and(|with| with.card));

        // Over silence nothing is asked of a model.
        let hum: Vec<f32> = (0..32_000)
            .map(|at| (at as f32 * 0.09).sin() * if at < 16_000 { 0.0 } else { 0.3 })
            .collect();
        let heard = engine.words(&hum, "es-ES", None);

        assert_eq!(heard.unwrap().model, "small");
        assert!(engine.hearing().is_some_and(|with| !with.card));
        assert!(!engine.on_gpu());
        assert!(
            engine
                .failure()
                .is_some_and(|why| why.contains("did not start"))
        );
    }
}
