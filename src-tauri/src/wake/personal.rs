//! Learning the person's voice (RF-55): their clips go to the encrypted store and, every `RETRAIN_EVERY` new
//! ones, a verifier is trained again on a background thread. The detector reads the latest one.

use std::path::PathBuf;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, Mutex, PoisonError, RwLock};
use std::thread::{self, JoinHandle};

use super::detector::{OnnxDetector, THRESHOLD_VERIFIED};
use super::verifier::Verifier;
use crate::ports::PortError;
use crate::ports::wake::{Label, Source, WakeExamples};

/// New clips (takes, kept or cancelled detections) between two trainings.
pub const RETRAIN_EVERY: u32 = 20;
/// Each clip is 2 s at 16 kHz; a longer take keeps its loudest 2 s (a room take is cut into pieces).
pub const CLIP: usize = 32_000;
/// At most this many negative windows per training, so it stays a few seconds.
const MAX_NEGATIVE_WINDOWS: usize = 4_000;
/// Noisy copies of each positive take; with clean takes alone a simulated verifier kept 14% of noisy words,
/// with these 32%.
const NOISY_COPIES: usize = 3;

pub type SharedVerifier = Arc<RwLock<Option<Verifier>>>;

/// The generic pipeline's 16x96 windows of a clip, each with the generic model's score.
pub trait Featurizer: Send + Sync {
    fn windows(&self, clip: &[i16]) -> Result<Vec<(Vec<f32>, f32)>, PortError>;
}

pub struct Personal {
    store: Arc<dyn WakeExamples>,
    featurizer: Arc<dyn Featurizer>,
    pub verifier: SharedVerifier,
    added: AtomicU32,
    training: Mutex<()>,
}

impl Personal {
    pub fn new(store: Arc<dyn WakeExamples>, featurizer: Arc<dyn Featurizer>) -> Self {
        let saved = store
            .verifier()
            .ok()
            .flatten()
            .and_then(|b| Verifier::from_bytes(&b));
        Self {
            store,
            featurizer,
            verifier: Arc::new(RwLock::new(saved)),
            added: AtomicU32::new(0),
            training: Mutex::new(()),
        }
    }

    pub fn store(&self) -> &dyn WakeExamples {
        self.store.as_ref()
    }

    /// Keeps one take or detection; the handle of the training it started, if this was the `RETRAIN_EVERY`th.
    pub fn add(
        self: &Arc<Self>,
        label: Label,
        source: Source,
        pcm: &[i16],
    ) -> Result<Option<JoinHandle<()>>, PortError> {
        self.keep(label, source, pcm)?;
        if self.added.fetch_add(1, Ordering::Relaxed) + 1 < RETRAIN_EVERY {
            return Ok(None);
        }
        self.added.store(0, Ordering::Relaxed);
        Ok(Some(self.retrain_in_background()))
    }

    /// Stores a clip without counting it towards a training (an import trains once at the end).
    pub fn keep(&self, label: Label, source: Source, pcm: &[i16]) -> Result<(), PortError> {
        for piece in pieces(label, pcm) {
            self.store.add(label, source, piece)?;
        }
        Ok(())
    }

    pub fn retrain_in_background(self: &Arc<Self>) -> JoinHandle<()> {
        let me = self.clone();
        thread::spawn(move || {
            if let Err(e) = me.retrain() {
                log::warn!("wake verifier not trained: {e}");
            }
        })
    }

