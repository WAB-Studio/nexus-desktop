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

Nexus then opens its main window and from then on starts with Windows silently in the tray. Updates install by
themselves: Nexus checks 30 s after it starts and every 6 hours, installs a new version and reopens, waiting while a
meeting records.

### First run

1. Nexus shows **Terms and Privacy** first. Nothing is tracked or read until you accept; Quit closes Nexus.
2. Sign in: your email, then the 6-digit code you receive. One sign-in covers every app.
3. Optional, in **Settings**:
   - **Apps**: turn on **Meetings** (off by default) and paste your Deepgram API key; connect one or more Gmail
     accounts under **Bank emails (Gmail)** to send bank receipts to HomeFund's Inbox; turn on **studyAid** (off by
     default; it needs an invitation to its server and [Tailscale](https://tailscale.com/download) on this PC). What you
     study is kept on that server, which WAB Studio runs; the Terms say what and who can read it.
   - **General**: language, theme, accent, start with Windows and the bar's shortcut. **Claude**: the model and the
     rules. **Voice**: Hey Nexus, the Whisper model and, on a PC with a 6 GB+ Vulkan graphics card, the GPU pack.
     **Focus**: notifications and Focus mode. **System**: the local database, Backup (connect Google Drive and turn it on; write down the 24-word recovery
     phrase, it is shown only once), the log, updates and the test MCP.
4. To record a meeting in a Chrome tab without the other tabs: **Meetings ⚙ › General › Chrome extension › Open
   the folder**, then in `chrome://extensions` turn on **Developer mode**, choose **Load unpacked** and pick that
   folder (once per Chrome profile). The extension's icon on a tab starts and stops its recording.
5. On a new PC, after accepting the terms and signing in, **Settings › System › Backup › Restore from Google Drive**
   brings back a copy with its recovery phrase.

### Everyday use

| Shortcut | What it does |
| --- | --- |
| `Ctrl+Alt+Space` | Open the quick bar (only this shortcut opens it). Type a phrase, Enter saves the card, Esc cancels, Tab moves between fields. |
| Hold `Ctrl+Space` with the bar open or Home's ask field focused | Dictate instead of typing (the voice model downloads the first time, ~250 MB). |
| Click the tray icon | Open the main window; right-click for the menu. |
| `Ctrl+Alt+W` | Save the selected word, with its sentence, to WordBook. |
| `F6` in the main window | Move between the sidebar and the content, including out of an embedded website. |
| `Ctrl+B` in the main window | Switch the sidebar between full and icons only. Works inside an embedded website too. |
| `Ctrl +` / `Ctrl −` / `Ctrl 0` | Zoom the view in, out, or back to 100 %. |

The main window opens on **Home**: an ask field that works like the bar, then what is recording, the Inbox, your
reminders and today's Daybook. The sidebar has Home, Inbox, History, Sync, each app (HomeFund, Nodex, TimeLog and
WordBook as their websites, Meetings and studyAid as Nexus's own views) and Settings. If you're offline or Claude
isn't available, the bar says so and keeps what you typed so you can try again; nothing is saved. If an app doesn't answer when you press
Enter, the card stays open with Retry and Cancel. Sync shows the background work that retries by itself (TimeLog's
upload, meeting notes, Gmail receipts, studyAid's pending work, the backup), with "Retry now".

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
npm ci --prefix sidecar/claude
npm run tauri:dev -- --no-watch   # builds the Claude sidecar, then runs the app
```

Changes are run this way and tested in the app before they are pushed.

### Test and check

CI (`.github/workflows/ci.yml`) runs these on Windows for every pull request, plus a release build and the
performance benchmark:

```sh
npm test
cargo fmt --manifest-path src-tauri/Cargo.toml --check
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
cargo test --manifest-path src-tauri/Cargo.toml
```

Tests cover only the fundamental flows of the `SPEC.md` test plan, with a fake interpreter (never real Claude). The
performance benchmark (bar < 100 ms, idle RAM < 100 MB, start < 2 s) is `perf/src/main.rs`. Other workflows: **Soak**
(a simulated 8-hour day, on PRs that touch what runs all day), **MCP contracts** (the fakes still match shelf's real
MCPs, daily) and **Whisper Vulkan pack** (called by the release). The model eval lives in `eval/`
(`eval/results.md`).

### Optional services for local builds

| Variable | For |
| --- | --- |
| `NEXUS_GOOGLE_CLIENT_ID`, `NEXUS_GOOGLE_CLIENT_SECRET` | Gmail receipts and the Google Drive backup (read at build time; one Google "Desktop app" OAuth client for every build, with the Gmail and Drive APIs enabled and the `drive.file` scope on its consent screen). |
| Deepgram API key | Meetings; entered in Settings, stored in Windows Credential Manager. |

Secrets never go in files: tokens and keys live in Windows Credential Manager (`keyring`).

### Release

1. Work for a version goes on an `rc/0.1.x` branch; its pull request merges into `main`.
2. On `main`, a "Version 0.1.x" commit bumps `version` in `src-tauri/Cargo.toml` and `src-tauri/Cargo.lock`.
3. Run the Release workflow by hand on `main`: `gh workflow run release.yml --ref main` (or **Actions › Release › Run
   workflow**). It fails if `v<version>` is already released; otherwise it builds the Vulkan GPU pack, creates the tag
   `v<version>` and a draft GitHub Release, attaches the pack, builds and uploads the signed installer with
   `latest.json` for the updater, runs the performance check and only then publishes the release (a failed run
   deletes its draft). Push no tag by hand.

Running on `main` keeps the build caches there, so later releases only recompile Nexus itself. It needs the
repository secrets `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` and, for Gmail and the Drive backup,
`NEXUS_GOOGLE_CLIENT_ID` / `NEXUS_GOOGLE_CLIENT_SECRET`; and the repository secret `NEXUS_STUDYAID_URL`, the https address of
studyAid's server.

### How the project works

- `SPEC.md` is the source of truth (requirements RF-xx / RNF-xx); `docs/decisions.md` holds the chosen patterns.
- `CLAUDE.md`: everything in English, short files, few tests, UI text in `ui/i18n`, styles only from
  `ui/theme/tokens.css`, controls from `ui/common`.
- Layout: `src-tauri/src/` (Rust core: `core/`, `ports/`, `adapters/`, `modules/`, `commands/`, `testing/`), `ui/`
  (React), `sidecar/claude/` (Agent SDK process), `rules/` (per-app rules passed to Claude), `eval/`, `perf/`.

## License

MIT (`LICENSE`), but for what it carries of others, whose notices the app shows in Settings › Voice:

- `ui/studyaid/lib/pinyin/pinyin-words.json`, made from CC-CEDICT: CC BY-SA 4.0.
- `ui/studyaid/lib/pinyin/pinyin.json` and `alphabets.json` in `vendor/`'s package, made from Unicode's data: Unicode License v3.
- The fonts in `ui/assets/fonts/` and `ui/public/excalidraw/`: SIL Open Font License 1.1, their texts beside them.
- In the installer: ONNX Runtime (MIT) and the Visual C++ runtime (Microsoft's own terms). studyAid's voices are not in it:
  each is downloaded, under its own licence.
