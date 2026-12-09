// Cada comando de Tauri se declara aquí y se permite por ventana en capabilities/ (RNF-08).
const COMMANDS: &[&str] = &["list_modules", "set_module_enabled"];

fn main() {
    tauri_build::try_build(
        tauri_build::Attributes::new()
            .app_manifest(tauri_build::AppManifest::new().commands(COMMANDS)),
    )
    .expect("falló tauri-build");
}
