//! Una carpeta por app (homefund/, nodex/…) con su `spec()`; aquí se registran todas.
//! Su nombre visible va en `ui/i18n/{es,en}/<id>.json` como `name`.

use crate::core::registry::ModuleRegistry;

pub fn registry() -> ModuleRegistry {
    // Cada tarea de módulo agrega su línea: `registry.register(homefund::spec());`
    ModuleRegistry::default()
}
