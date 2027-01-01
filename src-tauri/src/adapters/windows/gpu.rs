//! Is there a GPU an engine can use (RF-35, RF-58)? Vulkan must load (`vulkan-1.dll`, installed by every GPU driver) and
//! DXGI lists the adapters with their own memory: a few milliseconds, no GPU runtime started.

use windows::Win32::Foundation::{FreeLibrary, LUID};
use windows::Win32::Graphics::Dxgi::{
    CreateDXGIFactory1, DXGI_ADAPTER_FLAG_SOFTWARE, IDXGIFactory1,
};
use windows::Win32::System::LibraryLoader::LoadLibraryW;
use windows::Win32::System::Performance::{
    PDH_FMT_COUNTERVALUE, PDH_FMT_LARGE, PDH_HCOUNTER, PDH_HQUERY, PdhAddEnglishCounterW,
    PdhCloseQuery, PdhCollectQueryData, PdhGetFormattedCounterValue, PdhOpenQueryW,
};
use windows::core::{HSTRING, PCWSTR, w};

pub struct Gpu {
    pub name: String,
    pub vram_mb: u64,
    luid: LUID,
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
                    vram_mb: desc.DedicatedVideoMemory as u64 / MB,
                    luid: desc.AdapterLuid,
                }
            })
    }
}

const MB: u64 = 1024 * 1024;

impl Gpu {
    /// Its own memory that no program holds now, as the Task Manager counts it. Vulkan and DXGI answer only how much one
    /// process may ask for, which does not go down while a game has the card full.
    pub fn free_mb(&self) -> Option<u64> {
        let counter = HSTRING::from(format!(
            r"\GPU Adapter Memory(luid_0x{:08X}_0x{:08X}_phys_0)\Dedicated Usage",
            self.luid.HighPart, self.luid.LowPart
        ));
        let (mut query, mut used) = (PDH_HQUERY::default(), PDH_HCOUNTER::default());
        let mut value = PDH_FMT_COUNTERVALUE::default();
        // SAFETY: the query is closed once, with its counter; every pointer outlives its call; `largeValue` is what
        // `PDH_FMT_LARGE` fills.
        let used = unsafe {
            if PdhOpenQueryW(PCWSTR::null(), 0, &mut query) != 0 {
                return None;
            }
            let read = PdhAddEnglishCounterW(query, &counter, 0, &mut used) == 0
                && PdhCollectQueryData(query) == 0
                && PdhGetFormattedCounterValue(used, PDH_FMT_LARGE, None, &mut value) == 0;
            PdhCloseQuery(query);
            read.then_some(value.Anonymous.largeValue)?
        };
        Some(self.vram_mb.saturating_sub(used as u64 / MB))
    }
}
