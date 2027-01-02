//! Qwen3-TTS (RF-35): llama.cpp's server as a child process, started when something is to be said and let go a while after
//! the last; on the graphics card, or on the processor of a PC whose card has no room, which only says what nobody waits for. Each
//! voice is cloned from a clip of a few seconds, which studyAid's server gives.

pub mod pace;
pub mod pack;

use std::fs;
use std::io::{BufRead, BufReader};
use std::ops::Range;
use std::path::PathBuf;
use std::process::Command;
use std::sync::atomic::{AtomicBool, AtomicU8, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::thread;
use std::time::Duration;

use base64::Engine as _;
use base64::engine::general_purpose::STANDARD as BASE64;
use serde_json::json;
use sha2::{Digest, Sha256};
use tokio::sync::watch;

use crate::adapters::download::{self, Running};
use crate::adapters::local_server::LocalServer;
use crate::adapters::resident::Resident;
use crate::adapters::speaking::{Clip, QwenTurn, loud, safe};
use crate::adapters::wait;
use crate::ports::PortError;

/// From here up a card has the 4.5 GB it needs free with Windows and a browser on it, and Qwen runs on it.
#[cfg(windows)]
const OFFERED_MB: u64 = 5_600;
/// The card's memory that must be free for it to start: it takes 3.9 GB. Whisper's server, when dictation has the card
/// too, takes another 1.2 GB of what is left.
pub const NEEDED_MB: u64 = 4_500;
/// The PC's memory that must be free for it to start on the processor: it takes 4.8 GB, and the largest Whisper
/// model another 1.2 when the student speaks. With less, Windows would take memory from what they have open.
pub const NEEDED_RAM_MB: u64 = 6_144;
/// The least that Windows 11 asks for itself: a PC without both never has the other free.
const WINDOWS_RAM_MB: u64 = 4_096;
/// Measured at 5 s to the first word, 3 of them until the server answers.
const STARTUP: Duration = Duration::from_secs(60);
/// On the card a piece takes at most ~5 s: much longer means it hung. On the processor nobody waits, the PC may sleep
/// meanwhile, and it can be cut.
const REQUEST: Duration = Duration::from_secs(40);
/// On the processor, unless it may take all of it, and always one fewer than its cores: reading the memory is what bounds
/// it, and with 4 it is only 4 % faster.
const MOST_THREADS: usize = 3;
/// On the card it stays between two exercises: starting again would be felt at the next word. On the processor, only from
/// one thing to say to the next: its memory is for others.
const IDLE: [Duration; 2] = [Duration::from_secs(60), Duration::from_secs(600)];
/// What the model speaks.
const LANGUAGES: [&str; 10] = ["zh", "en", "de", "it", "pt", "es", "ja", "ko", "fr", "ru"];
/// A second of its sound, and of its frames.
const RATE: usize = 24_000;
const FRAMES: f64 = 12.5;
/// 41 s, the most it makes at once.
const MOST_FRAMES: u32 = 512;
/// The most letters it gets at once, about 15 s of speech.
const PIECE: usize = 200;
/// Between two of those, as between two sentences.
const PAUSE_SECONDS: f64 = 0.4;
/// The same words sound the same again.
const SEED: u32 = 7;

pub struct Qwen {
    pub dir: PathBuf,
    pub download: Running,
    /// How much of it is here.
    pub percent: AtomicU8,
    /// Where the Visual C++ runtime is, for a PC without its own.
    runtime: PathBuf,
    /// By `server`.
    held: OnceLock<Resident<LocalServer>>,
    /// The student did not choose Piper.
    chosen: AtomicBool,
    /// Why Piper speaks for the rest of the session.
    failure: Mutex<Option<String>>,
    /// It runs on the card, and not on the processor.
    card: OnceLock<bool>,
    /// On the processor, all of it.
    full: AtomicBool,
    /// How slow the processor is for it (`pace.rs`), out of the student's way and in `full`.
    pace: [OnceLock<Option<f64>>; 2],
    /// Changes to cut what it says on the processor, which may take minutes.
    cuts: watch::Sender<()>,
}

impl Qwen {
    pub fn new(dir: PathBuf, runtime: PathBuf) -> Self {
        // What a download cut by closing the app left.
        download::discard_parts(&dir);
        crate::adapters::pack::discard_parts(&dir.join(pack::PROGRAM));
        Self {
            dir,
            download: Running::default(),
            percent: AtomicU8::default(),
            runtime,
            held: OnceLock::new(),
            chosen: AtomicBool::new(true),
            failure: Mutex::default(),
            card: OnceLock::new(),
            full: AtomicBool::default(),
            pace: Default::default(),
            cuts: watch::Sender::default(),
        }
    }

    /// The card of this PC that has room for it, by its name.
    #[cfg(windows)]
    pub fn best_card() -> Option<String> {
        let gpu = crate::adapters::windows::gpu::best()?;
        (gpu.vram_mb >= OFFERED_MB).then_some(gpu.name)
    }

    #[cfg(not(windows))]
    pub fn best_card() -> Option<String> {
        None
    }

    pub fn on_card(&self) -> bool {
        *self.card.get_or_init(|| Self::best_card().is_some())
    }

    fn server(&self) -> &Resident<LocalServer> {
        let idle = || Resident::idle(IDLE[usize::from(self.on_card())]);
        self.held.get_or_init(idle)
    }

    /// Where it speaks now, if it does (`Abilities`, `app/shared/work.ts`): on a card only while there is room for it.
    pub fn speaks_on(&self) -> Option<&'static str> {
        if !self.ready() {
            return None;
        }
        match self.on_card() {
            true => (self.server().held() || Self::card_has_room()).then_some("card"),
            false => Some("processor"),
        }
    }

    #[cfg(windows)]
    fn card_has_room() -> bool {
        let card = crate::adapters::windows::gpu::best();
        matches!(card.and_then(|card| card.free_mb()), Some(NEEDED_MB..))
    }

    #[cfg(not(windows))]
    fn card_has_room() -> bool {
        false
    }

    /// The seconds that a second of sound takes on a processor that is slow for it. Blocking: the first time it is timed, in
    /// under 2 s, which needs nothing of Qwen here.
    pub fn slow(&self) -> Option<f64> {
        let pace =
            self.pace[usize::from(self.full())].get_or_init(|| pace::estimate(self.threads()));
        pace.filter(|pace| *pace > pace::SLOW)
    }

    pub fn full(&self) -> bool {
        self.full.load(Ordering::SeqCst)
    }

    /// From the next time it starts.
    pub fn set_full(&self, full: bool) {
        self.full.store(full, Ordering::SeqCst);
    }

    /// On the processor.
    fn threads(&self) -> usize {
        let cores = num_cpus::get_physical();
        match self.full() {
            true => cores,
            false => cores.saturating_sub(1).clamp(1, MOST_THREADS),
        }
    }

    /// Whether it may start on the processor now.
    fn has_memory(&self) -> bool {
        ram_mb().is_some_and(|(free, _)| free >= NEEDED_RAM_MB)
    }

    /// The same, or it has.
    pub fn may_start(&self) -> bool {
        self.server().held() || self.has_memory()
    }

    /// Whether it ever will, with the rest closed.
    pub fn has_enough_memory(&self) -> bool {
        ram_mb().is_some_and(|(_, total)| total >= NEEDED_RAM_MB + WINDOWS_RAM_MB)
    }

    /// Either way an earlier failure is forgotten, so choosing it again tries again.
    pub fn choose(&self, chosen: bool) {
        self.chosen.store(chosen, Ordering::SeqCst);
        self.failure.lock().unwrap().take();
        if !chosen {
            self.cut();
            self.rest();
        }
    }

    pub fn chosen(&self) -> bool {
        self.chosen.load(Ordering::SeqCst)
    }

    pub fn failure(&self) -> Option<String> {
        self.failure.lock().unwrap().clone()
    }

    /// Starts it on the card ahead of what will be said, which then waits half a second and not five. Blocking.
    pub fn prepare(&self) {
        if !self.ready() || !self.on_card() {
            return;
        }
        // The card's driver builds its programs at the first words, whatever they are.
        let first = json!({ "input": "One.", "lang": "en", "n_predict": 8 });
        let (_wanted, mut forever) = watch::channel(());
        let ready = self.server().with(
            |server| server.running(),
            || {
                self.start().and_then(|server| {
                    self.request(&server, &first, &mut self.cuts(), &mut forever)
                        .map(|_| server)
                })
            },
            |_| Ok(()),
        );
        if let Err(e) = ready {
            self.failed(&e);
        }
    }

    /// What it says on the processor is not wanted any more.
    pub fn cut(&self) {
        if !self.on_card() {
            self.cuts.send_replace(());
        }
    }

    /// To know of the next `cut`.
    pub fn cuts(&self) -> watch::Receiver<()> {
        self.cuts.subscribe()
    }

    /// Its memory is free now, once what is being said ends. Blocking.
    pub fn rest(&self) {
        self.server().release();
    }

    /// All of it, deleted. Blocking.
    pub fn remove(&self) -> Result<(), PortError> {
        self.cut();
        self.rest();
        crate::adapters::pack::remove(&self.dir)
    }

    /// It is the voice of this PC. Whether there is room for it is seen when it starts.
    pub fn ready(&self) -> bool {
        self.chosen() && pack::installed(&self.dir) && self.failure().is_none()
    }

    /// The voices of `turns` whose clip is not here.
    pub fn lacks<'a>(&self, turns: impl Iterator<Item = &'a QwenTurn>) -> Vec<&'a QwenTurn> {
        let mut lacking: Vec<_> = turns.filter(|turn| !self.clip(turn).is_file()).collect();
        lacking.sort_by_key(|turn| &turn.clip);
        lacking.dedup_by_key(|turn| &turn.clip);
        lacking
    }

    /// Keeps a voice's clip, only if it is the one of that SHA-256, in the place of the one it had.
    pub fn keep_clip(&self, spoken: &QwenTurn, clip: &[u8]) -> Result<(), PortError> {
        if download::hex(&Sha256::digest(clip)) != spoken.clip {
            return Err(PortError::Failed("a voice's clip is another".into()));
        }
        let file = self.clip(spoken);
        let (dir, part) = (file.with_file_name(""), file.with_extension("part"));
        fs::create_dir_all(&dir)
            .and_then(|()| fs::write(&part, clip))
            .and_then(|()| fs::rename(&part, &file))
            .map_err(|e| PortError::Failed(format!("a voice's clip: {e}")))?;
        for old in fs::read_dir(dir).into_iter().flatten().flatten() {
            let name = old.file_name().to_string_lossy().into_owned();
            let its = name
                .split_once('.')
                .is_some_and(|(voice, _)| voice == spoken.voice);
            if its && old.path() != file {
                let _ = fs::remove_file(old.path());
            }
        }
        Ok(())
    }

    /// `<voice>.<its SHA-256>.mp3`
    fn clip(&self, QwenTurn { voice, clip, .. }: &QwenTurn) -> PathBuf {
        let name = match safe(voice) && safe(clip) {
            true => format!("{voice}.{clip}.mp3"),
            false => "none".into(),
        };
        self.dir.join("clips").join(name)
    }

    /// llama.cpp's server, which finds there what it needs.
    fn program(&self) -> Command {
        let mut command = Command::new(self.dir.join(pack::PROGRAM).join(pack::SERVER));
        let path = std::env::var_os("PATH").unwrap_or_default();
        let paths = std::iter::once(self.runtime.clone()).chain(std::env::split_paths(&path));
        if let Ok(paths) = std::env::join_paths(paths) {
            command.env("PATH", paths);
        }
        #[cfg(windows)]
        std::os::windows::process::CommandExt::creation_flags(&mut command, 0x0800_0000); // CREATE_NO_WINDOW
        command
    }

    /// The card with the most memory, as the server calls it, while it has room.
    #[cfg(windows)]
    fn device(&self) -> Result<String, PortError> {
        let card = crate::adapters::windows::gpu::best();
        let free = card.as_ref().and_then(|card| card.free_mb());
        // Not a failure: a game may be open now and not later.
        let (Some(card), Some(NEEDED_MB..)) = (card, free) else {
            return Err(PortError::Unavailable(format!(
                "no room on the graphics card: {free:?} MB free"
            )));
        };
        let failed = |why: &str| PortError::Failed(format!("llama-server: {why}"));
        let listed = self.program().arg("--list-devices").output();
        let listed = listed.map_err(|e| failed(&e.to_string()))?;
        device_of(&String::from_utf8_lossy(&listed.stdout), &card.name)
            .map(Into::into)
            .ok_or_else(|| failed(&format!("it does not see {}", card.name)))
    }

    #[cfg(not(windows))]
    fn device(&self) -> Result<String, PortError> {
        Err(PortError::Unavailable("only on Windows".into()))
    }

    fn start(&self) -> Result<LocalServer, PortError> {
        let [model, mmproj] = pack::models(&self.dir);
        let mut command = self.program();
        command.arg("-m").arg(model).arg("-mm").arg(mmproj);
        if self.on_card() {
            // One card, whole: without it, it would quietly run on the processor or share the model out.
            command.args(["-dev", &self.device()?, "-ngl", "99", "-t", "4"]);
        } else if !self.has_memory() {
            // Not a failure: they may close something.
            return Err(PortError::Unavailable("no memory free for it".into()));
        } else {
            // At a low priority what the student does goes first.
            let priority = if self.full() { "0" } else { "-1" };
            command.args(["-dev", "none", "-t", &self.threads().to_string()]);
            command.args(["--prio", priority]);
        }
        command.args(["-np", "1", "-c", "1024", "--load-mode", "none", "--no-ui"]);
        let mut server = LocalServer::start("llama-server", command)?;
        let (stderr, last) = (server.stderr(), Arc::new(Mutex::new(String::new())));
        let said = last.clone();
        thread::spawn(move || {
            for line in BufReader::new(stderr).split(b'\n').map_while(Result::ok) {
                *said.lock().unwrap() = String::from_utf8_lossy(&line).trim().into();
            }
        });
        server
            .wait_ready(STARTUP)
            .map_err(|e| PortError::Failed(format!("{e}: {}", last.lock().unwrap())))?;
        Ok(server)
    }

    /// For the rest of the session Piper speaks, rather than each sound waiting for what does not work; unless it was only
    /// that there was no room now, or not for these words.
    fn failed(&self, error: &PortError) {
        if let PortError::Failed(why) = error {
            log::warn!("studyAid's voice: Qwen failed, Piper speaks: {why}");
            *self.failure.lock().unwrap() = Some(why.clone());
        }
    }

    fn request(
        &self,
        server: &LocalServer,
        body: &serde_json::Value,
        cut: &mut watch::Receiver<()>,
        unwanted: &mut watch::Receiver<()>,
    ) -> Result<Vec<f32>, PortError> {
        let bytes = wait(async {
            let mut request = reqwest::Client::new().post(server.url("/tts"));
            if self.on_card() {
                request = request.timeout(REQUEST);
            }
            let said = async {
                let response = request.json(body).send().await?;
                response.error_for_status()?.bytes().await
            };
            tokio::select! {
                said = said => Some(said),
                _ = cut.changed() => None,
                // Whoever wanted it has gone.
                _ = unwanted.changed() => None,
            }
        });
        let bytes = bytes.ok_or_else(|| PortError::Unavailable("it was cut".into()))?;
        let bytes = bytes.map_err(|e| match e.status() {
            // It refused these words; it goes on.
            Some(_) => PortError::Unavailable(format!("llama-server: {e}")),
            None => PortError::Failed(format!("llama-server: {e}")),
        })?;
        let (samples, _) = bytes.as_chunks();
        Ok(samples.iter().copied().map(f32::from_le_bytes).collect())
    }

    /// What this voice says, each piece at full loudness.
    fn samples(
        &self,
        server: &LocalServer,
        spoken: &QwenTurn,
        cut: &mut watch::Receiver<()>,
        unwanted: &mut watch::Receiver<()>,
    ) -> Result<Vec<f32>, PortError> {
        let clip = fs::read(self.clip(spoken));
        let clip = clip.map_err(|e| PortError::Unavailable(format!("a voice's clip: {e}")))?;
        let clip = BASE64.encode(clip);
        let mut samples = Vec::new();
        for piece in pieces(&spoken.text) {
            let frames = most_frames(&piece);
            let mut body = json!({
                "input": piece, "lang": primary(&spoken.language), "speaker_ref_b64": clip, "seed": SEED,
                "n_predict": frames, "response_format": "pcm",
            });
            if let Some(temperature) = spoken.temperature {
                body["temperature"] = temperature.into();
            }
            // It did not find where to end, and goes on with sounds that are no words.
            let ran_on = |said: &[f32]| {
                said.len() as f64 >= (f64::from(frames) - 1.0) / FRAMES * RATE as f64
            };
            let mut said = self.request(server, &body, cut, unwanted)?;
            if ran_on(&said) {
                // At the model's own temperature: at 0 it would say the same again.
                body["seed"] = (SEED + 1).into();
                body.as_object_mut().map(|body| body.remove("temperature"));
                said = self.request(server, &body, cut, unwanted)?;
            }
            if ran_on(&said) {
                return Err(PortError::Unavailable("it did not find the end".into()));
            }
            if !samples.is_empty() {
                samples.resize(samples.len() + (RATE as f64 * PAUSE_SECONDS) as usize, 0.0);
            }
            samples.extend(loud(words(&said).to_vec()));
        }
        Ok(samples)
    }
}

