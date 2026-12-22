//! What studyAid's agents look at before the student does: a section of the manual, the courses' logos. A page of Nexus's
//! own draws them with the components the student sees, in the window `LABEL`, which never shows; its picture goes to the
//! agent through the local proxy.

use std::sync::Mutex;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};
use tokio::sync::oneshot;
use tokio::time::{sleep, timeout};

use crate::adapters::studyaid::StudyAidError;
use crate::adapters::windows::webview_picture;

/// Its page is `studyaid-draw.html` (capabilities/studyaid_draw.json).
pub const LABEL: &str = "studyaid-draw";
/// Its size in CSS pixels: the manual's column fits, as in the main window.
const WIDTH: f64 = 900.0;
const HEIGHT: f64 = 900.0;
/// From the agent's call to its picture, the wait for another one included. The sidecar gives up after 40 s.
const LIMIT: Duration = Duration::from_secs(35);
/// An agent looks, corrects and looks again.
const IDLE: Duration = Duration::from_secs(2 * 60);

#[derive(Debug, Clone, Copy, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Kind {
    /// A section, with its fonts, formulas and diagrams.
    Blocks,
    /// As `<img>`: an agent's SVG may hold anything.
    Logos,
}

/// What the page draws.
#[derive(Debug, Clone, Serialize)]
pub struct Drawing {
    pub kind: Kind,
    /// The agent's, as its tool gave it.
    pub input: Value,
}

/// A drawing as its page gets it.
#[derive(Debug, Clone, Serialize)]
pub struct Asked {
    /// Goes back with its answer: an earlier page may still answer.
    id: u64,
    #[serde(flatten)]
    drawing: Drawing,
}

/// What the page answers once it is all there: its size in CSS pixels, or why it could not.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Drawn {
    Size { width: u32, height: u32 },
    Failed(String),
}

#[derive(Default)]
pub struct Drawings {
    /// One at a time: there is one window.
    turn: tokio::sync::Mutex<()>,
    now: Mutex<Now>,
}

#[derive(Default)]
struct Now {
    /// The last one's id.
    id: u64,
    asked: Option<(Drawing, oneshot::Sender<Drawn>)>,
}

/// A PNG, for the proxy's `/draw/…`.
pub async fn picture(app: &AppHandle, drawing: Drawing) -> Result<Vec<u8>, StudyAidError> {
    let kind = drawing.kind;
    let drawings = app.state::<Drawings>();
    let _closes = ClosesLater(app);
    let drawn = async {
        let _turn = drawings.turn.lock().await;
        draw(app, &drawings, drawing).await
    };
    let made = timeout(LIMIT, drawn).await;
    match made.unwrap_or_else(|_| Err("it took too long".into())) {
        Ok(png) => {
            log::info!("studyAid: {kind:?} drawn, {} KB", png.len() / 1024);
            Ok(png)
        }
        Err(e) => {
            log::warn!("studyAid: {kind:?} not drawn: {e}");
            Err(StudyAidError::Failed)
        }
    }
}

async fn draw(
    app: &AppHandle,
    drawings: &Drawings,
    drawing: Drawing,
) -> Result<Vec<u8>, Box<dyn std::error::Error + Send + Sync>> {
    let (answer, drawn) = oneshot::channel();
    {
        let mut now = drawings.now.lock().unwrap();
        now.id += 1;
        now.asked = Some((drawing, answer));
    }
    // Its page starts anew for each: nothing of another one is in it.
    match app.get_webview_window(LABEL) {
        Some(window) => window.reload()?,
        None => open(app).await?,
    }
    match drawn.await? {
        Drawn::Size { width, height } => {
            let window = app.get_webview_window(LABEL).ok_or("its window is gone")?;
            Ok(webview_picture::of(&window, width, height).await?)
        }
        Drawn::Failed(why) => Err(why.into()),
    }
}

/// On the main thread, as every window; it answers once the window is there.
async fn open(app: &AppHandle) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    let (opened, there) = oneshot::channel();
    let handle = app.clone();
    app.run_on_main_thread(move || {
        let page = WebviewUrl::App("studyaid-draw.html".into());
        let window = WebviewWindowBuilder::new(&handle, LABEL, page)
            .title(crate::i18n::text("app.name"))
            .inner_size(WIDTH, HEIGHT)
            .decorations(false)
            .skip_taskbar(true)
            .focused(false)
            .focusable(false)
            .visible(false)
            .build();
        let _ = opened.send(window.map(|_| ()));
    })?;
    Ok(there.await??)
}

/// Closes the window once nothing more is drawn. Dropped, since an agent that is stopped leaves its picture halfway.
struct ClosesLater<'a>(&'a AppHandle);

impl Drop for ClosesLater<'_> {
    fn drop(&mut self) {
        let app = self.0.clone();
        let last = app.state::<Drawings>().now.lock().unwrap().id;
        tauri::async_runtime::spawn(async move {
            sleep(IDLE).await;
            let drawings = app.state::<Drawings>();
            let _turn = drawings.turn.lock().await;
            if drawings.now.lock().unwrap().id == last
                && let Some(window) = app.get_webview_window(LABEL)
                && let Err(e) = window.destroy()
            {
                log::warn!("studyAid's drawing window not closed: {e}");
            }
        });
    }
}

/// The drawing its page was opened for.
pub fn drawing(app: &AppHandle) -> Result<Asked, StudyAidError> {
    let drawings = app.state::<Drawings>();
    let now = drawings.now.lock().unwrap();
    let (drawing, _) = now.asked.as_ref().ok_or(StudyAidError::Failed)?;
    Ok(Asked {
        id: now.id,
        drawing: drawing.clone(),
    })
}

/// Its page's answer to the drawing `id`; one no longer waited for is dropped.
pub fn drawn(app: &AppHandle, id: u64, drawn: Drawn) {
    let drawings = app.state::<Drawings>();
    let mut now = drawings.now.lock().unwrap();
    if now.id == id
        && let Some((_, answer)) = now.asked.take()
    {
        let _ = answer.send(drawn);
    }
}
