# Changelog

## 0.8.0

Merged in the best ideas of a friend's `librewolf-mcp` (used with permission, reimplemented here; his unsigned install, token-in-URL, generic `browser_api` pass-through, request blocking/mocking, response bodies, window screenshots and real mouse were deliberately not taken).

New tools
- `console`: what the page logged, uncaught errors, unhandled rejections, CSP violations.
- `network`: requests of a tab (method, URL without query string, type, status, duration). Observe only.
- `page_text`, `select_option`, `set_checked`, `fill_form`.
- JavaScript dialogs (`alert`/`confirm`/`prompt`) no longer freeze the page while the agent works: they are answered safely (OK, Cancel, Cancel) and reported in the result.

Security and compatibility
- A new script (`page-hook.js`) runs in every page's own world to do the console and dialog work. Pages can detect it and can tamper with or forge the console and dialog records. It exchanges only JSON strings with the extension and adds nothing to `window`.
- New permission `webRequest` (observe only, no blocking). The log keeps origin and path, never query strings, headers or bodies, and blocked sites are left out.
- Firefox needs 128 or newer (the page-world script). Updating from 0.7.x asks for the new permission once.
- All new tab tools are refused on blocked sites and the extension's own pages like the others.

Signing
- Optional signed, self-updating Firefox extension: `node server/sign.mjs` (Mozilla unlisted signing, token-free build, `updates.json`), `update_url` in the Firefox manifest, docs/SIGNING.md.

## 0.7.0

Security release after an internal multi-agent review (threat model, protocol, OS boundary, privacy and supply chain, robustness). **Protocol change: reload the extension in every browser after updating** (an old extension cannot talk to this server).

Security
- The token is no longer sent over the socket. Mutual HMAC challenge-response; the extension ignores requests until the server proved it knows the token; unauthenticated sockets close after 5 s; only the browser that received a request can answer it; a malformed frame (`null`) no longer crashes the server.
- Only absolute `http(s)` URLs for `open`, `navigate`, `windows create`, `downloads start`, `bookmarks add` and cookie writes (no `file:`, `javascript:`, `data:`, `about:`, scheme-less text).
- Removed the `downloads open` action and the `downloads.open` permission (download-and-run).
- Blocked sites now match upper case, trailing dot, internationalised names, `host:port`, `[::1]`, `blob:` and `view-source:`; tab actions run on the tab that was checked; read results are discarded if the tab moved to a blocked site meanwhile.
- Cookie values need the user's consent on the settings page (HttpOnly cookies included); `eval` can be turned off there.
- `trusted_*` (Firefox): no Super/Meta, developer-tools shortcuts, Ctrl+U and Alt+F4 refused; text typed in 24-character pieces with a focus check before each; newlines refused.
- The `allow-reload` file switch is gone (an agent could create it); the settings page checkbox is the only switch. The prepared `config.js` no longer enables anything by itself.
- Plugin first start uses `npm ci --ignore-scripts`; token file created without a race; modes tightened on existing files; log deleted after 30 days, records the action and whether cookie values were requested, host name only; explicit content security policy in both manifests; CI actions pinned to commit SHAs, read-only token, test tools pinned, timeouts.

Fixes
- A call fails at once when the browser disconnects instead of waiting 45 s; timeout text says the action may have happened.
- Extension: an old socket closing no longer drops a newer one (reconnect loop), no more false reconnect on first run, `tabId` 0 is rejected, `type` no longer picks an element by the text it is about to type, `append` works on email and number inputs, clearer errors for `windows` and `downloads` without an id.
- Only the screenshot tool can return an image (eval output containing `dataUrl` is plain text).

Tests
- New `npm test`: URL guard unit tests and protocol tests (handshake, forged answers, disconnects, bad frames) against a throwaway home directory. New e2e checks for URL schemes, blocked-host spellings and removed actions.
- Node 20 or newer required.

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
