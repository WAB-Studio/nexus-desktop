//! "Hey Nexus" on the microphone's samples (RF-56): openWakeWord's streaming pipeline (melspectrogram, speech
//! embedding, then our classifier), as `openwakeword.utils.AudioFeatures` runs it, so the model scores here what
//! it scored in training.

use std::collections::VecDeque;
use std::path::Path;
use std::sync::{Arc, PoisonError};

use tract_onnx::prelude::*;

use super::personal::{CLIP, SharedVerifier};
use super::verifier::PASS;

/// The generic model alone: its score must stay over THRESHOLD for PATIENCE steps in a row. Picked in training
/// (E:/hey-nexus-train, m13) on half of openWakeWord's 11 h validation set: about 1.5 false accepts an hour.
const THRESHOLD: f32 = 0.9999;
const PATIENCE: u32 = 3;
/// With the person's verifier (RF-55) the generic model only shortlists: one step over this is enough, and the
/// verifier decides.
pub const THRESHOLD_VERIFIED: f32 = 0.5;
/// openWakeWord's step: 80 ms at 16 kHz, one embedding each.
const CHUNK: usize = 1280;
/// Each step's melspectrogram covers the new chunk plus 3 hops of the one before: 8 frames.
const MEL_INPUT: usize = CHUNK + 160 * 3;
const MEL_BINS: usize = 32;
/// The embedding model's window: 76 melspectrogram frames (about 775 ms).
const MEL_WINDOW: usize = 76;
const EMBEDDING: usize = 96;
/// The classifier's window: 16 embeddings (1.28 s).
const FEATURES: usize = 16;
/// Steps ignored after a (re)start, 2 s: the buffers still hold the start-up filler, which can score high.
const WARMUP: u32 = 25;
/// Steps after a hit when another isn't counted, about 1.5 s: one "Hey Nexus" scores high on several steps.
const REFRACTORY: u32 = 19;

/// Takes 16 kHz mono samples and says when the wake word was heard. A trait so tests can use a fake.
pub trait WakeDetector {
    /// The score of a detection among `samples`, if there was one.
    fn push(&mut self, samples: &[i16]) -> Option<f32>;
    /// Forgets the audio so far, as for a microphone just opened.
    fn reset(&mut self);
    /// The last 2 s heard, to learn from a detection (RF-55).
    fn clip(&self) -> Vec<i16> {
        Vec::new()
    }
}

type Plan = Arc<TypedRunnableModel>;

pub struct OnnxDetector {
    mel: Plan,
    embedding: Plan,
    classifier: Plan,
    audio: VecDeque<i16>,
    /// Samples since the last step.
    pending: usize,
    mel_frames: VecDeque<[f32; MEL_BINS]>,
    features: VecDeque<Vec<f32>>,
    steps: u32,
    quiet_until: u32,
    /// Steps in a row over the threshold.
    run: u32,
    /// The last 2 s of samples.
    recent: VecDeque<i16>,
    /// The person's verifier (RF-55), when one has been trained.
    verifier: Option<SharedVerifier>,
}

impl OnnxDetector {
    /// `dir` has `melspectrogram.onnx`, `embedding_model.onnx` and `hey_nexus.onnx`.
    pub fn load(dir: &Path) -> TractResult<Self> {
        let mut detector = Self {
            mel: plan(&dir.join("melspectrogram.onnx"), &[1, MEL_INPUT])?,
            embedding: plan(
                &dir.join("embedding_model.onnx"),
                &[1, MEL_WINDOW, MEL_BINS, 1],
            )?,
            classifier: plan(&dir.join("hey_nexus.onnx"), &[1, FEATURES, EMBEDDING])?,
            audio: VecDeque::with_capacity(MEL_INPUT + CHUNK),
            pending: 0,
            mel_frames: VecDeque::with_capacity(MEL_WINDOW + 8),
            features: VecDeque::with_capacity(FEATURES + 1),
            steps: 0,
            quiet_until: 0,
            run: 0,
            recent: VecDeque::with_capacity(CLIP + 1),
            verifier: None,
        };
        detector.reset();
        Ok(detector)
    }

    pub fn with_verifier(mut self, verifier: SharedVerifier) -> Self {
        self.verifier = Some(verifier);
        self
    }

    /// Every classifier window of `clip` (after 1 s of silence, as a clip starts mid-sound) with its score: what
    /// the personal verifier is trained on. Leaves the detector reset.
    pub fn windows(&mut self, clip: &[i16]) -> TractResult<Vec<(Vec<f32>, f32)>> {
        self.reset();
        let mut out = Vec::new();
        let padded = std::iter::repeat_n(0, 16_000)
            .chain(clip.iter().copied())
            .chain(std::iter::repeat_n(0, 8_000));
        for (i, sample) in padded.enumerate() {
            self.audio.push_back(sample);
            if self.audio.len() > MEL_INPUT {
                self.audio.pop_front();
            }
            if (i + 1) % CHUNK == 0
                && let Some(window) = self.score()?
            {
                out.push(window);
            }
        }
        self.reset();
        Ok(out)
    }

