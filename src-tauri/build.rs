use std::{env, fs, path::Path};

// Cada comando de Tauri se declara aquí y se permite por ventana en capabilities/ (RNF-08).
// Uno por línea, para que dos ramas que agregan comandos no choquen en la misma línea.
#[rustfmt::skip]
const COMMANDS: &[&str] = &[
    "list_modules",
    "set_module_enabled",
];

fn main() {
    for lang in ["es", "en"] {
        merge_texts(lang);
    }
    tauri_build::try_build(
        tauri_build::Attributes::new()
            .app_manifest(tauri_build::AppManifest::new().commands(COMMANDS)),
    )
    .expect("falló tauri-build");
}

/// Junta `ui/i18n/<lang>/<área>.json` en `{ "<área>": {...} }` para que Rust use los mismos
/// textos que la interfaz sin una lista de archivos que cada tarea tenga que tocar.
fn merge_texts(lang: &str) {
    let dir = Path::new("../ui/i18n").join(lang);
    println!("cargo:rerun-if-changed={}", dir.display());
    let areas: Vec<String> = fs::read_dir(&dir)
        .expect("falta ui/i18n")
        .map(|entry| entry.unwrap().path())
        .filter(|path| path.extension().is_some_and(|ext| ext == "json"))
        .map(|path| {
            let area = path.file_stem().unwrap().to_str().unwrap();
            format!("{area:?}: {}", fs::read_to_string(&path).unwrap())
        })
        .collect();
    let out = Path::new(&env::var("OUT_DIR").unwrap()).join(format!("{lang}.json"));
    fs::write(out, format!("{{{}}}", areas.join(","))).unwrap();
}
