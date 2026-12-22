//! A voice in ONNX Runtime.

use std::path::{Path, PathBuf};
use std::sync::OnceLock;
use std::thread;

use ort::environment::Environment;
use ort::ep;
use ort::session::Session;
use ort::value::Tensor;

use super::voices::Voice;
use crate::ports::PortError;

/// More don't make a sentence faster.
const THREADS: usize = 4;

pub struct Engine {
    pub file: PathBuf,
    session: Session,
}

impl Engine {
    pub fn load(library: &Path, file: &Path) -> Result<Self, PortError> {
        let threads = thread::available_parallelism().map_or(THREADS, |n| n.get().min(THREADS));
        // Its arena and memory pattern keep up to 300 MB for a few milliseconds less.
        let session = Session::builder(environment(library)?)
            .and_then(|builder| {
                Ok(builder
                    .with_execution_providers([ep::CPU::default()
                        .with_arena_allocator(false)
                        .build()])?
                    .with_memory_pattern(false)?
                    .with_intra_threads(threads)?
                    .commit_from_file(file)?)
            })
            .map_err(failed)?;
        Ok(Self {
            file: file.to_path_buf(),
            session,
        })
    }

    /// One sentence, as the voice gives it.
    pub fn say(&mut self, voice: &Voice, ids: &[i64]) -> Result<Vec<f32>, PortError> {
        let mut run = || -> ort::Result<Vec<f32>> {
            let mut inputs = ort::inputs![
                "input" => Tensor::from_array(([1, ids.len()], ids.to_vec()))?,
                "input_lengths" => Tensor::from_array(([1], vec![ids.len() as i64]))?,
                "scales" => Tensor::from_array(([3], voice.scales.to_vec()))?,
            ];
            if let Some(speaker) = voice.speaker {
                let speaker = Tensor::from_array(([1], vec![speaker]))?;
                inputs.push(("sid".into(), speaker.into()));
            }
            let outputs = self.session.run(inputs)?;
            let (_, samples) = outputs[0].try_extract_tensor::<f32>()?;
            Ok(samples.to_vec())
        };
        run().map_err(failed)
    }
}

/// ONNX Runtime, once for the whole process, by its full path: Windows has an older one of the same name.
fn environment(library: &Path) -> Result<&'static Environment, PortError> {
    static ENVIRONMENT: OnceLock<Result<Environment, String>> = OnceLock::new();
    ENVIRONMENT
        .get_or_init(|| {
            let builder = ort::init_from(library).map_err(|e| e.to_string())?;
            // Microsoft's build tells Windows how it is used.
            let builder = builder.with_name("nexus").with_telemetry(false);
            builder.build().map_err(|e| e.to_string())
        })
        .as_ref()
        .map_err(|e| PortError::Failed(format!("ONNX Runtime: {e}")))
}

fn failed(e: ort::Error) -> PortError {
    PortError::Failed(format!("ONNX Runtime: {e}"))
}
