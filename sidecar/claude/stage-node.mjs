// The installer ships the Node that builds the sidecar as Tauri's `externalBin` (`nexus-node`):
// Claude Code's native installer brings no Node, so the PC may not have one.
import { copyFileSync, mkdirSync } from "node:fs";

const dir = new URL("../../src-tauri/binaries/", import.meta.url);
mkdirSync(dir, { recursive: true });
copyFileSync(process.execPath, new URL("nexus-node-x86_64-pc-windows-msvc.exe", dir));
