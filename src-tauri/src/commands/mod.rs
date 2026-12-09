//! Comandos de Tauri, un archivo por área: solo traducen entre la interfaz y el núcleo.
//! Un comando nuevo va en `build.rs` (COMMANDS), en `lib.rs` (generate_handler) y en
//! `capabilities/<área>.json` de las ventanas que lo usan (RNF-08).

pub mod modules;
