//! One folder per app (homefund/, nodex/…) with its `spec()`; all of them are registered here.
//! Its display name goes in `ui/i18n/{es,en}/<id>.json` as `name`.

pub mod homefund;
pub mod meetings;
pub mod nodex;
pub mod rules_file;
pub mod timelog;

use std::path::Path;

use crate::core::registry::ModuleRegistry;

/// `config_dir` holds the person's editable rules files, `rules/<module>/`.
pub fn registry(config_dir: &Path) -> ModuleRegistry {
    let mut registry = ModuleRegistry::default();
    registry.register(homefund::spec(rules_file::load(
        &config_dir.join("rules/homefund/rules.md"),
        homefund::DEFAULT_RULES,
    )));
    registry.register(meetings::spec());
    registry.register(nodex::spec(rules_file::load(
        &config_dir.join("rules/nodex/rules.md"),
        nodex::DEFAULT_RULES,
    )));
    registry
}
