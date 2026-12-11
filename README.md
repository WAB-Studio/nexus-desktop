# Nexus Desktop

One Windows app that brings together HomeFund, Nodex, TimeLog, WordBook, Meetings and studyAid. Type (or say) what
you want in a quick bar, check the card, press Enter, and it lands in the right app. What it does in detail is in
`SPEC.md`.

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

Nexus starts with Windows in the tray. Updates install by themselves and Nexus reopens; a recording meeting delays
them.

### First run

1. Accept the Terms and Privacy.
2. Sign in: your email, then the 6-digit code you receive. One sign-in covers every app.
3. Optional, in Settings › Apps: turn on Meetings and add your Deepgram API key; connect Gmail accounts to send bank
   receipts to HomeFund's Inbox; turn on studyAid (it must be installed on this PC).

### Everyday use

| Shortcut | What it does |
| --- | --- |
| `Ctrl+Alt+Space` | Open the quick bar. Type a phrase or paste an image; Enter saves the card, Esc cancels, Tab moves between fields. |
| Hold `Ctrl+Space` with the bar open | Dictate instead of typing (the voice model downloads the first time). |
| "Hey Nexus" | Open the bar listening (off by default; Settings › Voice). |
| `Ctrl+Alt+W` | Save the selected word, with its sentence, to WordBook. |
| Click the tray icon | Open the main window; right-click for the menu. |
| `F6` in the main window | Move between the sidebar and the content, also out of an embedded website. |
| `Ctrl+B` in the main window | Switch the sidebar between full and icons only. |

## Develop

### Requirements (Windows 10/11 x64)

| Tool | Notes |
| --- | --- |
| Visual Studio 2026 or Build Tools | Workload "Desktop development with C++" plus the **Windows 11 SDK 10.0.26100**. |
| Rust via [rustup](https://rustup.rs) | `rust-toolchain.toml` installs the pinned version with clippy and rustfmt. |
| Node.js 22 | Version in `.nvmrc`. |
| CMake and LLVM | For whisper.cpp (`whisper-rs`): `winget install Kitware.CMake LLVM.LLVM`, and `LIBCLANG_PATH=C:\Program Files\LLVM\bin`. |
| OpenSSL for SQLCipher | Either Strawberry Perl (`winget install StrawberryPerl.StrawberryPerl`; OpenSSL builds from source, ~25 min the first time) or a prebuilt static OpenSSL with `OPENSSL_DIR`, `OPENSSL_STATIC=1`, `OPENSSL_NO_VENDOR=1`. |
| Claude Code ≥ 2.1.326 | Signed in; the sidecar uses it. |

Environment variables are easiest in `~/.cargo/config.toml` under `[env]`:

```toml
[env]
LIBCLANG_PATH = "C:/Program Files/LLVM/bin"
# Only with a prebuilt OpenSSL:
# OPENSSL_DIR = "C:/path/to/openssl"
# OPENSSL_STATIC = "1"
# OPENSSL_NO_VENDOR = "1"
```

With [sccache](https://github.com/mozilla/sccache) as `build.rustc-wrapper`, rebuild with `SCCACHE_RECACHE=1` after
editing `tauri.conf.json` (sccache doesn't see it as an input).

### Run

```sh
npm ci
npm ci --prefix sidecar/claude   # only to run the app with Claude or to bundle
npm run tauri:dev                # builds the sidecar, then the app
```

Plain `cargo build`, `cargo test` and `cargo clippy` don't need the sidecar: it is added only by
`src-tauri/tauri.sidecar.json`, which `tauri:dev` and `tauri:build` pass.

### Test and check

```sh
cargo fmt --manifest-path src-tauri/Cargo.toml --check
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
cargo test --manifest-path src-tauri/Cargo.toml
npm test
```

This is what CI (`.github/workflows/ci.yml`) runs on every push and PR. On PRs it also builds the release and runs
the performance benchmark (`perf/`). Other workflows: `mcp-contracts.yml` checks the fakes against shelf's real MCPs
(daily too), `soak.yml` simulates an 8-hour day, `whisper-vulkan.yml` builds the GPU pack. The model eval is in
`eval/` (`SPEC.md` › Model eval).

### Build services

| Variable | For |
| --- | --- |
| `NEXUS_GOOGLE_CLIENT_ID`, `NEXUS_GOOGLE_CLIENT_SECRET` | Gmail receipts (read at build time; a Google "Desktop app" OAuth client). Without them Gmail can't connect. |
| `NEXUS_WHISPER_VULKAN_SHA256`, `NEXUS_WHISPER_VULKAN_SIZE` | The GPU pack (set by the release workflow). Without them no pack is offered. |

Secrets never go in files: tokens and keys live in Windows Credential Manager.

### Release

1. Bump `version` in `src-tauri/Cargo.toml` (the only place it lives), run `cargo check` so `Cargo.lock` follows, and
   push to `main`.
2. Run **Actions › Release › Run workflow** on `main` (or `gh workflow run release.yml --ref main`).

The workflow builds the GPU pack, creates a draft release `v<version>`, builds and signs the NSIS installer with
`latest.json` for the updater, runs the performance benchmark, and only then publishes the release. It refuses a
version already released. It needs the repository secrets `TAURI_SIGNING_PRIVATE_KEY`,
`TAURI_SIGNING_PRIVATE_KEY_PASSWORD` and, for Gmail, `NEXUS_GOOGLE_CLIENT_ID` / `NEXUS_GOOGLE_CLIENT_SECRET`.

## Where things live

| Path | What |
| --- | --- |
| `src-tauri/src/core/` | Use cases with no OS dependency: registry, card rules, outbox, background jobs, notifications, reminders, settings |
| `src-tauri/src/ports/` | Traits for what changes (apps, Claude, speech, storage, OS capture) |
| `src-tauri/src/adapters/` | Their implementations: `mcp/`, `supabase/`, `claude/`, `whisper/`, `deepgram/`, `google/`, `meeting_store/`, `windows/`, the store |
| `src-tauri/src/modules/` | One folder per module: `homefund`, `nodex`, `timelog`, `wordbook`, `meetings`, `studyaid`, `focus`, `reminders` |
| `src-tauri/src/commands/` | Thin Tauri commands, one file per area |
| `src-tauri/src/dictation/`, `wake/` | Dictation and Hey Nexus |
| `src-tauri/src/testing/` | The test MCP, its fakes and the apps' MCP contracts |
| `src-tauri/src/*.rs` | Windows and app shell: bar, main window, tray, updater, settings, i18n, logging, look, zoom |
| `src-tauri/tests/` | Flow tests (plus `soak/` and `chaos/`) |
| `src-tauri/capabilities/` | Which webview may call which command |
| `src-tauri/installer/` | The NSIS hook that turns the old tools off |
| `ui/` | React: `bar/`, `cards/`, `home/`, `inbox/`, `chat/`, `meetings/`, `settings/`, `window/`, `tray/`, `common/` (shared controls), `api/` (the only way to the core), `i18n/`, `theme/tokens.css` |
| `sidecar/claude/` | The Node process with the Claude Agent SDK |
| `rules/` | Each module's rules for Claude, shipped as defaults |
| `eval/` | The model eval |
| `perf/` | The performance benchmark |
| `scripts/mcp-contracts/` | Refreshes `testing/contracts.json` from shelf |
| `tools/mt-migration/` | Moving meetings over from Meeting Transcriber by hand |

`SPEC.md` holds the requirements, `docs/decisions.md` the patterns the code follows, and `CLAUDE.md` the code rules.
