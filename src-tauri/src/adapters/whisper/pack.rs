//! The GPU pack (RF-58): whisper.cpp's `whisper-server` built with Vulkan (AMD, NVIDIA, Intel), downloaded only on
//! request from this Nexus version's GitHub release, never in the installer.

use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;

use crate::adapters::download::Remote;
use crate::adapters::pack;
use crate::ports::PortError;

/// Built by `.github/workflows/whisper-vulkan.yml` and attached to this version's release, which embeds its
/// SHA-256 and size at build time. A build without them (development, CI) offers no pack.
const SHA256: Option<&str> = option_env!("NEXUS_WHISPER_VULKAN_SHA256");
const SIZE: Option<&str> = option_env!("NEXUS_WHISPER_VULKAN_SIZE");

/// One static exe: Vulkan itself (`vulkan-1.dll`) comes with the GPU driver.
pub const SERVER: &str = "whisper-server.exe";

fn pinned() -> Option<(&'static str, u64)> {
    Some((SHA256?, SIZE?.parse().ok()?))
}

/// This build carries a pack to offer.
pub fn available() -> bool {
    pinned().is_some()
}

/// Its download size in MB (MiB, as Windows shows file sizes).
pub fn size_mb() -> u64 {
    pinned().map_or(0, |(_, size)| size.div_ceil(1024 * 1024))
}

pub fn installed(dir: &Path) -> bool {
    dir.join(SERVER).is_file()
}

/// Downloads the pack into `dir`, telling `progress` each new percent; `cancel` stops it and leaves nothing.
pub async fn download(
    dir: &Path,
    progress: impl Fn(u8),
    cancel: &AtomicBool,
) -> Result<(), PortError> {
    let (sha256, size) =
        pinned().ok_or_else(|| PortError::Failed("this build has no GPU pack".into()))?;
    let file = Remote {
        url: format!(
            "https://github.com/WAB-Studio/nexus-desktop/releases/download/v{}/whisper-vulkan-x64.zip",
            env!("CARGO_PKG_VERSION")
        ),
        size,
        sha256,
    };
    pack::download(&file, dir, SERVER, |name| name == SERVER, progress, cancel).await
}

/// The pack's folder under the app data folder.
pub fn dir(app_data: &Path) -> PathBuf {
    app_data.join("whisper-gpu")
}
