//! Traits que cruzan varias tareas: cada uno tiene un adaptador real y, en los tests, uno falso.
//! Los traits propios del sistema (ventana activa, audio, voz…) los agrega la tarea que los usa.

use std::time::SystemTime;

use async_trait::async_trait;
use serde_json::Value;
use uuid::Uuid;

use crate::core::command::Command;
use crate::core::module::ModuleSpec;

#[derive(Debug, thiserror::Error)]
pub enum PortError {
    /// Sin internet, sin sesión o la app no responde: lo pendiente va a la cola (RF-38, RF-39).
    #[error("no disponible: {0}")]
    Unavailable(String),
    #[error("{0}")]
    Failed(String),
}

/// Claude: convierte una frase en un comando de alguno de los módulos encendidos.
#[async_trait]
pub trait Interpreter: Send + Sync {
    async fn interpret(&self, text: &str, modules: &[&ModuleSpec]) -> Result<Command, PortError>;
}

/// Una app (HomeFund, Nodex…). Debe usar `command.id` para no aplicar dos veces el mismo comando.
#[async_trait]
pub trait ModuleConnector: Send + Sync {
    fn module(&self) -> &'static str;
    async fn execute(&self, command: &Command) -> Result<Value, PortError>;
}

/// Almacenamiento local: outbox (comandos confirmados), historial y cola de texto sin interpretar.
#[async_trait]
pub trait Store: Send + Sync {
    async fn push_outbox(&self, command: &Command) -> Result<(), PortError>;
    async fn pending_outbox(&self) -> Result<Vec<Command>, PortError>;
    /// Sale del outbox y queda en el historial.
    async fn mark_sent(&self, id: Uuid) -> Result<(), PortError>;
    async fn push_queue(&self, text: &str) -> Result<(), PortError>;
    async fn take_queue(&self) -> Result<Vec<String>, PortError>;
}

pub trait SecretStore: Send + Sync {
    fn get(&self, key: &str) -> Result<Option<String>, PortError>;
    fn set(&self, key: &str, value: &str) -> Result<(), PortError>;
    fn delete(&self, key: &str) -> Result<(), PortError>;
}

pub trait Notifier: Send + Sync {
    fn notify(&self, title: &str, body: &str) -> Result<(), PortError>;
}

pub trait Clock: Send + Sync {
    fn now(&self) -> SystemTime;
}