    /// The personal verifier's verdict on `window`, or `None` while there is no verifier yet.
    fn verified(&self, window: &[f32]) -> Option<bool> {
        let shared = self
            .verifier
            .as_ref()?
            .read()
            .unwrap_or_else(PoisonError::into_inner);
        shared.as_ref().map(|v| v.probability(window) >= PASS)
    }

    fn step(&mut self) -> Option<f32> {
        self.steps += 1;
        let scored = self.score();
        let has_verifier = self.verifier.as_ref().is_some_and(|shared| {
            shared
                .read()
                .unwrap_or_else(PoisonError::into_inner)
                .is_some()
        });
        let (threshold, patience) = if has_verifier {
            (THRESHOLD_VERIFIED, 1)
        } else {
            (THRESHOLD, PATIENCE)
        };
        self.run = match &scored {
            Ok(Some((_, score))) if *score >= threshold => self.run + 1,
            _ => 0,
        };
        match scored {
            Ok(Some((window, score)))
                if self.run >= patience
                    && self.steps >= WARMUP
                    && self.steps >= self.quiet_until
                    && self.verified(&window) != Some(false) =>
            {
                self.quiet_until = self.steps + REFRACTORY;
                Some(score)
            }
            Ok(_) => None,
            Err(e) => {
                log::warn!("wake word model failed: {e}");
                None
            }
        }
    }

    /// The current classifier window and its score, once there are enough embeddings.
    fn score(&mut self) -> TractResult<Option<(Vec<f32>, f32)>> {
        if self.audio.len() < MEL_INPUT {
            return Ok(None);
        }
        // Raw 16-bit values as floats, not scaled to [-1, 1]: what the melspectrogram model was made for.
        let audio: Vec<f32> = self.audio.iter().map(|&s| f32::from(s)).collect();
        let mel = run(&self.mel, &[1, MEL_INPUT], audio)?;
        for frame in mel.as_chunks::<MEL_BINS>().0 {
            // openWakeWord's transform, which brings the ONNX melspectrogram close to Google's original.
            self.mel_frames
                .push_back(std::array::from_fn(|i| frame[i] / 10.0 + 2.0));
        }
        while self.mel_frames.len() > MEL_WINDOW {
            self.mel_frames.pop_front();
        }
        let window = self.mel_frames.iter().flatten().copied().collect();
        let embedding = run(&self.embedding, &[1, MEL_WINDOW, MEL_BINS, 1], window)?;
        self.features.push_back(embedding);
        if self.features.len() > FEATURES {
            self.features.pop_front();
        }
        if self.features.len() < FEATURES {
            return Ok(None);
        }
        let features: Vec<f32> = self.features.iter().flatten().copied().collect();
        let score = run(
            &self.classifier,
            &[1, FEATURES, EMBEDDING],
            features.clone(),
        )?;
        Ok(score.first().map(|&s| (features, s)))
    }
}

impl WakeDetector for OnnxDetector {
    fn push(&mut self, samples: &[i16]) -> Option<f32> {
        let mut heard = None;
        for &sample in samples {
            self.recent.push_back(sample);
            if self.recent.len() > CLIP {
                self.recent.pop_front();
            }
            self.audio.push_back(sample);
            if self.audio.len() > MEL_INPUT {
                self.audio.pop_front();
            }
            self.pending += 1;
            if self.pending == CHUNK {
                self.pending = 0;
                heard = self.step().or(heard);
            }
        }
        heard
    }

    fn reset(&mut self) {
        self.audio.clear();
        self.pending = 0;
        // openWakeWord starts its melspectrogram buffer as ones.
        self.mel_frames = std::iter::repeat_n([1.0; MEL_BINS], MEL_WINDOW).collect();
        self.features.clear();
        self.steps = 0;
        self.quiet_until = 0;
        self.run = 0;
        self.recent.clear();
    }

    fn clip(&self) -> Vec<i16> {
        self.recent.iter().copied().collect()
    }
}

fn plan(path: &Path, shape: &[usize]) -> TractResult<Plan> {
    // Named without quotes: the log redacts long quoted text, which turned the full path into "[text]".
    if !path.is_file() {
        return Err(TractError::msg(format!(
            "missing model file {}",
            path.display()
        )));
    }
    tract_onnx::onnx()
        .model_for_path(path)
        .map_err(|e| e.context(format!("can't read model file {}", path.display())))?
        .with_input_fact(0, f32::fact(shape).into())?
        .into_optimized()?
        .into_runnable()
}

fn run(plan: &Plan, shape: &[usize], input: Vec<f32>) -> TractResult<Vec<f32>> {
    let input = Tensor::from_shape(shape, &input)?;
    let output = plan.run(tvec!(input.into()))?;
    Ok(output[0]
        .to_plain_array_view::<f32>()?
        .iter()
        .copied()
        .collect())
}
