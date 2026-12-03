---
name: browser-setup
description: Use when the browser tools report "no browser connected", when the user is installing or updating the browser-mcp extension, or when browser tools fail to connect.
---

# Setting up or repairing the browser connection

The plugin has two parts: the MCP server (started by Claude Code) and an extension that must be loaded in each browser.

## First-time setup

1. The server creates everything on first start. The extension folder is
   `${XDG_DATA_HOME:-$HOME/.local/share}/browser-mcp/extension` (run `echo` on that to show the user the real path).
2. Tell the user to do this in each browser (Firefox and/or LibreWolf):
   - open `about:debugging#/runtime/this-firefox`
   - click **Load Temporary Add-on...**
   - choose `manifest.json` inside the extension folder above
3. Wait up to 10 seconds, then call `browsers`. Each browser should appear.

Temporary add-ons disappear when the browser restarts, so this is needed again after each restart (a signed build avoids that: see the project's docs/SETUP.md, "Permanent install").

## When something is wrong

- **Empty `browsers`**: extension not loaded, or the browser restarted. Reload it from `about:debugging`.
- **"port 8787 is taken"**: another Claude session (or a manually registered copy of this server) is running. Only one can hold the port: close the other one.
- **Both browsers named "Firefox"**: name lookup needs Linux; use the `id` from `browsers` instead.
- **After a plugin update**: the extension folder is refreshed at the next server start, but the browser keeps the old code until the user clicks **Reload** next to the extension in `about:debugging`.
- **`trusted_*` errors**: they need Linux, niri and `wtype` installed.

Full table: the project's docs/TROUBLESHOOTING.md. Never ask the user to share the token file or `config.js`.
