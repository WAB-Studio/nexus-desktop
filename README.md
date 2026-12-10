# Nexus Desktop

One Windows app that brings together HomeFund, Nodex, TimeLog, WordBook, Meetings and studyAid. Type (or say) what
you want in a quick bar, check the card, press Enter, and it lands in the right app.

## Install (users)

### Before you install

- Windows 10 (version 2004 or newer) or Windows 11, 64-bit. WebView2 comes with Windows 11; on Windows 10 the
  installer adds it if it's missing.
- [Claude Code](https://claude.com/claude-code) **2.1.326 or newer**, installed and signed in with your Claude
  subscription. Nexus uses it to understand what you type. Check with `claude --version`; update with `claude update`.
- An account in the apps (HomeFund, Nodex, TimeLog, WordBook) with your email invited.

### Install

1. Download `Nexus_<version>_x64-setup.exe` from the latest
   [release](https://github.com/WAB-Studio/nexus-desktop/releases/latest).
2. Run it. Windows SmartScreen may warn that the publisher is unknown (the installer isn't code-signed): choose
   **More info → Run anyway**.
3. On the first install, Nexus replaces the old tools: it stops ActivityWatch, its TimeLog uploader and Meeting
   Transcriber, and turns off their start with Windows. Nothing is uninstalled or deleted; the log at
   `%APPDATA%\com.wabstudio.nexus\migration.log` says what was done and how to undo it.

Nexus then opens its main window, and starts with Windows silently in the tray. Updates install by themselves: when a new version is out,
Nexus installs it and reopens, waiting while a meeting records.

### First run

1. Nexus opens on **Settings › Account**. Enter your email, then the 6-digit code you receive, and sign in. One
   sign-in covers every app.
2. Optional, in Settings:
   - **Meetings** (off by default): turn it on and paste your Deepgram API key for transcription.
   - **Gmail receipts**: connect your Gmail account to send bank receipts to HomeFund's Inbox.
   - **studyAid** (off by default): turn it on; it needs studyAid installed on this PC.
   - Modules, shortcuts, language, accent, Claude and Whisper models, start with Windows.

### Everyday use

| Shortcut | What it does |
| --- | --- |
| `Ctrl+Alt+Space` | Open the quick bar (only this shortcut opens it). Type a phrase, Enter saves the card, Esc cancels, Tab moves between fields. |
| Hold `Ctrl+Space` with the bar open | Dictate instead of typing (the voice model downloads the first time, ~250 MB). |
| Click the tray icon | Open the main window; right-click for the menu. |
| `Ctrl+Alt+W` | Save the selected word, with its sentence, to WordBook. |
| `F6` in the main window | Move between the sidebar and the content, including out of an embedded website. |
| `Ctrl+B` in the main window | Cycle the sidebar: full, icons only, hidden (a slim edge handle brings it back). Works inside an embedded website too. |

The main window (the Nexus shortcut, or a click on the tray icon) has each app's website, the Inbox, History, Sync
and Settings. If you're offline or Claude isn't available, the bar says so and keeps what you typed so you can try
again; nothing is saved. If an app doesn't answer when you press Enter, the card stays open with Retry and Cancel.
Sync shows the background work that retries by itself (TimeLog's upload, meeting notes, Gmail receipts), with
"Retry now".

## Develop

### Requirements (Windows 10/11 x64)

| Tool | Notes |
| --- | --- |
| Visual Studio 2026 or Build Tools | Workload "Desktop development with C++" plus the **Windows 11 SDK 10.0.26100** (Individual components). |
| Rust via [rustup](https://rustup.rs) | `rust-toolchain.toml` installs the pinned version (1.100.1) with clippy and rustfmt. |
| Node.js 22 | Version in `.nvmrc`. |
| CMake and LLVM | For whisper.cpp (`whisper-rs`): `winget install Kitware.CMake LLVM.LLVM`, and `LIBCLANG_PATH=C:\Program Files\LLVM\bin`. |
| OpenSSL for SQLCipher | Either Strawberry Perl (`winget install StrawberryPerl.StrawberryPerl`; OpenSSL builds from source, ~25 min the first time) or a prebuilt static OpenSSL with `OPENSSL_DIR`, `OPENSSL_STATIC=1`, `OPENSSL_NO_VENDOR=1`. |
| Claude Code ≥ 2.1.326 | Signed in; the sidecar uses it. |

Environment variables are easiest in `~/.cargo/config.toml` under `[env]`, for example:

```toml
[env]
LIBCLANG_PATH = "C:/Program Files/LLVM/bin"
# Only with a prebuilt OpenSSL:
# OPENSSL_DIR = "C:/path/to/openssl"
# OPENSSL_STATIC = "1"
# OPENSSL_NO_VENDOR = "1"
```

Optional: [sccache](https://github.com/mozilla/sccache) as `build.rustc-wrapper` speeds up rebuilds across worktrees.

### Run

```sh
npm ci
npm ci --prefix sidecar/claude   # only needed to run the app with Claude or to bundle
npm run tauri:dev                # the app, with the Claude sidecar
```

### Test and check

```sh
cargo fmt --manifest-path src-tauri/Cargo.toml --check
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
cargo test --manifest-path src-tauri/Cargo.toml
npm test
```

Tests cover only the fundamental flows of the `SPEC.md` test plan, with a fake interpreter (never real Claude). The
performance benchmark (bar < 100 ms, idle RAM < 100 MB, start < 2 s) runs against a release build on every PR and
before each release; see `perf/src/main.rs`. The model eval lives in `eval/` (`eval/results.md`).

### Optional services for local builds

| Variable | For |
| --- | --- |
| `NEXUS_GOOGLE_CLIENT_ID`, `NEXUS_GOOGLE_CLIENT_SECRET` | Gmail receipts (read at build time; a Google "Desktop app" OAuth client). |
| Deepgram API key | Meetings; entered in Settings, stored in Windows Credential Manager. |

Secrets never go in files: tokens and keys live in Windows Credential Manager (`keyring`).

### Release

Bump `version` in `src-tauri/Cargo.toml`, run `cargo check` so `Cargo.lock` follows, and push to `main`. Then run
**Actions › Release › Run workflow** on `main` (or `gh workflow run release.yml --ref main`): it creates the tag
`v<version>` and the GitHub Release, builds the signed installer and uploads it with `latest.json` for the updater.
Running on `main` keeps the build caches there, so later releases only recompile Nexus itself. It needs the
repository secrets `TAURI_SIGNING_PRIVATE_KEY` and, for Gmail, `NEXUS_GOOGLE_CLIENT_ID` / `NEXUS_GOOGLE_CLIENT_SECRET`.

### How the project works

- `SPEC.md` is the source of truth (requirements RF-xx / RNF-xx); `docs/decisions.md` holds the chosen patterns.
- `CLAUDE.md`: everything in English, short files, few tests, UI text in `ui/i18n`, styles only from
  `ui/theme/tokens.css`.
- `docs/flujo.md`, `docs/cola.md` and `docs/integrador.md`: how work is split into tasks and integrated.
- Layout: `src-tauri/` (Rust core: `core/`, `ports/`, `adapters/`, `modules/`), `ui/` (React), `sidecar/claude/`
  (Agent SDK process), `rules/` (per-app rules passed to Claude), `eval/`.
