# Decisiones

Decisiones de diseño y patrones elegidos. Lo que está aquí se usa en todo el código. El integrador agrega los
patrones que elige al mezclar.

| Fecha | Decisión | Por qué |
| --- | --- | --- |
| 2026-12-09 | Arquitectura: mezcla pragmática de hexagonal, DDD y clean; traits solo donde cambia la implementación | Hexagonal purista agrega capas que no pagan |
| 2026-12-09 | Si una librería madura resuelve algo, se usa en vez de escribirlo | Menos código propio que mantener |
| 2026-12-09 | Ramas del tamaño que pide la tarea; el integrador estandariza | Partir a la fuerza deja código a medias |
| 2026-12-09 | Un solo crate en `src-tauri/`; `core/`, `ports/`, `modules/` (y luego `adapters/`, `testing/`) son módulos Rust en `src-tauri/src/`, creados por la tarea que los usa | Un workspace de varios crates no paga a este tamaño |
| 2026-12-09 | Interfaz en `ui/` (raíz de Vite, salida en `dist/`); subcarpetas `bar/`, `cards/`… las crea la tarea que las llena | Sigue el árbol de `SPEC.md` |
| 2026-12-09 | Versiones fijadas: `rust-toolchain.toml` (1.100.1 con clippy y rustfmt), `.nvmrc` (22, como el CI) y `package-lock.json` | Mismo compilador en todos los worktrees y en el CI; rustup instala solo la versión del archivo |
| 2026-12-09 | `.gitattributes` con `* text=auto eol=lf` y binarios marcados | Sin ruido de CRLF entre trabajadores |
| 2026-12-09 | `Command { id: Uuid, module, action, payload: Value }`; el nombre tipado es `module.action` (`homefund.expense`); el `id` es la llave de idempotencia del outbox | Un id por comando para que un reintento no duplique |
| 2026-12-09 | Cada módulo declara un `ModuleSpec` (id, acciones con su JSON Schema, reglas, vista) en `modules/<app>/` y se registra en `modules::registry()`; entra según `enabled_by_default` y `set_enabled` lo cambia | Encender/apagar es un interruptor del registro |
| 2026-12-09 | Validación con `jsonschema`; los esquemas se compilan al registrar (uno inválido falla al arrancar). La tarjeta lista los campos en el orden del esquema (`serde_json` con `preserve_order`) | Nada llega a una app sin pasar por su esquema |
| 2026-12-09 | Traits en `ports/` con `async-trait` (para usarlos como `dyn`): `Interpreter`, `ModuleConnector`, `Store`, `SecretStore`, `Notifier`, `Clock`; un solo `PortError` (`Unavailable` → cola, `Failed`) | Los paralelos implementan contra las mismas firmas |
| 2026-12-09 | Núcleo↔interfaz por área: comandos de Tauri en `src-tauri/src/commands/<área>.rs` (finos, sin lógica) y eventos con nombre en una constante (`modules-changed`); en la interfaz, todo pasa por `ui/api/<área>.ts` con los tipos copiados a mano de Rust. Un comando nuevo toca solo una línea en `commands/mod.rs` (si el área es nueva), `build.rs` (`COMMANDS`) y `lib.rs` (`generate_handler!`), una por línea con coma final | Cada tarea escribe en sus propios archivos; los compartidos solo reciben una línea |
| 2026-12-09 | Errores hacia la interfaz como `{ code, detail }` (`serde(tag, content)`); la interfaz traduce el `code` | Ningún texto de error fijo en Rust llega a la pantalla |
| 2026-12-09 | Capacidades mínimas (RNF-08): cada comando nuevo se agrega a `COMMANDS` en `build.rs` y su `allow-<comando>` a `capabilities/<área>.json`, que nombra las ventanas que lo usan (Tauri junta todas las capabilities) | Ninguna vista ve un comando que no necesita, y dos tareas no editan el mismo JSON |
| 2026-12-09 | i18n: `i18next` + `react-i18next` con un archivo por área, `ui/i18n/{es,en}/<área>.json` (claves `<área>.*`, cargados con `import.meta.glob`); idioma del sistema, lo que no sea español va en inglés. Rust (bandeja, avisos) lee los mismos archivos: `build.rs` los junta y `i18n.rs` los incluye, con `sys-locale`. Nombre visible de cada módulo: `<id>.name` en `<id>.json` | Una sola fuente de textos sin un JSON que todas las tareas editen; Vitest compara las claves |
| 2026-12-09 | Tema: `ui/theme/tokens.css` (colores claro/oscuro por `prefers-color-scheme`, radios, sombras, espaciados, tipografía) y `ui/theme/base.css` para el `body` | RNF-13 |
| 2026-12-09 | La app arranca en la bandeja (menú: Salir); la ventana `main` existe oculta hasta que T02/T11 decidan qué mostrar | Tauri necesita una ventana para cargar la interfaz |
| 2026-12-09 | Tests de Rust de flujos en `src-tauri/tests/` con `tauri::async_runtime::block_on` y fakes en el mismo archivo hasta que exista `testing/` | Sin dependencias de test extra |
| 2026-12-09 | Paquete solo NSIS (`bundle.targets`); T23 lo revisa | MSI necesita WiX y no aporta para uso personal |
| 2026-12-09 | El CI corre `cargo fmt --check` y `cargo clippy --all-targets -- -D warnings` en `src-tauri`, con la configuración por defecto de rustfmt y clippy; Node sale de `.nvmrc` | Las ramas paralelas llegan con el mismo formato y sin avisos, y el integrador no estandariza a mano |
| 2026-12-09 | Tokens también para anchos de línea de foco y bordes (`--focus-width`); ningún `px` fuera de `tokens.css` | RNF-13 |
| 2026-12-09 | Por decisión de Wilson: HomeFund, Nodex, TimeLog y WordBook arrancan encendidos; Reuniones (`meetings`) y studyAid apagados hasta activarlos en Configuración (`ModuleSpec.enabled_by_default`) | Lo pesado (grabar, arrancar studyAid) no corre sin pedirlo |
