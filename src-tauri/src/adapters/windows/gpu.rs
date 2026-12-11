//! Is there a GPU dictation can use (RF-58)? Vulkan must load (`vulkan-1.dll`, installed by every GPU driver) and
//! DXGI lists the adapters with their own memory: a few milliseconds, no GPU runtime started.

use windows::Win32::Foundation::FreeLibrary;
use windows::Win32::Graphics::Dxgi::{
    CreateDXGIFactory1, DXGI_ADAPTER_FLAG_SOFTWARE, IDXGIFactory1,
};
use windows::Win32::System::LibraryLoader::LoadLibraryW;
use windows::core::w;

pub struct Gpu {
    pub name: String,
    pub vram_mb: u64,
}

/// The hardware adapter with the most memory of its own (Vulkan's default pick too: a dedicated card over the
/// integrated one), or `None` without Vulkan or a GPU.
pub fn best() -> Option<Gpu> {
    // SAFETY: plain Win32 and COM calls; the library is freed and every interface released when dropped.
    unsafe {
        FreeLibrary(LoadLibraryW(w!("vulkan-1.dll")).ok()?).ok()?;
        let factory: IDXGIFactory1 = CreateDXGIFactory1().ok()?;
        (0..)
            .map_while(|index| factory.EnumAdapters1(index).ok())
            .filter_map(|adapter| adapter.GetDesc1().ok())
            .filter(|desc| desc.Flags & DXGI_ADAPTER_FLAG_SOFTWARE.0 as u32 == 0)
            .max_by_key(|desc| desc.DedicatedVideoMemory)
            .map(|desc| {
                let end = desc.Description.iter().position(|&c| c == 0).unwrap_or(128);
                Gpu {
                    name: String::from_utf16_lossy(&desc.Description[..end])
                        .trim()
                        .to_string(),
                    vram_mb: desc.DedicatedVideoMemory as u64 / (1024 * 1024),
                }
            })
    }
}
