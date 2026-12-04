# Setup

## Requirements

- Firefox (115 or newer; developed on 161), LibreWolf, or a Chromium-based browser (Chrome, Edge, Brave, Opera, Vivaldi; version 116 or newer), on the machine where your MCP client runs. Linux, macOS and Windows.
- Node.js and npm. Developed on Node 26; the MCP SDK needs 18 or newer.
- An MCP client such as Claude Code.
- Optional, for `trusted_*` on **Firefox**: Linux with Wayland, the [niri](https://github.com/YaLTeR/niri) compositor, and `wtype` (`sudo pacman -S wtype`, or your distribution's package).

## 1. Install the server

### Option A: Claude Code plugin

```
/plugin marketplace add Kryspe/browser-mcp
/plugin install browser-mcp@browser-mcp
```

Restart Claude Code. The plugin registers the MCP server (named `browser`) and two skills. On first start the server installs its npm dependencies, creates the secret token, and writes a ready-to-load extension folder (see step 2). Nothing else to run. If you registered the server manually before, remove that registration first (`claude mcp remove browser`).

### Option B: manual (any MCP client)

```sh
git clone https://github.com/Kryspe/browser-mcp.git   # add --branch v0.7.0 to pin a release
cd browser-mcp/server
npm ci
node init.mjs
```

`init.mjs` never prints the secret. It

- creates `~/.config/browser-mcp/token` (random, mode 0600) if it does not exist;
- copies the extension to `~/.local/share/browser-mcp/extension` (or `$XDG_DATA_HOME/browser-mcp/extension`) and writes `config.js` there (endpoint and the same token, mode 0600).

Running it again keeps the token. Never commit or share a `config.js` that contains a token (the one in the repository holds none).

Register the server with your MCP client:

**Claude Code**

```sh
claude mcp add --scope user browser -- node /absolute/path/to/browser-mcp/server/index.mjs
```

`--scope user` makes it available in every project; omit it to limit it to the current project. Registering edits `~/.claude.json`, so back it up first if you care about that file. Restart Claude Code afterwards: MCP tools are loaded at session start.

**Other MCP clients** (untested): add a stdio server entry, for example

```json
{
  "mcpServers": {
    "browser": {
      "command": "node",
      "args": ["/absolute/path/to/browser-mcp/server/index.mjs"]
    }
  }
}
```

## 2. Load the extension

The server keeps two ready-to-load copies, refreshed every time it starts (so paths stay the same across plugin updates):

| | Firefox, LibreWolf | Chrome, Edge, Brave, Opera, Vivaldi |
|---|---|---|
| Folder, Linux | `~/.local/share/browser-mcp/extension` | `~/.local/share/browser-mcp/extension-chromium` |
| Folder, macOS | `~/Library/Application Support/browser-mcp/extension` | `~/Library/Application Support/browser-mcp/extension-chromium` |
| Folder, Windows | `%LOCALAPPDATA%\browser-mcp\extension` | `%LOCALAPPDATA%\browser-mcp\extension-chromium` |

(`$XDG_DATA_HOME` is honoured on Linux. Run `node server/init.mjs` to print the exact paths on your machine.)

### Firefox and LibreWolf

1. Open `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on...**
3. Choose `manifest.json` in the `extension` folder.

A temporary add-on is removed when the browser closes, so repeat this after each restart, or follow [Permanent install](#permanent-install-signing). LibreWolf works the same way. The automated test (`web-ext run`) cannot load extensions into LibreWolf because LibreWolf turns off the remote debugging port; the manual method does not need it.

### Chrome, Edge, Brave, Opera, Vivaldi

1. Open `chrome://extensions` (`edge://extensions`, `brave://extensions`, ...).
2. Switch on **Developer mode**.
3. Click **Load unpacked** and choose the `extension-chromium` folder.

It stays installed across restarts; Chrome may show a "disable developer mode extensions" notice at startup. The first time you use a `trusted_*` tool, Chromium shows a "browser-mcp bridge started debugging this browser" bar; it disappears a few seconds after the last such call. That bar is Chromium's own safety feature and cannot be turned off from the extension.

The extension is a service worker that Chromium may put to sleep. The server pings it and an alarm wakes it, so it reconnects within about 30 seconds after an idle period.

## 3. Restart your MCP client

If you have not already. The server only starts with the client.

## 4. Check it works

Open the browser(s), restart your MCP client, and ask it to call the `browsers` tool. Expected output: one entry per connected browser, like

```json
[
  { "name": "Firefox",   "id": "8717ad00", "pid": 37445, "ua": "..." },
  { "name": "LibreWolf", "id": "6a39b8bf", "pid": 36484, "ua": "..." }
]
```

The extension retries every 1 to 10 seconds, so after starting the client wait up to 10 seconds. With more than one browser connected, every tool needs `browser: "firefox"` (name) or `browser: "<id prefix>"`. With one browser it is optional.

Then try: "Open example.com, take a snapshot and tell me what is on the page."

## Settings, blocked sites, pause and log

Open the extension's settings page: `about:addons` -> browser-mcp bridge -> Preferences (or the `settings` address shown by the `browsers` tool).

- **Blocked sites:** one domain per line (`mybank.com`; subdomains are included). Blocked sites cannot be read or acted on, and are hidden from `tabs`, `history`, `bookmarks`, `downloads` and `cookies` results. A tool call that targets one fails with a `blocked:` message. The checks run in the extension, so the agent cannot switch them off: every tool refuses to act on the extension's own pages (tested), and the settings are stored where page scripts and `eval` cannot see them.
- **Permanent list for a temporary add-on:** settings made on the page are lost when a temporary add-on is removed at browser restart. To keep a list, put the domains in `~/.config/browser-mcp/blocked.txt` (one per line, `#` for comments). The server writes them into the extension folder at every start, so they apply after you load it again.
- **Pause:** click the toolbar button (badge `||`) or tick "Pause the agent" in the settings. While paused, every request is refused.
- **Working badge:** a red `AI` on the toolbar button while a request runs, so you can see that the agent is acting.
- **Token and address:** only needed for builds without a baked-in token (for example a listing on addons.mozilla.org). Paste the contents of `~/.config/browser-mcp/token`. The address must be this machine.
- **Action log:** `~/.config/browser-mcp/actions.log` (mode 0600, rotated at 1 MB to `actions.log.1`): one JSON line per tool call with time, browser, tool, site and, for failures, a short error. No page content, typed text, JavaScript or cookie values; the site is the host name only, and the file is deleted after 30 days without use. Disable with `BROWSER_MCP_NO_LOG=1`, or move it with `BROWSER_MCP_LOG=/path`.

Limits of the blocklist: it is checked per request against the tab's *current* address, so a page that redirects the agent onto a blocked site is caught on the next call (the result of the navigating call already shows `[blocked]`). It does not cover other programs, other browser profiles without the extension, or content shown inside an allowed page's iframes.

### Show mode and quiet mode

On the settings page, **Quiet mode** off (default) shows a cursor, a highlight ring and a label for every click, type, hover and drag, and the page scrolls to the target. On, nothing moves: clicks and typing are sent without scrolling or an overlay. The `scroll` tool still jumps to the new position for 0.3 s (so lazy-loaded content appears for the agent) and then back. Real-input tools (`trusted_*`) always scroll the target into view because a real click needs it on screen. You can also set `mode: "quiet"` in the `config.js` of your extension copy as the default.

## Several browsers and names

The extension cannot tell Firefox from LibreWolf (both report "Firefox"). On Linux the server looks up the process that owns the connection (`ss` plus `/proc`) and names it correctly; that process id also lets the `trusted_*` tools find the right window. On macOS and Windows this lookup does not exist, so both browsers appear as "Firefox": use the `id` instead.

## Changing the port

Default is 8787. To change it, set `BROWSER_MCP_PORT` for the server **and** re-run `BROWSER_MCP_PORT=9000 node init.mjs` (the server also rewrites the extension folder with that port at every start), then reload the extension in the browser. For Claude Code pass it with `-e BROWSER_MCP_PORT=9000` on `claude mcp add` (see `claude mcp add --help`; not tested).

## Updating

Plugin: update it from `/plugin`, then restart Claude Code. Manual install: `git pull` and `cd server && npm ci`.

In both cases the extension copy in `~/.local/share/browser-mcp/extension` is refreshed when the server next starts, but each browser keeps running the old code until you click **Reload** next to the extension in `about:debugging`. Server and extension changes are only picked up after a restart of the client **and** a reload of the extension.

## Permanent install (signing)

Release Firefox and LibreWolf only keep signed extensions across restarts. Mozilla signs self-distributed ("unlisted") extensions for free:

1. Create an account and API credentials at <https://addons.mozilla.org/developers/addon/api/key/>.
2. Work in the ready-to-load folder (it contains your `config.js`): `cd ~/.local/share/browser-mcp/extension`. Change `browser_specific_settings.gecko.id` in its `manifest.json` to something unique to you, for example `browser-mcp@yourname`. The server overwrites `manifest.json` at its next start, so sign a separate copy: `cp -r ~/.local/share/browser-mcp/extension ~/browser-mcp-signing && cd ~/browser-mcp-signing` and edit the id there.
3. Sign (credentials via environment variables, never in a file in a repository):
   ```sh
   WEB_EXT_API_KEY=... WEB_EXT_API_SECRET=... npx web-ext sign --channel=unlisted
   ```
4. In the browser open `about:addons`, use the gear menu, **Install Add-on From File...**, and pick the `.xpi` from `web-ext-artifacts/`.

**Important:** the signed `.xpi` contains your `config.js`, which contains your secret token. Never upload or share it; every user must sign their own build. `*.xpi` and `web-ext-artifacts/` are git-ignored.

Alternatives: Firefox Developer Edition, Nightly and ESR builds honour `xpinstall.signatures.required = false` in `about:config` and accept the unsigned add-on permanently. Whether LibreWolf honours that preference is untested. Signing was not tested end to end either.

## Optional: real keyboard input on Firefox (`trusted_*`)

Chromium needs nothing extra: it uses the debugger protocol. This section is for Firefox and LibreWolf on Linux.

These tools need Linux, Wayland, niri and `wtype`. They briefly focus the browser window through niri, press real keys with `wtype`, then return focus to the window you were in. If you use niri's `focus-follows-mouse`, keep the pointer still during an action, otherwise focus may end up on the window under the pointer when it is handed back. See [SECURITY.md](../SECURITY.md) for what this means for safety.
