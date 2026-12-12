//! One backup run (RF-66): today's copy into the Drive folder (replacing an earlier one of the same day), copies
//! older than `KEEP_DAYS` deleted, then the meetings' audio, each meeting once, if the switch is on. A meeting gone
//! from this PC takes its audio out of Drive on the next run.

use std::fs::{self, File};
use std::io::{self, BufWriter, Write};
use std::path::{Path, PathBuf};
use std::sync::Arc;

use chrono::NaiveDate;

use super::BackupError;
use super::{archive, keys};
use crate::adapters::store::SqlCipherStore;
use crate::modules::meetings::{manifest, transcript};
use crate::ports::backup::{BackupDrive, DriveFile};

/// In My Drive.
pub const FOLDER: &str = "Nexus — respaldo";
const AUDIO_FOLDER: &str = "audio";
const KEEP_DAYS: i64 = 28;
const PREFIX: &str = "nexus-";
const SUFFIX: &str = ".age";

/// What a run needs, owned so the heavy parts can run on a blocking thread.
pub struct Run {
    pub drive: Arc<dyn BackupDrive>,
    pub store: Arc<SqlCipherStore>,
    /// Holds `settings.json` and `rules/`.
    pub config: PathBuf,
    /// Holds the meetings' folders and the run's scratch files.
    pub data: PathBuf,
    pub app_version: String,
    /// `age1…`.
    pub recipient: String,
    pub audio: bool,
    /// The local date, which names the copy.
    pub today: NaiveDate,
}

/// The bytes the copies and the audio take in Drive after the run.
pub async fn run(run: &Run) -> Result<u64, BackupError> {
    let work = run.data.join("backup-work");
    // A leftover of an earlier run, if any; a real problem with the folder fails the run below.
    let _ = fs::remove_dir_all(&work);
    let result = copy_and_audio(run, &work).await;
    if let Err(e) = fs::remove_dir_all(&work)
        && e.kind() != std::io::ErrorKind::NotFound
    {
        log::warn!("backup: work folder not deleted: {:?}", e.kind());
    }
    result
}

async fn copy_and_audio(run: &Run, work: &Path) -> Result<u64, BackupError> {
    let folder = run.drive.folder(FOLDER, None).await?;
    let name = copy_name(run.today);
    let path = work.join(&name);
    let (store, config, scratch) = (run.store.clone(), run.config.clone(), work.to_path_buf());
    let (version, recipient) = (run.app_version.clone(), run.recipient.clone());
    let made = blocking(move || {
        let encrypted = archive::create(&store, &config, &scratch, &version, &recipient)?;
        fs::write(&path, encrypted)?;
        Ok(path)
    })
    .await?;
    let uploaded = run.drive.upload(&folder, &name, &made).await?;
    // Inside the work folder, which the run deletes whole when it ends.
    let _ = fs::remove_file(&made);

    let oldest = run.today - chrono::Duration::days(KEEP_DAYS);
    let mut size = 0;
    for file in run.drive.list(&folder).await? {
        let stale = match copy_date(&file.name) {
            Some(date) => date < oldest || (date == run.today && file.id != uploaded.id),
            None => false,
        };
        if stale {
            run.drive.delete(&file.id).await?;
        } else {
            size += file.size;
        }
    }
    let audio = run.drive.folder(AUDIO_FOLDER, Some(&folder)).await?;
    audio_files(run, &audio, work).await?;
    let audio_size: u64 = run.drive.list(&audio).await?.iter().map(|f| f.size).sum();
    Ok(size + audio_size)
}

/// Uploads the audio of each finished meeting not in Drive yet (switch on), and deletes from Drive the audio of
/// meetings no longer on this PC.
async fn audio_files(run: &Run, folder: &str, work: &Path) -> Result<(), BackupError> {
    let uploaded = run.store.backed_up_audio()?;
    for (meeting, drive_id) in &uploaded {
        if !run.store.has_meeting(meeting)? {
            run.drive.delete(drive_id).await?;
            run.store.audio_backup_gone(meeting)?;
        }
    }
    if !run.audio {
        return Ok(());
    }
    let root = run.data.join(crate::modules::meetings::ID);
    for (dir, meeting) in manifest::all(&root) {
        let id = meeting.id.hyphenated().to_string().to_uppercase();
        let done = uploaded.iter().any(|(m, _)| *m == id);
        if done
            || meeting.ended_at_ms.is_none()
            || crate::testing::recorded(&meeting)
            || !run.store.has_meeting(&id)?
        {
            continue;
        }
        let recipient = keys::recipient(&run.recipient)?;
        let (flac, sealed) = (
            work.join(format!("{id}.flac")),
            work.join(format!("{id}.flac.age")),
        );
        let made = {
            let (flac, sealed) = (flac.clone(), sealed.clone());
            blocking(move || {
                fs::create_dir_all(flac.parent().expect("in the work folder"))?;
                if !transcript::stereo_flac(&dir, &flac)? {
                    return Ok(false);
                }
                seal(&flac, &sealed, &recipient)?;
                Ok(true)
            })
            .await?
        };
        // Inside the work folder, deleted whole when the run ends; removed now only to free the space early.
        let _ = fs::remove_file(&flac);
        if made {
            let file = run
                .drive
                .upload(folder, &format!("{id}.flac.age"), &sealed)
                .await;
            // As above: the work folder goes when the run ends.
            let _ = fs::remove_file(&sealed);
            run.store.audio_backed_up(&id, &file?.id)?;
        }
    }
    Ok(())
}

/// The copies in the folder, newest first.
pub async fn copies(drive: &dyn BackupDrive) -> Result<Vec<DriveFile>, BackupError> {
    let folder = drive.folder(FOLDER, None).await?;
    let mut copies: Vec<DriveFile> = drive
        .list(&folder)
        .await?
        .into_iter()
        .filter(|f| copy_date(&f.name).is_some())
        .collect();
    copies.sort_by(|a, b| b.created.cmp(&a.created));
    Ok(copies)
}

/// Streams the file through age, never whole in memory.
fn seal(from: &Path, to: &Path, recipient: &age::x25519::Recipient) -> Result<(), BackupError> {
    let encryptor =
        age::Encryptor::with_recipients(std::iter::once(recipient as &dyn age::Recipient))
            .map_err(|e| BackupError::Failed(e.to_string()))?;
    let mut writer = encryptor.wrap_output(BufWriter::new(File::create(to)?))?;
    io::copy(&mut File::open(from)?, &mut writer)?;
    writer.finish()?.flush()?;
    Ok(())
}

fn copy_name(date: NaiveDate) -> String {
    format!("{PREFIX}{}{SUFFIX}", date.format("%Y-%m-%d"))
}

fn copy_date(name: &str) -> Option<NaiveDate> {
    let date = name.strip_prefix(PREFIX)?.strip_suffix(SUFFIX)?;
    NaiveDate::parse_from_str(date, "%Y-%m-%d").ok()
}

pub(crate) async fn blocking<T: Send + 'static>(
    work: impl FnOnce() -> Result<T, BackupError> + Send + 'static,
) -> Result<T, BackupError> {
    tauri::async_runtime::spawn_blocking(work)
        .await
        .map_err(|e| BackupError::Failed(e.to_string()))?
}
