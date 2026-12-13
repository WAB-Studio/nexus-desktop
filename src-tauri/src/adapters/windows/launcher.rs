//! RF-71: opens a program, game, folder, file or web address by name. Names are found among the Start menu's
//! shortcuts (the person's and everyone's), then the Start menu's apps, Store apps included (`Get-StartApps`,
//! slower, so only when no shortcut fits). Everything opens through `explorer.exe`, as from the Start menu, so what
//! starts is the shell's and never stops with Nexus.

use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::Command;

use serde::Deserialize;
use windows::Win32::System::Com::CoTaskMemFree;
use windows::Win32::UI::Shell::{
    FOLDERID_Desktop, FOLDERID_Documents, FOLDERID_Downloads, FOLDERID_Music, FOLDERID_Pictures,
    FOLDERID_Videos, KF_FLAG_DEFAULT, SHGetKnownFolderPath,
};
use windows::core::GUID;

use crate::modules::pc::names::{key, matching};
use crate::ports::PortError;
use crate::ports::pc::Opened;

/// No console window for PowerShell.
const NO_WINDOW: u32 = 0x0800_0000;
/// Start-menu folders are shallow; this bounds an odd deep one.
const MAX_DEPTH: usize = 4;
/// The most names offered back when several fit.
const MAX_CANDIDATES: usize = 8;

/// Something that can be opened: its name for the person and what `explorer.exe` opens.
struct Entry {
    name: String,
    target: String,
}

pub fn open(asked: &str) -> Result<Opened, PortError> {
    let asked = asked.trim();
    if let Some(target) = direct(asked) {
        start(&target)?;
        return Ok(Opened::Opened(asked.to_string()));
    }
    let found = pick(asked, &shortcuts());
    let found = match found {
        Opened::NotFound => pick(asked, &start_apps()?),
        found => found,
    };
    Ok(found)
}

/// A web address, a well-known folder or an existing path: opened as it is.
fn direct(asked: &str) -> Option<String> {
    let lower = asked.to_ascii_lowercase();
    if lower.starts_with("https://") || lower.starts_with("http://") {
        return Some(asked.to_string());
    }
    if let Some(folder) = known_folder(&key(asked)) {
        return Some(folder);
    }
    let path = Path::new(asked);
    (path.is_absolute() && path.exists()).then(|| asked.to_string())
}

fn known_folder(name: &str) -> Option<String> {
    let id: GUID = match name {
        "downloads" | "descargas" => FOLDERID_Downloads,
        "documents" | "documentos" | "mydocuments" | "misdocumentos" => FOLDERID_Documents,
        "desktop" | "escritorio" => FOLDERID_Desktop,
        "pictures" | "imagenes" | "fotos" | "photos" => FOLDERID_Pictures,
        "music" | "musica" => FOLDERID_Music,
        "videos" => FOLDERID_Videos,
        _ => return None,
    };
    // SAFETY: the returned buffer is read once and freed with CoTaskMemFree, as the API requires.
    unsafe {
        let path = SHGetKnownFolderPath(&id, KF_FLAG_DEFAULT, None).ok()?;
        let text = path.to_string().ok();
        CoTaskMemFree(Some(path.0 as *const _));
        text
    }
}

/// The one entry `asked` means is opened; several are offered back.
fn pick(asked: &str, entries: &[Entry]) -> Opened {
    let names = matching(asked, entries.iter().map(|e| e.name.as_str()));
    match names.as_slice() {
        [] => Opened::NotFound,
        [name] => {
            let entry = entries
                .iter()
                .find(|e| e.name == *name)
                .expect("a name from the list");
            match start(&entry.target) {
                Ok(()) => Opened::Opened(entry.name.clone()),
                Err(e) => {
                    log::warn!("pc: open failed: {e}");
                    Opened::NotFound
                }
            }
        }
        many => Opened::Candidates(
            many.iter()
                .take(MAX_CANDIDATES)
                .map(|n| n.to_string())
                .collect(),
        ),
    }
}

fn start(target: &str) -> Result<(), PortError> {
    Command::new("explorer.exe")
        .arg(target)
        .creation_flags(NO_WINDOW)
        .spawn()
        .map(|_| ())
        .map_err(|e| PortError::Failed(format!("explorer.exe didn't start: {e}")))
}

fn shortcuts() -> Vec<Entry> {
    let mut found = Vec::new();
    for root in ["APPDATA", "ProgramData"] {
        if let Some(root) = std::env::var_os(root) {
            let programs = PathBuf::from(root).join(r"Microsoft\Windows\Start Menu\Programs");
            walk(&programs, 0, &mut found);
        }
    }
    found
}

fn walk(dir: &Path, depth: usize, found: &mut Vec<Entry>) {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    for path in entries.flatten().map(|e| e.path()) {
        if path.is_dir() {
            if depth < MAX_DEPTH {
                walk(&path, depth + 1, found);
            }
            continue;
        }
        let extension = path
            .extension()
            .map(|e| e.to_string_lossy().to_ascii_lowercase());
        if matches!(extension.as_deref(), Some("lnk" | "url"))
            && let Some(name) = path.file_stem()
        {
            found.push(Entry {
                name: name.to_string_lossy().into_owned(),
                target: path.to_string_lossy().into_owned(),
            });
        }
    }
}

#[derive(Deserialize)]
struct StartApp {
    #[serde(rename = "Name")]
    name: String,
    #[serde(rename = "AppID")]
    app_id: String,
}

/// Every app of the Start menu, Store apps included, as `shell:AppsFolder` opens them.
fn start_apps() -> Result<Vec<Entry>, PortError> {
    let script = "[Console]::OutputEncoding = [Text.Encoding]::UTF8; Get-StartApps | ConvertTo-Json -Compress";
    let output = Command::new("powershell.exe")
        .args(["-NoProfile", "-NonInteractive", "-Command", script])
        .creation_flags(NO_WINDOW)
        .output()
        .map_err(|e| PortError::Failed(format!("Get-StartApps didn't run: {e}")))?;
    let text = String::from_utf8_lossy(&output.stdout);
    let text = text.trim();
    // One app comes as an object, not a list.
    let apps: Vec<StartApp> = serde_json::from_str(text)
        .or_else(|_| serde_json::from_str::<StartApp>(text).map(|app| vec![app]))
        .unwrap_or_default();
    Ok(apps
        .into_iter()
        .map(|app| Entry {
            name: app.name,
            target: format!(r"shell:AppsFolder\{}", app.app_id),
        })
        .collect())
}
