//! Is there an NVIDIA GPU (RF-58)? DXGI lists the display adapters without loading any GPU runtime, so asking
//! costs a few milliseconds and needs no driver beyond the display one.

use windows::Win32::Graphics::Dxgi::{CreateDXGIFactory1, IDXGIFactory1};

const NVIDIA: u32 = 0x10DE;

/// The first NVIDIA adapter's name without the brand (`RTX 4070`), or `None`.
pub fn nvidia() -> Option<String> {
    // SAFETY: plain COM calls; every returned interface is released when dropped.
    unsafe {
        let factory: IDXGIFactory1 = CreateDXGIFactory1().ok()?;
        (0..)
            .map_while(|index| factory.EnumAdapters1(index).ok())
            .filter_map(|adapter| adapter.GetDesc1().ok())
            .find(|desc| desc.VendorId == NVIDIA)
            .map(|desc| {
                let end = desc.Description.iter().position(|&c| c == 0).unwrap_or(128);
                let name = String::from_utf16_lossy(&desc.Description[..end]);
                let name = name.trim().trim_start_matches("NVIDIA").trim_start();
                name.trim_start_matches("GeForce").trim().to_string()
            })
    }
}