/// Deleted or changed: the server stops now (its folder can't be removed while it runs).
impl Drop for Qwen {
    fn drop(&mut self) {
        self.rest();
    }
}

impl Qwen {
    /// Each turn's sound, unless it is cut; `unwanted` changes, or is closed, when nobody wants it any more. Blocking.
    pub fn say(
        &self,
        turns: &[QwenTurn],
        cut: &mut watch::Receiver<()>,
        unwanted: &mut watch::Receiver<()>,
    ) -> Result<Vec<Clip>, PortError> {
        if let Some(turn) = self.lacks(turns.iter()).first() {
            let why = format!("the clip of {} is not here", turn.voice);
            return Err(PortError::Unavailable(why));
        }
        let since = [cut.clone(), unwanted.clone()];
        let over = || since.iter().any(|one| one.has_changed().unwrap_or(true));
        let clips = self.server().with(
            LocalServer::running,
            || match over() {
                // It must not start again: its folder may be being deleted.
                true => Err(PortError::Unavailable("it was cut".into())),
                false => self.start(),
            },
            |server| {
                let clip = |turn| {
                    let samples = self.samples(server, turn, cut, unwanted)?;
                    let rate = RATE;
                    Ok(Clip { rate, samples })
                };
                match turns.iter().map(clip).collect() {
                    // Not these words: the server goes on for the next ones.
                    Err(e @ PortError::Unavailable(_)) => Ok(Err(e)),
                    clips => clips.map(Ok::<Vec<_>, _>),
                }
            },
        );
        clips.inspect_err(|e| self.failed(e))?
    }
}

