# Changelog

## 0.6.1

- `reload_extension` can also be enabled with an empty file `~/.config/browser-mcp/allow-reload` (no settings page needed).

## 0.6.0

- New tool `reload_extension` (Firefox family): the agent can restart the extension after an update. Off unless the user enables it on the settings page. Refused on Chromium (the service worker did not restart reliably in testing).

## 0.5.4

- Docs: warn against loading the repository's `extension` folder (no token, silent failure).

## 0.5.3

- Faster: after click/type/press the extension waits 200 ms for a navigation to start and then for the page to finish loading, instead of a fixed 400 ms. Cursor glide 0.3 s instead of 0.5 s.
- Fixed: `go back/forward` on Chromium took 20 s (it waited for a load event that had already happened). Now about 0.2 s.
- Action log records `ms` and `extMs` per call. Measured: the server adds about 1 ms, so it stays in Node.

## 0.5.2

- The cursor label now reads "Claudie: click" etc.

## 0.5.1

- Docs and package descriptions now cover all supported browsers; quiet mode documented in tools, troubleshooting and the skill.

## 0.5.0

- Show mode (default): visible agent cursor, target ring and label. Quiet mode (settings page): no overlay, no scrolling, only results. Only the user can switch it.

## 0.4.0

- Chromium family support (Chrome, Edge, Brave, Opera, Vivaldi): Manifest V3 extension with service worker keepalive, shared `background.js`.
- `trusted_*` tools on Chromium via the Chrome debugger protocol, on every operating system, including real mouse clicks.
- Windows and macOS support for the server, per-OS data directories, `npm install` on Windows.
- Two prepared extension folders (`extension`, `extension-chromium`); `init.mjs` prints both.
- `go back/forward` also works after clicking through pages on Chromium.
- End-to-end tests for Firefox and Chromium, GitHub Actions CI on Linux, macOS and Windows.
- Docs: support matrix, Chromium setup, other MCP clients, contributing.

## 0.3.0

- Settings page, toolbar badge, pause button, blocked sites, action log, redaction of cookies/history/bookmarks.
- Claude Code plugin, marketplace manifest and skills.

## 0.2.0 and earlier

- Firefox/LibreWolf bridge, page tools, browser data tools, trusted keyboard input on Linux/niri.
