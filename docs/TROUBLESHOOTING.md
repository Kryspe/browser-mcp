# Troubleshooting

| Message or symptom | Cause and fix |
|---|---|
| `no browser connected: open Firefox/LibreWolf with the browser-mcp extension loaded` | The extension is not loaded (temporary add-ons vanish on restart), or the server just started (wait up to 10 s). Check `about:debugging#/runtime/this-firefox` and reload the extension. |
| `port 8787 is taken, probably by another ...` | Another MCP client session already runs the server. Close it, or use a different `BROWSER_MCP_PORT` (see [SETUP](SETUP.md#changing-the-port)). |
| `token missing: run node server/init.mjs first` | Run `node server/init.mjs`, then reload the extension. |
| Extension loaded but never connects | `extension/config.js` is missing or has a different token/port than the server: re-run `init.mjs` and **reload** the extension. Also check the extension's console (`about:debugging`, Inspect) for WebSocket errors. |
| `several browsers connected (Firefox, LibreWolf): pass "browser"` | Add `browser: "firefox"` (or `"librewolf"`, or an id prefix from `browsers`). |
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
