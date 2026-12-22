import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  root: "ui",
  plugins: [react()],
  // Tauri expects a fixed port and its errors kept on the console.
  clearScreen: false,
  server: { port: 1420, strictPort: true, watch: { ignored: ["**/src-tauri/**"] } },
  test: { setupFiles: "testing/setup.ts" },
  build: {
    outDir: "../dist",
    emptyOutDir: true,
    // Never inline an asset as a data: URL: the CSP (`default-src 'self'`) blocks them, which broke studyAid's small
    // logo while the bigger ones, emitted as files, showed.
    assetsInlineLimit: 0,
    // One page per window: each loads only its own code.
    rolldownOptions: {
      input: {
        main: fileURLToPath(new URL("ui/index.html", import.meta.url)),
        bar: fileURLToPath(new URL("ui/bar.html", import.meta.url)),
        "meeting-prompt": fileURLToPath(new URL("ui/meeting-prompt.html", import.meta.url)),
        "tray-menu": fileURLToPath(new URL("ui/tray-menu.html", import.meta.url)),
        notice: fileURLToPath(new URL("ui/notice.html", import.meta.url)),
        "studyaid-draw": fileURLToPath(new URL("ui/studyaid-draw.html", import.meta.url)),
      },
    },
  },
});