/// The PC's memory: what is free now and all there is.
#[cfg(windows)]
fn ram_mb() -> Option<(u64, u64)> {
    crate::adapters::windows::memory::free_and_total_mb()
}

#[cfg(not(windows))]
fn ram_mb() -> Option<(u64, u64)> {
    None
}

/// What the server calls `card`, out of its `--list-devices`: a laptop's integrated one may come before.
fn device_of<'a>(list: &'a str, card: &str) -> Option<&'a str> {
    // Windows and Vulkan may not agree on the marks.
    let plain = |name: &str| name.replace("(R)", "").replace("(TM)", "").to_lowercase();
    list.lines().find_map(|line| {
        let (device, listed) = line.trim().split_once(": ")?;
        let (name, _) = listed.rsplit_once(" (")?;
        (plain(name) == plain(card)).then_some(device)
    })
}

/// `zh` of `zh-TW`.
fn primary(language: &str) -> &str {
    language.split('-').next().unwrap_or(language)
}

/// 10 ms.
const FRAME: usize = RATE / 100;

/// The words, without the silence around them (up to some seconds) nor what the model may put before or after it: a click or
/// a breath, short or soft, and apart from everything.
fn words(samples: &[f32]) -> &[f32] {
    let power = |frame: &[f32]| frame.iter().map(|s| s * s).sum::<f32>() / frame.len() as f32;
    let power: Vec<f32> = samples.chunks(FRAME).map(power).collect();
    let loudest = power.iter().copied().fold(0.0, f32::max);
    // What sounds within 40 dB of the loudest, in parts at least 200 ms apart.
    let mut parts: Vec<(Range<usize>, f32)> = Vec::new();
    for (at, power) in power.into_iter().enumerate() {
        if power <= loudest * 1e-4 {
            continue;
        }
        match parts.last_mut() {
            Some((part, most)) if at - part.end < 20 => {
                part.end = at + 1;
                *most = most.max(power);
            }
            _ => parts.push((at..at + 1, power)),
        }
    }
    // Under 80 ms, or 28 dB softer than the words.
    let stray = |(part, most): &(Range<usize>, f32)| part.len() < 8 || *most < loudest * 1.6e-3;
    let first = parts.iter().position(|part| !stray(part));
    let last = parts.iter().rposition(|part| !stray(part));
    let (Some(first), Some(last)) = (first, last) else {
        return samples;
    };
    // The softest of the first and the last sound stays.
    let from = parts[first].0.start.saturating_sub(4) * FRAME;
    let to = (parts[last].0.end + 10) * FRAME;
    &samples[from..to.min(samples.len())]
}