    /// Trains on every clip kept; `false` while there are too few. One training at a time.
    pub fn retrain(&self) -> Result<bool, PortError> {
        let _one = self.training.lock().unwrap_or_else(PoisonError::into_inner);
        let clips = self.store.all()?;
        let room: Vec<i16> = clips
            .iter()
            .filter(|(l, _)| *l == Label::Room)
            .flat_map(|(_, p)| p.iter().copied())
            .collect();
        let mut noise = Lcg(0x5eed);
        let (mut pos, mut neg, mut accepted, mut pos_clips, mut neg_clips) =
            (Vec::new(), Vec::new(), Vec::new(), 0, 0);
        for (label, pcm) in &clips {
            match label {
                // The window the generic model liked best is where the word is. Takes are recorded quiet, so each
                // also trains in `NOISY_COPIES` mixes with the person's room: the word must pass in the noise too.
                Label::Pos => {
                    let copies = (0..NOISY_COPIES)
                        .filter(|_| !room.is_empty())
                        .map(|_| mix(pcm, &room, &mut noise));
                    for clip in std::iter::once(pcm.clone()).chain(copies) {
                        if let Some((best, _)) = self
                            .featurizer
                            .windows(&clip)?
                            .into_iter()
                            .max_by(|a, b| a.1.total_cmp(&b.1))
                        {
                            pos.push(best);
                        }
                    }
                    pos_clips += 1;
                }
                // Windows the generic model shortlists when a verifier exists are the false hits to learn first: all stay.
                Label::Neg | Label::Room => {
                    for (window, score) in self.featurizer.windows(pcm)? {
                        if score >= THRESHOLD_VERIFIED {
                            accepted.push(window)
                        } else {
                            neg.push(window)
                        }
                    }
                    neg_clips += 1;
                }
            }
        }
        let room_for = MAX_NEGATIVE_WINDOWS.saturating_sub(accepted.len()).max(1);
        if neg.len() > room_for {
            let step = neg.len().div_ceil(room_for);
            neg = neg.into_iter().step_by(step).collect();
        }
        neg.extend(accepted);
        let Some(verifier) = Verifier::train(&pos, &neg, pos_clips, neg_clips) else {
            return Ok(false);
        };
        self.store
            .save_verifier(&verifier.to_bytes(), pos_clips + neg_clips)?;
        log::info!("wake verifier trained on {pos_clips} positive and {neg_clips} negative clips");
        *self
            .verifier
            .write()
            .unwrap_or_else(PoisonError::into_inner) = Some(verifier);
        Ok(true)
    }

    /// "Forget my voice".
    pub fn forget(&self) -> Result<(), PortError> {
        self.store.forget()?;
        self.added.store(0, Ordering::Relaxed);
        *self
            .verifier
            .write()
            .unwrap_or_else(PoisonError::into_inner) = None;
        Ok(())
    }
}

/// What is stored of a take: room audio in 2 s pieces; anything else its loudest 2 s.
fn pieces(label: Label, pcm: &[i16]) -> Vec<&[i16]> {
    if label == Label::Room {
        return pcm.chunks(CLIP).filter(|c| c.len() >= CLIP / 2).collect();
    }
    if pcm.len() <= CLIP {
        return vec![pcm];
    }
    let energy = |c: &[i16]| c.iter().map(|&s| f64::from(s).powi(2)).sum::<f64>();
    let start = (0..=pcm.len() - CLIP)
        .step_by(1_600)
        .max_by(|&a, &b| energy(&pcm[a..a + CLIP]).total_cmp(&energy(&pcm[b..b + CLIP])))
        .unwrap_or(0);
    vec![&pcm[start..start + CLIP]]
}

/// `clip` with a random stretch of the room at 0 to 20 dB SNR.
fn mix(clip: &[i16], room: &[i16], rng: &mut Lcg) -> Vec<i16> {
    let start = (rng.next() * room.len().saturating_sub(clip.len()) as f32) as usize;
    let noise: Vec<f32> = (0..clip.len())
        .map(|i| f32::from(room[(start + i) % room.len()]))
        .collect();
    let power = |x: &mut dyn Iterator<Item = f32>| {
        x.map(|v| v * v).sum::<f32>() / clip.len().max(1) as f32 + 1e-3
    };
    let (signal, noisy) = (
        power(&mut clip.iter().map(|&s| f32::from(s))),
        power(&mut noise.iter().copied()),
    );
    let gain = (signal / (noisy * 10f32.powf(rng.next() * 20.0 / 10.0))).sqrt();
    clip.iter()
        .zip(&noise)
        .map(|(&s, n)| (f32::from(s) + n * gain).clamp(-32_768.0, 32_767.0) as i16)
        .collect()
}

/// Repeatable noise for the mixes: no randomness crate for one use.
struct Lcg(u32);

impl Lcg {
    /// In [0, 1).
    fn next(&mut self) -> f32 {
        self.0 = self.0.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
        (self.0 >> 8) as f32 / (1u32 << 24) as f32
    }
}

/// The real pipeline, loaded on first use: training runs rarely, and the listener keeps its own detector.
pub struct ModelFeaturizer {
    dir: PathBuf,
    detector: Mutex<Option<OnnxDetector>>,
}

impl ModelFeaturizer {
    pub fn new(dir: PathBuf) -> Self {
        Self {
            dir,
            detector: Mutex::new(None),
        }
    }
}

