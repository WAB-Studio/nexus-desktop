import { fileURLToPath } from "node:url";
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
    // One page per window: the bar loads only its own code.
    rolldownOptions: {
      input: {
        main: fileURLToPath(new URL("ui/index.html", import.meta.url)),
        bar: fileURLToPath(new URL("ui/bar.html", import.meta.url)),
      },
    },
  },
});
