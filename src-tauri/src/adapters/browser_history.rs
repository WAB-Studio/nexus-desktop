//! RF-21 fallback, ported from `timelog-sync`'s `browser_history.py`: a page title is looked up in the browsers'
//! own history. A running browser keeps its file locked, so the file (with its `-wal`) is copied and the copy
//! is read; the original is never opened. Only the address, title and visit time of each page are read.

use std::cell::RefCell;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use rusqlite::Connection;

use crate::modules::timelog::rules::strip_invisible;
use crate::ports::activity::BrowserHistory;

/// A page counts for a window when it was visited this long before the window was seen.
const VISIT_LEAD: Duration = Duration::from_secs(1800);
/// The copies are made again at most this often, and only while the address bar can't be read.
const RELOAD_EVERY: Duration = Duration::from_secs(60);
/// Chromium counts microseconds from 1601-01-01 UTC.
const CHROMIUM_EPOCH_OFFSET: i64 = 11_644_473_600;

struct Visit {
    title: String,
    url: String,
    at: SystemTime,
}

pub struct FileHistory {
    files: Vec<PathBuf>,
    loaded: RefCell<Option<(Instant, Vec<Visit>)>>,
}

impl FileHistory {
    /// Every profile of the usual browsers on this computer (Windows folders; other systems add theirs here).
    pub fn discover() -> Self {
        let var = |name| std::env::var_os(name).map(PathBuf::from);
        let mut roots = Vec::new();
        if let Some(roaming) = var("APPDATA") {
            // Opera keeps its profile folder itself as the data folder.
            roots.push(roaming.join("Opera Software/Opera Stable"));
            roots.push(roaming.join("Opera Software/Opera GX Stable"));
            roots.push(roaming.join("Mozilla/Firefox/Profiles"));
        }
        if let Some(local) = var("LOCALAPPDATA") {
            for path in [
                "Google/Chrome/User Data",
                "Microsoft/Edge/User Data",
                "BraveSoftware/Brave-Browser/User Data",
                "Vivaldi/User Data",
                "Chromium/User Data",
            ] {
                roots.push(local.join(path));
            }
            // Arc is a Store app: its data sits under a package folder.
            roots.extend(
                children(&local.join("Packages"))
                    .filter(|dir| name_of(dir).starts_with("TheBrowserCompany.Arc_"))
                    .map(|dir| dir.join("LocalCache/Local/Arc/User Data")),
            );
        }
        let files = roots.iter().flat_map(|root| history_files(root)).collect();
        Self {
            files,
            loaded: RefCell::new(None),
        }
    }

    fn reload(&self) -> Vec<Visit> {
        let since = SystemTime::now() - VISIT_LEAD;
        let folder = std::env::temp_dir().join(format!("nexus-history-{}", uuid::Uuid::new_v4()));
        let mut visits = Vec::new();
        if std::fs::create_dir_all(&folder).is_ok() {
            for (index, file) in self.files.iter().enumerate() {
                let found = copy(file, &folder, index)
                    .map_err(|error| error.to_string())
                    .and_then(|copy| read(&copy, since).map_err(|error| error.to_string()));
                match found {
                    Ok(found) => visits.extend(found),
                    Err(error) => log::warn!("Browser history not read: {error}"),
                }
            }
            // A copy in the temporary folder: Windows clears what is left there.
            let _ = std::fs::remove_dir_all(&folder);
        }
        visits
    }
}

impl BrowserHistory for FileHistory {
    fn find(&self, page_title: &str, at: SystemTime) -> Option<String> {
        let mut loaded = self.loaded.borrow_mut();
        if loaded
            .as_ref()
            .is_none_or(|(when, _)| when.elapsed() > RELOAD_EVERY)
        {
            *loaded = Some((Instant::now(), self.reload()));
        }
        let wanted = normalize(page_title);
        let visits = &loaded.as_ref()?.1;
        visits
            .iter()
            .filter(|visit| normalize(&visit.title) == wanted)
            .filter(|visit| visit.at + VISIT_LEAD >= at && visit.at <= at)
            .min_by_key(|visit| at.duration_since(visit.at).unwrap_or_default())
            .map(|visit| visit.url.clone())
    }
}

/// A title as compared: invisible characters gone, spaces collapsed, case folded.
fn normalize(text: &str) -> String {
    strip_invisible(text)
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .to_lowercase()
}

fn children(dir: &Path) -> impl Iterator<Item = PathBuf> {
    std::fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .map(|entry| entry.path())
        .filter(|path| path.is_dir())
}

fn name_of(path: &Path) -> String {
    path.file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_default()
}

/// `History` (Chromium) or `places.sqlite` (Firefox) in the folder and in each profile folder under it.
fn history_files(root: &Path) -> Vec<PathBuf> {
    std::iter::once(root.to_path_buf())
        .chain(children(root))
        .flat_map(|dir| [dir.join("History"), dir.join("places.sqlite")])
        .filter(|file| file.is_file())
        .collect()
}

fn copy(file: &Path, folder: &Path, index: usize) -> std::io::Result<PathBuf> {
    let target = folder.join(format!("{index}-{}", name_of(file)));
    std::fs::copy(file, &target)?;
    for suffix in ["-wal", "-shm"] {
        let side = PathBuf::from(format!("{}{suffix}", file.display()));
        if side.is_file() {
            std::fs::copy(&side, format!("{}{suffix}", target.display()))?;
        }
    }
    Ok(target)
}

/// Visits since `since`: the real visit times, Chromium (`urls` + `visits`) or Firefox (`moz_places` +
/// `moz_historyvisits`).
fn read(copy: &Path, since: SystemTime) -> rusqlite::Result<Vec<Visit>> {
    let micros = since
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_micros() as i64;
    let connection = Connection::open(copy)?;
    let tables: Vec<String> = connection
        .prepare("select name from sqlite_master where type = 'table'")?
        .query_map([], |row| row.get(0))?
        .collect::<Result<_, _>>()?;
    let has = |name: &str| tables.iter().any(|table| table == name);
    let (sql, offset) = if has("urls") && has("visits") {
        (
            "select u.url, u.title, v.visit_time from visits v join urls u on u.id = v.url \
             where u.title <> '' and v.visit_time >= ?1",
            CHROMIUM_EPOCH_OFFSET * 1_000_000,
        )
    } else if has("moz_places") && has("moz_historyvisits") {
        (
            "select p.url, p.title, v.visit_date from moz_historyvisits v join moz_places p on p.id = v.place_id \
             where p.title <> '' and v.visit_date >= ?1",
            0,
        )
    } else {
        return Ok(Vec::new());
    };
    let mut statement = connection.prepare(sql)?;
    let rows = statement.query_map([micros + offset], |row| {
        let micros: i64 = row.get(2)?;
        Ok(Visit {
            url: row.get(0)?,
            title: row.get(1)?,
            at: UNIX_EPOCH + Duration::from_micros((micros - offset).max(0) as u64),
        })
    })?;
    rows.collect()
}
