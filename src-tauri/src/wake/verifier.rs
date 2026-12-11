//! The personal verifier (RF-55), as openWakeWord's custom verifier: a logistic regression on the 16x96 window
//! the generic model scored, trained on the person's own clips. A detection counts only if it also passes this.

/// Inputs: one classifier window, 16 embeddings of 96.
pub const INPUTS: usize = 16 * 96;
/// Fewest clips of each side before a verifier is trained: with less it would only add noise.
pub const MIN_EACH: usize = 10;
/// A hit stands when the verifier gives at least this.
pub const PASS: f32 = 0.5;
const EPOCHS: usize = 200;
const LEARNING_RATE: f32 = 0.05;
/// sklearn's C = 0.1 (openWakeWord's verifier): an L2 of 1 / (C n) on the mean loss.
const C: f32 = 0.1;

#[derive(Debug, Clone, PartialEq)]
pub struct Verifier {
    mean: Vec<f32>,
    scale: Vec<f32>,
    weights: Vec<f32>,
    bias: f32,
}

impl Verifier {
    /// `None` with fewer than `MIN_EACH` clips on a side. Classes are weighted equally whatever their counts.
    pub fn train(
        pos: &[Vec<f32>],
        neg: &[Vec<f32>],
        pos_clips: usize,
        neg_clips: usize,
    ) -> Option<Self> {
        if pos_clips < MIN_EACH || neg_clips < MIN_EACH || pos.is_empty() || neg.is_empty() {
            return None;
        }
        let all = || pos.iter().chain(neg);
        let n = (pos.len() + neg.len()) as f32;
        let mut mean = vec![0.0; INPUTS];
        for x in all() {
            mean.iter_mut().zip(x).for_each(|(m, v)| *m += v / n);
        }
        let mut scale = vec![0.0f32; INPUTS];
        for x in all() {
            scale
                .iter_mut()
                .zip(x.iter().zip(&mean))
                .for_each(|(s, (v, m))| *s += (v - m).powi(2) / n);
        }
        scale.iter_mut().for_each(|s| *s = 1.0 / (s.sqrt() + 1e-3));
        let norm = |x: &Vec<f32>| -> Vec<f32> {
            x.iter()
                .zip(&mean)
                .zip(&scale)
                .map(|((v, m), s)| (v - m) * s)
                .collect()
        };
        let data: Vec<(Vec<f32>, f32, f32)> = pos
            .iter()
            .map(|x| (norm(x), 1.0, 0.5 / pos.len() as f32))
            .chain(neg.iter().map(|x| (norm(x), 0.0, 0.5 / neg.len() as f32)))
            .collect();
        // Full-batch Adam: a few thousand vectors, seconds on one core.
        let (mut w, mut b) = (vec![0.0f32; INPUTS], 0.0f32);
        let (mut m, mut v) = (vec![0.0f32; INPUTS + 1], vec![0.0f32; INPUTS + 1]);
        for t in 1..=EPOCHS {
            let mut grad = vec![0.0f32; INPUTS + 1];
            for (x, y, weight) in &data {
                let err = (sigmoid(dot(&w, x) + b) - y) * weight;
                grad.iter_mut().zip(x).for_each(|(g, xi)| *g += err * xi);
                grad[INPUTS] += err;
            }
            grad.iter_mut()
                .zip(&w)
                .for_each(|(g, wi)| *g += wi / (C * n));
            let (b1, b2) = (0.9f32, 0.999f32);
            for i in 0..=INPUTS {
                m[i] = b1 * m[i] + (1.0 - b1) * grad[i];
                v[i] = b2 * v[i] + (1.0 - b2) * grad[i] * grad[i];
                let step = LEARNING_RATE * (m[i] / (1.0 - b1.powi(t as i32)))
                    / ((v[i] / (1.0 - b2.powi(t as i32))).sqrt() + 1e-8);
                if i < INPUTS {
                    w[i] -= step;
                } else {
                    b -= step;
                }
            }
        }
        Some(Self {
            mean,
            scale,
            weights: w,
            bias: b,
        })
    }

    pub fn probability(&self, window: &[f32]) -> f32 {
        let z: f32 = window
            .iter()
            .zip(&self.mean)
            .zip(&self.scale)
            .zip(&self.weights)
            .map(|(((v, m), s), w)| (v - m) * s * w)
            .sum();
        sigmoid(z + self.bias)
    }

    pub fn to_bytes(&self) -> Vec<u8> {
        self.mean
            .iter()
            .chain(&self.scale)
            .chain(&self.weights)
            .chain(std::iter::once(&self.bias))
            .flat_map(|f| f.to_le_bytes())
            .collect()
    }

    pub fn from_bytes(bytes: &[u8]) -> Option<Self> {
        if bytes.len() != (3 * INPUTS + 1) * 4 {
            return None;
        }
        let f: Vec<f32> = bytes
            .as_chunks::<4>()
            .0
            .iter()
            .map(|&b| f32::from_le_bytes(b))
            .collect();
        Some(Self {
            mean: f[..INPUTS].to_vec(),
            scale: f[INPUTS..2 * INPUTS].to_vec(),
            weights: f[2 * INPUTS..3 * INPUTS].to_vec(),
            bias: f[3 * INPUTS],
        })
    }
}

fn dot(a: &[f32], b: &[f32]) -> f32 {
    a.iter().zip(b).map(|(x, y)| x * y).sum()
}

fn sigmoid(z: f32) -> f32 {
    1.0 / (1.0 + (-z).exp())
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;

    /// Synthetic embeddings: two clouds a little apart, with noise much larger than the shift on most inputs.
    pub fn cloud(center: f32, n: usize, seed: u32) -> Vec<Vec<f32>> {
        let mut state = seed;
        let mut noise = move || {
            state = state.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
            (state >> 8) as f32 / (1u32 << 24) as f32 - 0.5
        };
        (0..n)
            .map(|_| {
                (0..INPUTS)
                    .map(|i| (if i % 16 == 0 { center } else { 0.0 }) + 4.0 * noise())
                    .collect()
            })
            .collect()
    }

    #[test]
    fn the_verifier_separates_the_persons_voice_from_the_rest() {
        let (pos, neg) = (cloud(1.0, 40, 1), cloud(-1.0, 80, 2));
        let v = Verifier::train(&pos, &neg, 40, 80).expect("enough clips");
        let (tp, tn) = (cloud(1.0, 50, 3), cloud(-1.0, 50, 4));
        let hits = tp.iter().filter(|x| v.probability(x) >= PASS).count();
        let false_hits = tn.iter().filter(|x| v.probability(x) >= PASS).count();
        assert!(
            hits >= 45 && false_hits <= 5,
            "hits {hits}, false hits {false_hits}"
        );
        assert_eq!(Verifier::from_bytes(&v.to_bytes()), Some(v));
    }

    #[test]
    fn no_verifier_under_the_minimum() {
        let (pos, neg) = (cloud(1.0, 9, 1), cloud(-1.0, 40, 2));
        assert!(Verifier::train(&pos, &neg, 9, 40).is_none());
    }
}
