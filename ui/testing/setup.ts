import { mockWindows } from "@tauri-apps/api/mocks";

// jsdom lays nothing out.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

// What asks for its own window finds the main one.
if (globalThis.window) mockWindows("main");
