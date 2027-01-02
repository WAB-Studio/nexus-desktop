//! How long Qwen would take on this PC's processor (RF-35), known before any of it is downloaded: the two things its time
//! goes into, timed for a second with the library that runs Whisper, whose sums are llama.cpp's own.

use std::ptr;
use std::thread;
use std::time::{Duration, Instant};

use whisper_rs::whisper_rs_sys as ggml;

/// From here up, the sounds of an exercise may not be ready when they are asked for, and the student is told so. Of the 19
/// exercises with something to hear that students had done, 16 would have been ready at the first press of play with 5 s for
/// each second of sound, as many as with 1.5; the other 3 were pressed within 24 s of opening, which only the card is in time
/// for.
pub const SLOW: f64 = 5.0;
/// What a second of sound reads of the model, which is what bounds it: 12.5 frames, each with the 1.5 GB of the part that
/// speaks and 15 times the 157 MB of the one that gives a frame's codes. Counted in its files.
const READ: f64 = 48e9;
/// The rest is sums on what is at hand. The one number that is fitted: to what it took on a Ryzen 7 9800X3D with 1, 2, 4
/// and 8 cores (`docs/decisions.md`).
const SUMS: f64 = 75e9;
/// Past what any processor keeps at hand, so it comes from the memory: 500 MB.
const ROWS: i64 = 230_000;
/// A matrix that a processor does keep at hand, by another.
const SIDE: i64 = 512;
const EACH: Duration = Duration::from_millis(600);

/// The seconds a second of sound takes on `threads` threads; `None` on a processor too old for this library. It blocks for
/// under 2 s, at a low priority, with 0.5 GB.
pub fn estimate(threads: usize) -> Option<f64> {
    if !has_what_it_needs() {
        return None;
    }
    let time = move || {
        let read = best(threads, ggml::ggml_type_GGML_TYPE_Q8_0, [2_048, ROWS], 1);
        let sums = best(threads, ggml::ggml_type_GGML_TYPE_F32, [SIDE, SIDE], SIDE);
        READ / read.bytes * read.seconds + SUMS / (2 * SIDE.pow(3)) as f64 * sums.seconds
    };
    // On a thread of its own: the library leaves it at the low priority.
    thread::spawn(time).join().ok()
}

/// What it is compiled for (`.cargo/config.toml`).
#[cfg(target_arch = "x86_64")]
fn has_what_it_needs() -> bool {
    is_x86_feature_detected!("avx2")
        && is_x86_feature_detected!("fma")
        && is_x86_feature_detected!("f16c")
        && is_x86_feature_detected!("bmi2")
}

#[cfg(not(target_arch = "x86_64"))]
fn has_what_it_needs() -> bool {
    false
}

struct Timed {
    /// Of the weights.
    bytes: f64,
    seconds: f64,
}

/// The fastest of the times that weights of `[width, rows]` were multiplied by `columns`: what else the PC was doing only
/// makes one slower.
fn best(threads: usize, weights: ggml::ggml_type, [width, rows]: [i64; 2], columns: i64) -> Timed {
    // SAFETY: everything lives in `context`, freed at the end with the threads; both inputs are written whole before they
    // are read, and `work` is as long as the plan asks and outlives every use of it.
    unsafe {
        let size = ggml::ggml_row_size(weights, width) * rows as usize;
        let context = ggml::ggml_init(ggml::ggml_init_params {
            mem_size: size + 4 * (columns * (width + rows)) as usize + (1 << 20),
            mem_buffer: ptr::null_mut(),
            no_alloc: false,
        });
        let a = ggml::ggml_new_tensor_2d(context, weights, width, rows);
        let b = ggml::ggml_new_tensor_2d(context, ggml::ggml_type_GGML_TYPE_F32, width, columns);
        for tensor in [a, b] {
            let bytes = ggml::ggml_nbytes(tensor);
            // Numbers of an everyday size, in either type: the smallest ones take some processors far longer.
            ptr::write_bytes(ggml::ggml_get_data(tensor).cast::<u8>(), 0x3c, bytes);
        }
        let graph = ggml::ggml_new_graph(context);
        ggml::ggml_build_forward_expand(graph, ggml::ggml_mul_mat(context, a, b));
        let mut pool = ggml::ggml_threadpool_params_default(threads as i32);
        pool.prio = ggml::ggml_sched_priority_GGML_SCHED_PRIO_LOW;
        let pool = ggml::ggml_threadpool_new(&mut pool);
        let mut plan = ggml::ggml_graph_plan(graph, threads as i32, pool);
        let mut work = vec![0_u8; plan.work_size];
        plan.work_data = work.as_mut_ptr();
        let (started, mut fastest) = (Instant::now(), Duration::MAX);
        while started.elapsed() < EACH {
            let pass = Instant::now();
            ggml::ggml_graph_compute(graph, &mut plan);
            fastest = fastest.min(pass.elapsed());
        }
        ggml::ggml_threadpool_free(pool);
        ggml::ggml_free(context);
        Timed {
            bytes: size as f64,
            seconds: fastest.as_secs_f64(),
        }
    }
}
