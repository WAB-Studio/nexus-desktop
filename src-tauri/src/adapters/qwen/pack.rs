//! What Qwen needs on this PC (RF-35), downloaded only on request: llama.cpp's own Vulkan build (MIT) and the model,
//! Qwen3-TTS 1.7B (Apache 2.0), as llama.cpp's authors publish it, both pinned.

use std::path::Path;
use std::sync::atomic::{AtomicBool, AtomicU8, Ordering};

use crate::adapters::download::{self, Remote};
use crate::adapters::pack;
use crate::ports::PortError;

pub(super) const SERVER: &str = "llama-server.exe";
/// The program's folder, in Qwen's.
pub(super) const PROGRAM: &str = "llama";

struct File {
    url: &'static str,
    size: u64,
    sha256: &'static str,
}

const ZIP: File = File {
    url: "https://github.com/ggml-org/llama.cpp/releases/download/b13880/llama-b13880-bin-win-vulkan-x64.zip",
    size: 31_274_323,
    sha256: "7cdfd16bd222b31295d97ef27154d55a0604b097fa6231e773dd00152900b95a",
};
/// What speaks, and what turns a clip into a voice and its codes into sound.
const MODELS: [File; 2] = [
    File {
        url: "https://huggingface.co/ggml-org/Qwen3-TTS-12Hz-1.7B-Base-GGUF/resolve/ca27d74bc954b73dadab5b71ca265d87fc861a7c/Qwen3-TTS-12Hz-1.7B-Base-Q8_0.gguf",
        size: 1_847_874_400,
        sha256: "ac7931aeb2e7aad1a6ed6602d353a5679c9d096b18ce8204ac730a8408d572e1",
    },
    File {
        url: "https://huggingface.co/ggml-org/Qwen3-TTS-12Hz-1.7B-Base-GGUF/resolve/ca27d74bc954b73dadab5b71ca265d87fc861a7c/mmproj-Qwen3-TTS-12Hz-1.7B-Base-bf16.gguf",
        size: 669_081_472,
        sha256: "b9503e95e44705739cf82c15ce909b040b96a31ad79d02cf4dc5e1484399265d",
    },
];

impl File {
    fn name(&self) -> &'static str {
        self.url.rsplit('/').next().unwrap_or(self.url)
    }

    fn remote(&self) -> Remote<'static> {
        Remote {
            url: self.url.into(),
            size: self.size,
            sha256: self.sha256,
        }
    }
}

/// The model and its mmproj, in `dir`.
pub(super) fn models(dir: &Path) -> [std::path::PathBuf; 2] {
    MODELS.map(|file| dir.join(file.name()))
}

pub fn installed(dir: &Path) -> bool {
    missing(dir).is_empty()
}

fn missing(dir: &Path) -> Vec<&'static File> {
    let here = |file: &File| match file.url == ZIP.url {
        true => dir.join(PROGRAM).join(SERVER).is_file(),
        false => dir.join(file.name()).is_file(),
    };
    let all = std::iter::once(&ZIP).chain(&MODELS);
    all.filter(|file| !here(file)).collect()
}

/// What is still to download, in MB (MiB, as Windows shows file sizes).
pub fn size_mb(dir: &Path) -> u64 {
    let size: u64 = missing(dir).iter().map(|file| file.size).sum();
    size.div_ceil(1024 * 1024)
}

/// Downloads what is missing into `dir`, telling `progress` each new percent of it all. What came whole before a `cancel`
/// or a failure stays for the next time.
pub async fn download(
    dir: &Path,
    progress: impl Fn(u8),
    cancel: &AtomicBool,
) -> Result<(), PortError> {
    let missing = missing(dir);
    let total: u64 = missing.iter().map(|file| file.size).sum();
    let (mut before, shown) = (0, AtomicU8::new(u8::MAX));
    for file in missing {
        let progress = |percent: u8| {
            let now = ((before + file.size * u64::from(percent) / 100) * 100 / total) as u8;
            if shown.swap(now, Ordering::Relaxed) != now {
                progress(now);
            }
        };
        if file.url == ZIP.url {
            // Its libraries load one another, and the processor's by the PC's own.
            let wanted = |name: &str| name == SERVER || name.ends_with(".dll");
            let program = dir.join(PROGRAM);
            pack::download(&file.remote(), &program, SERVER, wanted, progress, cancel).await?;
        } else {
            let path = dir.join(file.name());
            download::download(&file.remote(), &path, progress, cancel).await?;
        }
        before += file.size;
    }
    Ok(())
}
