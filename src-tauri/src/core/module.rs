use serde::Serialize;
use serde_json::Value;

/// Lo que cada app declara para entrar al registro.
#[derive(Debug, Clone)]
pub struct ModuleSpec {
    pub id: &'static str,
    pub actions: Vec<ActionSpec>,
    /// Reglas por defecto que se le pasan a Claude (RF-41).
    pub rules: &'static str,
    pub view: ModuleView,
    /// Reuniones y studyAid arrancan apagados hasta activarlos en Configuración.
    pub enabled_by_default: bool,
}

#[derive(Debug, Clone)]
pub struct ActionSpec {
    pub name: &'static str,
    /// JSON Schema del payload; todo comando de esta acción se valida contra él.
    pub schema: Value,
}

/// Qué se muestra en la ventana completa al elegir el módulo (RF-08).
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum ModuleView {
    Web { url: &'static str },
    Native,
}
