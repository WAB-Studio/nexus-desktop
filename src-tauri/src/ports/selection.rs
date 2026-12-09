use super::PortError;

/// The text selected in the app in front, with what surrounds it so the sentence it sits in can be cut out (RF-26).
/// Lives only while the bar's phrase is built: never stored or logged.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Selection {
    pub text: String,
    /// Up to a few hundred characters right before and after the selection; empty when the app doesn't expose them.
    pub before: String,
    pub after: String,
}

/// Reads the selection of whatever app has the focus. `None`: nothing selected.
pub trait SelectionReader {
    fn read(&self) -> Result<Option<Selection>, PortError>;
}
