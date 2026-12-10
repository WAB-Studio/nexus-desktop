// "Hey Nexus" (RF-44). Mirrors `wake` in Rust: the event the listener sends when it hears the word.
import { listen } from "@tauri-apps/api/event";

export const onWakeWordHeard = (handler: (score: number) => void) =>
  listen<{ score: number }>("wake-word-heard", (event) => handler(event.payload.score));