/// A character of these scripts is a syllable or more.
fn syllabic(c: char) -> bool {
    matches!(c, '\u{3040}'..='\u{30ff}' | '\u{3400}'..='\u{9fff}' | '\u{ac00}'..='\u{d7a3}')
}

/// How long it takes to say, in letters.
fn letters(text: &str) -> usize {
    text.chars().map(|c| if syllabic(c) { 3 } else { 1 }).sum()
}

/// Far more than the words take at the slowest pace.
fn most_frames(text: &str) -> u32 {
    (((letters(text) as f64 / 5.0 + 3.0) * FRAMES) as u32).min(MOST_FRAMES)
}

/// The text in parts of whole sentences, each no longer than what it says well at once.
fn pieces(text: &str) -> Vec<String> {
    let mut pieces = vec![String::new()];
    let mut sentence = String::new();
    let mut rest = text.chars().peekable();
    while let Some(c) = rest.next() {
        sentence.push(c);
        // «3.14» goes on.
        let ends = match c {
            '。' | '？' | '！' | '\n' => true,
            '.' | '?' | '!' | '…' => rest.peek().is_none_or(|next| next.is_whitespace()),
            _ => rest.peek().is_none(),
        };
        if !ends {
            continue;
        }
        let last = pieces.last_mut().expect("never empty");
        match letters(last) + letters(&sentence) <= PIECE {
            true => last.push_str(&sentence),
            false => pieces.push(sentence.clone()),
        }
        sentence.clear();
    }
    let said = |piece: &&String| piece.contains(char::is_alphanumeric);
    let whole = |piece: &String| {
        let piece = piece.trim();
        // A word alone: said as one that ends there.
        let end = match piece.chars().last() {
            Some(c) if syllabic(c) => "。",
            Some(c) if c.is_alphanumeric() => ".",
            _ => "",
        };
        format!("{piece}{end}")
    };
    pieces.iter().filter(said).map(whole).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    /// RF-35: a word is heard at the press: the model often clicks, waits half a second and only then says it.
    #[test]
    fn a_word_comes_without_what_surrounds_it() {
        let sound = |ms: usize, loudness: f32| vec![loudness; RATE / 1_000 * ms];
        let said = [
            sound(30, 0.05),
            sound(450, 0.0),
            sound(300, 0.5),
            sound(120, 0.0),
            sound(60, 0.1),
        ];
        let after = [sound(900, 0.0), sound(200, 0.01)];
        let all = [said.concat(), after.concat()].concat();
        // 40 ms before it and 100 after; the last consonant, close to the rest, is its own.
        assert_eq!(
            words(&all).len(),
            RATE / 1_000 * (40 + 300 + 120 + 60 + 100)
        );
        assert_eq!(words(&sound(50, 0.0)).len(), RATE / 1_000 * 50);
    }

    /// RF-35: a voice that becomes another person's is downloaded again, and whose it was is not kept.
    #[test]
    fn a_voices_new_clip_takes_the_place_of_the_old_one() {
        let dir = std::env::temp_dir().join(format!("nexus-clips-{}", uuid::Uuid::new_v4()));
        let qwen = Qwen::new(dir.clone(), dir.clone());
        let keep = |voice: &str, bytes: &[u8]| {
            let spoken = QwenTurn {
                voice: voice.into(),
                clip: download::hex(&Sha256::digest(bytes)),
                text: String::new(),
                language: "ko-KR".into(),
                temperature: None,
            };
            qwen.keep_clip(&spoken, bytes).unwrap();
            qwen.clip(&spoken)
        };
        let (old, other) = (keep("ko-KR-m1", b"ours"), keep("ko-KR-m1-invented", b"x"));
        let new = keep("ko-KR-m1", b"a person's");
        assert!(new.is_file() && other.is_file() && !old.exists());
        fs::remove_dir_all(dir).unwrap();
    }

    /// RF-35: once it is cut it does not start again, as its folder may be being deleted or the student signing out.
    #[test]
    fn what_was_cut_does_not_start_it_again() {
        let nowhere = std::env::temp_dir().join("nexus-no-qwen");
        let qwen = Qwen::new(nowhere.clone(), nowhere);
        qwen.card.set(false).unwrap();
        let (_wanted, mut wanted) = watch::channel(());
        let mut why = |cut: &mut watch::Receiver<()>| {
            let said = qwen.say(&[], cut, &mut wanted);
            said.unwrap_err().to_string()
        };
        let mut cut = qwen.cuts();
        assert!(why(&mut cut).contains("did not start"));
        qwen.cut();
        assert!(why(&mut cut).contains("it was cut"));
    }

    /// RF-35: on a PC with two cards it runs on the one whose memory was measured, and on none when it can't.
    #[test]
    fn the_card_is_the_one_measured() {
        let laptop = "Available devices:\r\n  \
            Vulkan0: Intel(R) Iris(R) Xe Graphics (16168 MiB, 15360 MiB free)\r\n  \
            Vulkan1: NVIDIA GeForce RTX 4060 Laptop GPU (7957 MiB, 7180 MiB free)\r\n";
        let on = |card| device_of(laptop, card);
        assert_eq!(on("NVIDIA GeForce RTX 4060 Laptop GPU"), Some("Vulkan1"));
        assert_eq!(on("Intel Iris Xe Graphics"), Some("Vulkan0"));
        assert_eq!(on("NVIDIA GeForce RTX 4060"), None);
        assert_eq!(
            device_of(
                "Available devices:\r\n  (none)\r\n",
                "AMD Radeon RX 9070 XT"
            ),
            None
        );
    }

    /// RF-35: the model stops after 41 s, so a long passage goes to it in parts that lose nothing, cut where a sentence
    /// ends.
    #[test]
    fn a_long_text_is_said_in_whole_sentences() {
        let sentence = "She said that the 9.15 train was late, and nobody knew why. ";
        let parts = pieces(&sentence.repeat(9));
        assert_eq!(parts.len(), 3);
        assert_eq!(parts.join(" "), sentence.repeat(9).trim());
        assert!(
            parts
                .iter()
                .all(|part| letters(part) <= PIECE && part.ends_with("why."))
        );
        assert_eq!(pieces("水果"), ["水果。"]);
        assert_eq!(pieces("Good morning"), ["Good morning."]);
        assert!(pieces(" … ").is_empty());
    }
}
