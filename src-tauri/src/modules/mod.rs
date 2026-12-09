//! One folder per app (homefund/, nodex/…) with its `spec()`; all of them are registered here.
//! Its display name goes in `ui/i18n/{es,en}/<id>.json` as `name`.

pub mod meetings;
pub mod timelog;

use crate::core::registry::ModuleRegistry;

pub fn registry() -> ModuleRegistry {
    let mut registry = ModuleRegistry::default();
    registry.register(meetings::spec());
    registry
}
