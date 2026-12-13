//! One folder per app (homefund/, nodex/…) with its `spec()`; all of them are registered here.
//! Its display name goes in `ui/i18n/{es,en}/<id>.json` as `name`.

pub mod backup;
pub mod focus;
pub mod homefund;
pub mod meetings;
pub mod nodex;
pub mod pc;
pub mod reminders;
pub mod rules_file;
pub mod studyaid;
pub mod timelog;
pub mod wordbook;

use std::path::Path;
use std::sync::Arc;

use tauri::{App, Manager};

use crate::adapters::deepgram::{self, Deepgram};
use crate::adapters::mcp::McpConnector;
use crate::adapters::session::Session;
use crate::core::outbox::Outbox;
use crate::core::registry::ModuleRegistry;
use crate::core::reminders::Reminders;
use crate::ports::SecretStore;

/// The rules file each app module passes to Claude, in `rules/<module>/`.
pub const RULES_FILE: &str = "rules.md";

/// The rules shipped with Nexus for `<module>/<file>` (RF-41: "Restore default").
pub fn default_rules(module: &str, file: &str) -> Option<&'static str> {
    Some(match (module, file) {
        (homefund::ID, RULES_FILE) => homefund::DEFAULT_RULES,
        (nodex::ID, RULES_FILE) => nodex::DEFAULT_RULES,
        (timelog::ID, RULES_FILE) => timelog::DEFAULT_RULES,
        (timelog::ID, "exclude.txt") => timelog::rules::DEFAULT_EXCLUSIONS,
        (wordbook::ID, RULES_FILE) => wordbook::DEFAULT_RULES,
        (reminders::ID, RULES_FILE) => reminders::DEFAULT_RULES,
        _ => return None,
    })
}

/// `config_dir` holds the person's editable rules files, `rules/<module>/`.
pub fn registry(config_dir: &Path) -> ModuleRegistry {
    let mut registry = ModuleRegistry::default();
    // The sidebar's default order (RF-07): Meetings, the web apps, studyAid.
    registry.register(meetings::spec());
    registry.register(homefund::spec(rules_file::load(
        &config_dir.join("rules/homefund/rules.md"),
        homefund::DEFAULT_RULES,
    )));
    registry.register(nodex::spec(rules_file::load(
        &config_dir.join("rules/nodex/rules.md"),
        nodex::DEFAULT_RULES,
    )));
    registry.register(timelog::spec(rules_file::load(
        &config_dir.join("rules/timelog/rules.md"),
        timelog::DEFAULT_RULES,
    )));
    registry.register(wordbook::spec(rules_file::load(
        &config_dir.join("rules/wordbook/rules.md"),
        wordbook::DEFAULT_RULES,
    )));
    registry.register(studyaid::spec());
    registry.register(focus::spec());
    registry.register(pc::spec());
    registry.register(reminders::spec(rules_file::load(
        &config_dir.join("rules/reminders/rules.md"),
        reminders::DEFAULT_RULES,
    )));
    registry
}

/// Each app module's confirmed commands leave through its MCP server. Runs after the outbox and the session.
pub fn connect(app: &App) {
    let outbox = app.state::<Arc<Outbox>>();
    let mcp = app.state::<Session>().mcp.clone();
    // Meetings transcribe through Deepgram, whose address follows the test MCP's fakes like the apps'.
    let secrets = app.state::<Arc<dyn SecretStore>>().inner().clone();
    // Once per start, so an update that loses the key shows in the log (a read failure is logged as a warning).
    if let Ok(key) = deepgram::saved_key(secrets.as_ref()) {
        log::info!(
            "Deepgram key at start: {}",
            if key.is_some() { "saved" } else { "none" }
        );
    }
    app.manage(Deepgram::new(secrets, mcp.clone()));
    // Also managed: the Inbox and the alerts read HomeFund through it.
    let homefund = Arc::new(homefund::HomeFundConnector::new(mcp.clone()));
    outbox.connect(homefund.clone());
    app.manage(homefund);
    outbox.connect(Arc::new(nodex::NodexConnector::new(mcp.clone())));
    outbox.connect(Arc::new(focus::runtime::FocusConnector(
        app.handle().clone(),
    )));
    // Read-only: registering it declares TimeLog's tools for questions (RF-24).
    outbox.connect(Arc::new(McpConnector::new(
        timelog::ID,
        timelog::TOOLS,
        mcp.clone(),
    )));
    outbox.connect(Arc::new(McpConnector::new(
        wordbook::ID,
        wordbook::TOOLS,
        mcp,
    )));
    // RF-71, RF-73: the PC's cards are done on this PC; RF-72: a recording started or stopped from the bar.
    outbox.connect(Arc::new(pc::connector::PcConnector(app.handle().clone())));
    outbox.connect(Arc::new(meetings::from_bar::MeetingsConnector(
        app.handle().clone(),
    )));
    // RF-62: reminders are saved on this PC.
    let saved = app.state::<Arc<Reminders>>().inner().clone();
    outbox.connect(Arc::new(reminders::connector::ReminderConnector(saved)));
}
