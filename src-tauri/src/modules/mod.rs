//! One folder per app (homefund/, nodex/…) with its `spec()`; all of them are registered here.
//! Its display name goes in `ui/i18n/{es,en}/<id>.json` as `name`.

pub mod timelog;

use crate::core::registry::ModuleRegistry;

pub fn registry() -> ModuleRegistry {
    // Each module task adds its line: `registry.register(homefund::spec());`
    ModuleRegistry::default()
}
