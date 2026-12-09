import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  root: "ui",
  plugins: [react()],
  // Tauri expects a fixed port and its errors kept on the console.
  clearScreen: false,
  server: { port: 1420, strictPort: true, watch: { ignored: ["**/src-tauri/**"] } },
  build: {
    outDir: "../dist",
    emptyOutDir: true,
    // One page per window kind: the meeting prompt doesn't load the main window.
    rollupOptions: { input: ["ui/index.html", "ui/meeting-prompt.html"] },
  },
});
