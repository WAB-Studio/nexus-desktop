//! RF-44: the meeting copilot. While a meeting records, its live transcript (both channels, the others and me), an
//! alert with a short chime when someone asks me something, a suggested answer streamed from Claude under it, and
//! questions about the meeting answered from its transcript so far. Each meeting recording at once has its own.

pub mod assist;
pub mod board;
pub mod gate;
pub mod run;
