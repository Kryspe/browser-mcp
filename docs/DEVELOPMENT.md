# Development

## Layout

```
extension/
  manifest.json            Firefox, MV2, persistent background page, content script on <all_urls>
  manifest.chromium.json   Chromium family, MV3 (renamed to manifest.json in the prepared copy)
  service-worker.js        Chromium entry: importScripts(config, background, cdp), alarm keepalive
  cdp.js                   Chromium only: debugger-protocol input (trusted_*) and eval fallback
  background.js     WebSocket client, guard (pause, blocked sites), badge, browser-level handlers
  options.html/.js  settings page (blocked sites, pause, token, address)
  icons/icon.svg    toolbar icon
  content.js        snapshot with refs, synthetic click/type/key/hover/drag/wait, focus
  config.js         defaults only (NO token): the server writes the real one into the prepared copy, never into the repo
server/
  index.mjs         MCP server (stdio) + WebSocket bridge + trusted_* (niri, wtype)
  start.mjs         plugin entry point: npm ci --ignore-scripts on first start, then index.mjs
  provision.mjs     token + ready-to-load extension copy (used by index.mjs and init.mjs)
  init.mjs          manual first-run setup (prints the extension path)
  (action log)      written by index.mjs to ~/.config/browser-mcp/actions.log
.claude-plugin/     plugin.json and marketplace.json (the repo is its own marketplace)
.mcp.json           plugin MCP server definition (uses ${CLAUDE_PLUGIN_ROOT})
skills/             browser-mcp (usage and safety) and browser-setup (connect/repair)
  test/e2e.mjs      end-to-end test with a throwaway Firefox profile
docs/               setup, tools, troubleshooting
```

Message flow: the MCP client calls a tool, the server sends `{t:"req", id, method, params}` over the WebSocket, `background.js` runs `H[method]` (often asking `content.js` through `tabs.sendMessage`) and answers `{t:"res", id, ok, result|error}`. If the content script is missing (tab opened before the extension loaded), the background page injects it and retries.

## Safety-critical design rules

- Settings: on Firefox they live in `localStorage` of the extension pages, not in `storage.local` (content scripts and so `eval` can read `storage.local`). On Chromium they live in `chrome.storage.local` with `setAccessLevel(TRUSTED_CONTEXTS)`. `background.js` is shared by both and reads them through `loadSettings()`.
- Every request passes `guard()` in `background.js`, and every tab description passes `brief()`. New tools that touch a tab must be added to `TAB_METHODS`, and new tools that list URLs need an entry in `redact`.
- Never put a token in a file that is tracked by git.

## Adding a tool

1. `background.js`: add a handler to the `H` table, and a content op in `content.js` `OPS` if it touches the DOM.
2. `server/index.mjs`: register it with `def(name, description, zodShape)`. **Declare every parameter in the schema**: undeclared ones are silently dropped (this once hid a missing `button` parameter).
3. Document it in `docs/TOOLS.md`, add a check to `server/test/e2e.mjs`.

Style: no emojis in code or output, keep results JSON-safe, return clear errors that say what to do next.

## Running the tests

```sh
cd server && npm ci
npm test   # no browser: URL guard unit tests and the handshake/protocol tests against a fake extension
# Firefox
npm install --prefix /tmp/webext web-ext
BROWSER_KIND=firefox WEBEXT=/tmp/webext/node_modules/.bin/web-ext node test/e2e.mjs
# Chromium (any OS)
npm install --no-save playwright-core && npx playwright-core install chromium
BROWSER_KIND=chromium node test/e2e.mjs
```

The test starts a local test page, a throwaway browser profile, and the real server on port 18787 with a copy of the extension configured for that port, so a running MCP session on 8787 is not affected. It cleans up its own processes and temp directories. `BROWSER_BIN=/path/to/firefox` picks another Firefox binary; `PLAYWRIGHT_CORE` points at a specific playwright-core. The test sets `BROWSER_MCP_NO_COPY=1` so it never touches your real extension folders. On Chromium it also checks that `trusted_*` events arrive with `isTrusted=true`. CI (`.github/workflows/ci.yml`) runs Chromium on Linux, macOS and Windows and Firefox on Linux.

`npm test` starts the real server on port 18789 with a throwaway home directory (temp `HOME`, `APPDATA`, `XDG_DATA_HOME`), so it never touches your token, logs or prepared extension folders. Run new protocol or URL-guard behaviour through it; `extension/urlguard.js` is deliberately free of browser APIs so the tests can load it directly.

Validate the plugin with `claude plugin validate .` and `claude plugin validate .claude-plugin/marketplace.json`. LibreWolf cannot be loaded by `web-ext` (debug port disabled), and the Firefox `trusted_*` tools (niri + wtype) are deliberately **not** in the automated test because they act on real desktop windows: test them by hand.

## Publishing to addons.mozilla.org

Unlisted signing is done (see docs/SIGNING.md); a public listing is not. What is ready: the token and address are set on the extension's settings page (no generated `config.js` is required for users), the manifest declares `data_collection_permissions: none`, and the code is plain unminified JavaScript. What is still needed: your own AMO account, an add-on id you own (the current `browser-mcp@local` is for development), a privacy statement, and reviewer notes explaining that the add-on talks only to `127.0.0.1`.

## Notes

- Firefox stays on Manifest V2 because it keeps persistent background pages there; Chromium requires MV3, hence the second manifest and the keepalive (server ping every 20 s plus a 30 s alarm).
- Ideas not done: OS-level mouse input (uinput/ydotool needs a root-owned device and a daemon, which was a deliberate non-goal), file upload through the native chooser, cross-origin iframes, a options page for the token.

## Performance

Every call is timed in the action log: `ms` is the whole call, `extMs` the time inside the extension. Measured with the end-to-end test (`BMCP_TIMINGS=1 node test/e2e.mjs` prints the log), the server adds about 1 ms per call; everything else is the browser and deliberate waits. That is why the server stays in Node: a Rust rewrite would not change these numbers.

Typical averages on Chromium (Linux, local test page): snapshot, eval, cookies 1 to 2 ms; click and type about 140 ms in quiet mode and 340 ms in show mode (200 ms waiting for a navigation to start, 300 ms cursor glide); `go back` 0.2 s. Waits are event based: after an action the extension waits 200 ms for a navigation to begin and then until the page has loaded, instead of a fixed 400 ms. A navigation that starts later than that (a delayed script) is reported with the old url; call `tabs` again.
