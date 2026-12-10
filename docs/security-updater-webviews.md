# Security review: the updater and the embedded web apps

Date: 2026-12-10, on 0.1.15. Scope: `src-tauri/src/updater.rs`, the updater settings in `tauri.conf.json`,
`src-tauri/capabilities/`, the CSP, the websites' navigation filter (`main_window.rs`) and studyAid's local
voice (RF-35). Requirements: RNF-08 (minimal capabilities) and RNF-14 (signed updates).

Each attempt is pinned by a test, so a later change can't undo it:

- `src-tauri/tests/updater.rs`: a fake update server on 127.0.0.1 serving bad manifests and installers to the
  real updater plugin, configured from `tauri.conf.json` with a throwaway test key
  (`tests/fixtures/updater.json`; its private half was never saved). The release private key is not in the
  repo and wasn't used.
- `src-tauri/tests/webview_capabilities.rs`: every capability file and the CSP, checked against the rules below.

## Updater

| # | Attempt | Result | Test |
|---|---------|--------|------|
| U1 | Genuine release, newer version (control) | Installs: the bytes verify | `only_a_genuine_newer_release_installs` |
| U2 | Forged signature: another key that claims the release key's id | Refused (`Minisign`) | same |
| U3 | Installer changed after it was signed | Refused (`Minisign`) | same |
| U4 | Signed trusted comment edited (the version in it) | Refused (`Minisign`: the global signature covers it) | same |
| U5 | Tampered `latest.json`: an old genuine release relabelled as a new version (downgrade in disguise) | Refused (`SignedVersionMismatch`) | same |
| U6 | Signature with no version in its trusted comment, so U5's check can't run | **Was accepted.** Now refused (`MissingSignedVersion`) | same |
| U7 | Older version, same version, `v`-prefixed same version | Not offered | same |
| U8 | Broken `latest.json` (not JSON, no platforms, no entry) | The check fails; nothing is offered | same |
| U9 | `latest.json` pointing the installer at plain http, another host, a look-alike host (`github.com.evil.example`), userinfo tricks, `file:`, `ftp:` or loopback | **Was accepted** (the plugin only logs a warning for http and takes any host; the signature still had to verify). Now refused by Nexus before anything is downloaded | `the_installer_comes_only_from_github_over_https` |
| U10 | Endpoint pointed at http | The plugin refuses non-https endpoints in release builds (`InsecureTransportProtocol`); debug builds only warn, so the test pins the settings instead: every endpoint is `https://github.com/WAB-Studio/nexus-desktop/releases/…` and no `dangerous*` or `allowDowngrades` setting is on | `the_update_settings_stay_https_github_and_signed` |
| U11 | A release that fails U5 or U6 retried every 15 minutes, downloading the whole installer each time | **Was retried.** Now remembered like a bad signature and not downloaded again until another version | code review (`install`) |
| U12 | Private key in the repo or its history; key exposed to pull requests | None found: `release.yml` runs only by hand on `main` and reads the key from secrets | `git grep`, history |

Fixes: `"requireSignedVersion": true` in the updater settings (every release published so far, 0.1.0 to 0.1.15,
already carries `version:` in its signed comment, so none stops updating); `updater::trusted` rejects an
installer that isn't https on `github.com` or `api.github.com`; `install` treats `SignedVersionMismatch` and
`MissingSignedVersion` like a bad signature.

## Capabilities and IPC (RNF-08)

The websites (HomeFund, Nodex, TimeLog, WordBook) are child webviews `web-<module>` of the window `main`.
Tauri allows a remote origin to invoke only commands a capability with a matching `remote` grants, and with an
app manifest (`build.rs`) every app command needs a permission.

| # | Attempt | Result |
|---|---------|--------|
| C1 | A capability naming the window `main` (it would reach every website inside it) | None does; the test fails if one is added |
| C2 | A capability naming a `web-*` webview other than `web-studyaid` | None |
| C3 | A `remote` origin on any capability but studyAid's | None |
| C4 | studyAid's capability wider than its voice | Exactly `studyaid_start_dictation` and `studyaid_stop_dictation`, for `http://127.0.0.1:*/*` only |
| C5 | A plugin's default set (opener, updater, dialog, log…) or a broad core set on any window | None: only `core:event:allow-*` and `core:window:allow-*` entries |
| C6 | Global Tauri object, or the asset CSP modification turned off | Neither |

