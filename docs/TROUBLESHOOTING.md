# Troubleshooting

## A browser connects but `browsers` stays empty, or the error mentions the token handshake

Since 0.7.0 the token is never sent: the extension and server prove they both know it (see SECURITY.md). If the server log says a browser failed the token handshake, or a tool says "N connection(s) failed the token handshake", the extension has an old or different token. Reload the prepared extension folder (`~/.local/share/browser-mcp/extension`, or `extension-chromium`) in that browser; if you pasted a token on the settings page, update or clear it there. An extension older than 0.7.0 cannot talk to a 0.7.0 server and vice versa: update both.

## The extension is loaded but never appears in `browsers`

Most likely it was loaded from the repository's `extension` folder, which has no token. Remove it in `about:debugging` (or `chrome://extensions`) and load the prepared copy instead: `node server/init.mjs` prints the path (Linux: `~/.local/share/browser-mcp/extension`). There is no error message because the server simply refuses the empty token.

| Message or symptom | Cause and fix |
|---|---|
| `no browser connected: open Firefox/LibreWolf with the browser-mcp extension loaded` | The extension is not loaded (temporary add-ons vanish on restart), or the server just started (wait up to 10 s). Check `about:debugging#/runtime/this-firefox` and reload the extension. |
| `port 8787 is taken, probably by another ...` | Another MCP client session already runs the server. Close it, or use a different `BROWSER_MCP_PORT` (see [SETUP](SETUP.md#changing-the-port)). |
| Extension loaded but never connects | The extension copy has a different token or port than the server (for example you loaded an old folder, or deleted the token file): load `~/.local/share/browser-mcp/extension/manifest.json` again, and **reload** the extension after every server update. Also check the extension's console (`about:debugging`, Inspect) for WebSocket errors. |
| `blocked: <domain> is on the user's blocked-sites list` | Working as intended. Remove the domain on the extension settings page (or from `~/.config/browser-mcp/blocked.txt`, then restart the client and reload the extension) if you want the agent to use it. |
| `paused by the user` | You (or someone with browser access) paused the agent. Click the toolbar button or untick "Pause the agent" in the settings. |
| `several browsers connected (Firefox, LibreWolf): pass "browser"` | Add `browser: "firefox"` (or `"librewolf"`, or an id prefix from `browsers`). |
| Plugin: the first start is slow or fails | The server runs `npm ci --ignore-scripts` on first start (needs Node.js 20 or newer with npm, a few seconds). If it failed, run `npm ci --omit=dev --ignore-scripts` once in the plugin folder (`~/.claude/plugins/cache/...`/server) and restart Claude Code. |
| Both browsers show as "Firefox" | The process lookup needs Linux `ss`. Elsewhere use the `id`. |
| `cannot run on this page (about:, addons site, view-source: and PDF viewer are blocked ...)` | The browser forbids extensions there. Navigate to a normal page. |
| `stale or unknown ref eN: take a new snapshot` | The page changed or navigated. Call `snapshot` again. |
| `target not found (...)` | Nothing matched. Call `snapshot` to see the current page. |
| `no tab with id N` | Tab ids change after restarts. Call `tabs`. |
| A click or type "worked" but the site ignored it | The site checks `isTrusted`. Use `trusted_click` / `trusted_type` (Linux + niri), or accept the limit. |
| New code or fix has no effect | Reload the extension **and** reconnect/restart the MCP client. They are separate processes. |
| `wtype is not installed (sudo pacman -S wtype)` | Install `wtype`. The `trusted_*` tools need it. |
| `browser window did not get focus; nothing was typed` | niri did not focus the browser window (different workspace, window rules, or the pid could not be matched). Nothing was sent. |
| `page did not report focus after the window was focused; nothing was typed` | The window is focused but the page is not (for example the address bar has focus, or a popup). Click into the page or close the popup, then retry. |
| `keys were sent but the field does not contain the text` | The keys did not reach the field. Do not assume where they went: check the focused window. |
| `niri failed: ...` / `ss` errors in the server log | The tools use `niri msg` and `ss`; make sure both are on `PATH` for the process that starts the server. |
| Focus ends on a different window after an action | niri `focus-follows-mouse` with the pointer over another window. Keep the pointer still, or turn the option off. |

Server logs go to stderr (your MCP client usually shows them in its MCP log). They contain no secrets.

## I do not see the agent's cursor

Quiet mode may be on (settings page), the action may be in a background tab or an iframe (only the top frame of the visible tab shows it), or the page is one the browser blocks content scripts on. Reload the extension after updating.
