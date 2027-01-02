import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const repo = fileURLToPath(new URL(".", import.meta.url));

// Nexus web: the page of `ui/web`, under the address studyAid's server has its API at.
export default defineConfig({
  root: "ui/web",
  base: "/nexus/",
  // Nexus's own, with what a browser installs (the manifest and its icons): the canvas's letters are served from there.
  publicDir: `${repo}ui/public`,
  plugins: [react()],
  // While it is written, the API is of a server on this PC (studyAid's `npm run dev:fixtures`).
  server: { port: 1430, strictPort: true, fs: { allow: [repo] }, proxy: { "/api": process.env.NEXUS_WEB_API ?? "http://127.0.0.1:4317" } },
  // No asset inlined, as in vite.config.ts: its CSP refuses them too.
  build: { outDir: `${repo}dist-web`, emptyOutDir: true, assetsInlineLimit: 0 },
});
