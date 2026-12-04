# Development

## Layout

```
extension/
  manifest.json     MV2, persistent background page, content script on <all_urls>
  background.js     WebSocket client, guard (pause, blocked sites), badge, browser-level handlers
  options.html/.js  settings page (blocked sites, pause, token, address), stored in localStorage
  icons/icon.svg    toolbar icon
  content.js        snapshot with refs, synthetic click/type/key/hover/drag/wait, focus
  config.js         defaults only (NO token): the server writes the real one into the prepared copy, never into the repo
server/
  index.mjs         MCP server (stdio) + WebSocket bridge + trusted_* (niri, wtype)
  start.mjs         plugin entry point: npm install on first start, then index.mjs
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

- Settings live in `localStorage` of the extension pages, not in `storage.local`: content scripts (and so `eval`) can use `storage.local` but only see the web page's `localStorage`. Do not move settings to `storage.local`.
- Every request passes `guard()` in `background.js`, and every tab description passes `brief()`. New tools that touch a tab must be added to `TAB_METHODS`, and new tools that list URLs need an entry in `redact`.
- Never put a token in a file that is tracked by git.

## Adding a tool

1. `background.js`: add a handler to the `H` table, and a content op in `content.js` `OPS` if it touches the DOM.
2. `server/index.mjs`: register it with `def(name, description, zodShape)`. **Declare every parameter in the schema**: undeclared ones are silently dropped (this once hid a missing `button` parameter).
3. Document it in `docs/TOOLS.md`, add a check to `server/test/e2e.mjs`.

Style: no emojis in code or output, keep results JSON-safe, return clear errors that say what to do next.

## Running the tests

```sh
cd server && npm install
npm install --prefix /tmp/webext web-ext        # any location
WEBEXT=/tmp/webext/node_modules/.bin/web-ext node test/e2e.mjs
```

The test starts a local test page, a throwaway headless Firefox profile via `web-ext`, and the real server on port 18787 with a copy of the extension configured for that port, so a running MCP session on 8787 is not affected. It cleans up its own processes and temp directories. Use `BROWSER_BIN=/path/to/browser` to choose another binary. The test sets `BROWSER_MCP_NO_COPY=1` so it never touches your real extension folder.

Validate the plugin with `claude plugin validate .` and `claude plugin validate .claude-plugin/marketplace.json`. LibreWolf cannot be loaded by `web-ext` (debug port disabled), and the `trusted_*` tools are deliberately **not** in the automated test because they act on real desktop windows: test them by hand with a window of your own focused.

## Notes

- The extension is Manifest V2 because Firefox keeps persistent background pages there. A Chrome port would need MV3 (service worker, no persistent WebSocket without keepalive work).
- Ideas not done: OS-level mouse input (uinput/ydotool needs a root-owned device and a daemon, which was a deliberate non-goal), file upload through the native chooser, cross-origin iframes, a options page for the token.