Tested by `websites_get_no_ipc_and_studyaid_only_its_voice`. Not runtime-tested: Tauri's ACL resolution itself
(it needs the generated app context); it is Tauri's own tested code, and the test pins what it is fed.

## CSP

`default-src 'self'; style-src 'self' 'unsafe-inline'; connect-src ipc: http://ipc.localhost; media-src 'self'
meeting-audio: http://meeting-audio.localhost`. No script source beyond `'self'` (no `unsafe-inline`, no
`unsafe-eval`), no whole scheme (`http:`, `https:`, `data:`, `blob:`) and no `*`; frames and objects fall back to
`'self'`. It applies to Nexus's own pages (main, bar, meeting prompt); the websites keep their own. Pinned by
`the_app_pages_csp_loads_nothing_from_the_web`. Noted, not changed: `'unsafe-inline'` styles (React inline
styles need it) and no `base-uri`/`form-action` (no page loads remote content to inject them).

## Navigation allowlist

`main_window.rs` keeps a website inside only on its own origin over https, or on the Nexus Supabase project's
origin; studyAid only on its own `http://127.0.0.1:<port>`. Anything else, and `window.open`, goes to the default
browser (http, https and mailto only), never into Nexus.

| # | Attempt | Result |
|---|---------|--------|
| N1 | A website navigates to `http://127.0.0.1:<studyAid port>` to land on the voice's origin | Refused: a website keeps only https on its own origin; it opens in the browser, without IPC |
| N2 | A website downgrades to http on its own host | Refused (https only) |
| N3 | Open redirect through Supabase (`/auth/v1/verify?redirect_to=https://evil`) | Supabase checks `redirect_to` against its allowlist; a redirect elsewhere is a new navigation that the filter sends to the browser. Even inside, a website has no IPC |
| N4 | studyAid's page navigates to another loopback port (another local server) to reuse the `127.0.0.1:*` grant | Refused: studyAid keeps only its exact origin, port included |
| N5 | `javascript:`, `file:`, `data:` or custom-scheme links | Not kept and not opened (only http, https and mailto reach the browser) |
| N6 | A website reaches the main window's view (a privileged page) | Not possible: each website is its own webview; none can navigate another |

Informational: a same-origin `window.open` is allowed as a native popup; it has no Tauri IPC and its later
navigations aren't filtered. Low risk, left as is.

## studyAid's local voice (RF-35)

The voice is not an HTTP service: it is two Tauri commands reached through the IPC of the `web-studyaid` webview
only. Tauri checks the request's `Origin` against the capability's `remote` URL and requires the per-launch invoke
key that only the page's main frame receives.

| # | Attempt | Result |
|---|---------|--------|
| V1 | Another website (HomeFund…) calls `studyaid_start_dictation` | Denied: no capability for its webview or origin (C2, C3) |
| V2 | Another origin inside studyAid's webview (another port, `localhost`, an `https` page) | Navigation refused (N4); `localhost` and other ports' origins match only through the same webview, which can't reach them |
| V3 | DNS rebinding: `127.0.0.1.nip.io` or a rebinding name that resolves to 127.0.0.1, or a forged `Host` | The grant matches the URL's literal host `127.0.0.1`, never DNS; a page can't set `Origin`; and there is no HTTP listener for the voice to rebind to |
| V4 | An iframe (another origin, or another loopback port) inside studyAid's page | No invoke key: Tauri's scripts and the voice bridge run in the main frame only |
| V5 | No token / a replayed token | The token is studyAid's own API key (its repo checks it), read fresh from WSL at each start and passed once in the first URL (`/api/unlock?token=`). Nexus's voice doesn't use it: the gate is the capability. A replay against studyAid's server is studyAid's own check, out of this repo |
| V6 | A local process (not a page) drives the voice | Not possible: Tauri IPC is only reachable from inside Nexus's webviews |

The other loopback services (the meetings MCP on 47615 and the test MCP) already refuse a non-loopback `Host`
and any `Origin` (rmcp); they belong to other lanes.