impl Featurizer for ModelFeaturizer {
    fn windows(&self, clip: &[i16]) -> Result<Vec<(Vec<f32>, f32)>, PortError> {
        let mut detector = self.detector.lock().unwrap_or_else(PoisonError::into_inner);
        if detector.is_none() {
            *detector =
                Some(OnnxDetector::load(&self.dir).map_err(|e| PortError::Failed(e.to_string()))?);
        }
        let detector = detector.as_mut().expect("loaded just above");
        detector
            .windows(clip)
            .map_err(|e| PortError::Failed(e.to_string()))
    }
}

#[cfg(test)]
mod tests {
    use std::collections::HashMap;

    use super::*;
    use crate::ports::wake::Counts;
    use crate::wake::verifier::tests::cloud;

    #[derive(Default)]
    struct FakeStore {
        clips: Mutex<Vec<(Label, Source, Vec<i16>)>>,
        weights: Mutex<Option<Vec<u8>>>,
    }

    impl WakeExamples for FakeStore {
        fn add(&self, label: Label, source: Source, pcm: &[i16]) -> Result<(), PortError> {
            self.clips
                .lock()
                .unwrap()
                .push((label, source, pcm.to_vec()));
            Ok(())
        }
        fn all(&self) -> Result<Vec<(Label, Vec<i16>)>, PortError> {
            Ok(self
                .clips
                .lock()
                .unwrap()
                .iter()
                .map(|(l, _, p)| (*l, p.clone()))
                .collect())
        }
        fn counts(&self, sources: &[Source]) -> Result<Counts, PortError> {
            let mut c = Counts::default();
            for (l, _, _) in self
                .clips
                .lock()
                .unwrap()
                .iter()
                .filter(|(_, s, _)| sources.contains(s))
            {
                match l {
                    Label::Pos => c.pos += 1,
                    Label::Neg => c.neg += 1,
                    Label::Room => c.room += 1,
                }
            }
            Ok(c)
        }
        fn verifier(&self) -> Result<Option<Vec<u8>>, PortError> {
            Ok(self.weights.lock().unwrap().clone())
        }
        fn save_verifier(&self, weights: &[u8], _: usize) -> Result<(), PortError> {
            *self.weights.lock().unwrap() = Some(weights.to_vec());
            Ok(())
        }
        fn forget(&self) -> Result<(), PortError> {
            self.clips.lock().unwrap().clear();
            *self.weights.lock().unwrap() = None;
            Ok(())
        }
    }

    /// A clip's first sample says which synthetic cloud its windows come from: 1 the person's word, else not.
    struct FakeFeaturizer(HashMap<bool, Vec<Vec<f32>>>);

    impl Featurizer for FakeFeaturizer {
        fn windows(&self, clip: &[i16]) -> Result<Vec<(Vec<f32>, f32)>, PortError> {
            let cloud = &self.0[&(clip[0] == 1)];
            let i = clip[1] as usize % cloud.len();
            Ok(vec![(cloud[i].clone(), 0.9)])
        }
    }

    #[test]
    fn training_takes_land_in_the_store_and_the_twentieth_retrains() {
        let store = Arc::new(FakeStore::default());
        let featurizer = FakeFeaturizer(HashMap::from([
            (true, cloud(1.0, 40, 1)),
            (false, cloud(-1.0, 40, 2)),
        ]));
        let personal = Arc::new(Personal::new(store.clone(), Arc::new(featurizer)));
        let mut started = None;
        for i in 0..RETRAIN_EVERY as i16 {
            let (label, first) = if i % 2 == 0 {
                (Label::Pos, 1)
            } else {
                (Label::Neg, 0)
            };
            let handle = personal
                .add(label, Source::Training, &[first, i, 0, 0])
                .unwrap();
            assert_eq!(handle.is_some(), i == RETRAIN_EVERY as i16 - 1, "take {i}");
            started = handle.or(started);
        }
        assert_eq!(
            store.counts(&[Source::Training]).unwrap(),
            Counts {
                pos: 10,
                neg: 10,
                room: 0
            }
        );
        started.expect("the 20th take retrains").join().unwrap();
        assert!(personal.verifier.read().unwrap().is_some());
        assert!(store.weights.lock().unwrap().is_some());
    }

    #[test]
    fn a_room_take_is_cut_into_two_second_pieces() {
        assert_eq!(pieces(Label::Room, &vec![0; CLIP * 15]).len(), 15);
        assert_eq!(pieces(Label::Pos, &vec![0; CLIP + 8_000])[0].len(), CLIP);
    }
}
