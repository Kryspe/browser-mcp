# Setup

## Requirements

- Firefox (115 or newer; developed on 161) or LibreWolf, on the machine where your MCP client runs.
- Node.js and npm. Developed on Node 26; the MCP SDK needs 18 or newer.
- An MCP client such as Claude Code.
- Optional, for the `trusted_*` tools: Linux with Wayland, the [niri](https://github.com/YaLTeR/niri) compositor, and `wtype` (`sudo pacman -S wtype`, or your distribution's package).

## 1. Get the code and create the secret

```sh
git clone https://github.com/Kryspe/browser-mcp.git
cd browser-mcp/server
npm install
node init.mjs
```

`init.mjs` does two things and never prints the secret:

- creates `~/.config/browser-mcp/token` (random, mode 0600) if it does not exist;
- writes `extension/config.js` (the endpoint and the same token, mode 0600). This file is in `.gitignore`. Never commit or share it.

Running it again keeps the existing token.

## 2. Load the extension

Do this in every browser you want the agent to control.

1. Open `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on...**
3. Choose `extension/manifest.json` from this repository.

The extension shows no icon and no window. It connects to the local server whenever one is running. A temporary add-on is removed when the browser closes, so repeat this after each restart, or follow [Permanent install](#permanent-install-signing).

LibreWolf works the same way. Note that the automated test (`web-ext run`) cannot load extensions into LibreWolf because LibreWolf turns off the remote debugging port; the manual method above does not need it.

## 3. Register the server with your MCP client

### Claude Code

```sh
claude mcp add --scope user browser -- node /absolute/path/to/browser-mcp/server/index.mjs
```

`--scope user` makes it available in every project; omit it to limit it to the current project. Registering edits `~/.claude.json`, so make a backup first if you care about that file. Restart Claude Code afterwards: MCP tools are loaded at session start.

### Other MCP clients

Add a stdio server entry, for example:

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

Other clients are untested.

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

## Several browsers and names

The extension cannot tell Firefox from LibreWolf (both report "Firefox"). On Linux the server looks up the process that owns the connection (`ss` plus `/proc`) and names it correctly; that process id also lets the `trusted_*` tools find the right window. On macOS and Windows this lookup does not exist, so both browsers appear as "Firefox": use the `id` instead.

## Changing the port

Default is 8787. To change it, set `BROWSER_MCP_PORT` for the server **and** re-run `BROWSER_MCP_PORT=9000 node init.mjs` so `extension/config.js` points at the same port, then reload the extension. For Claude Code pass it with `-e BROWSER_MCP_PORT=9000` on `claude mcp add` (see `claude mcp add --help`; not tested).

## Updating

```sh
git pull
cd server && npm install
```

Then reload the extension in each browser (**Reload** next to it in `about:debugging`) and reconnect or restart your MCP client. Server and extension changes are only picked up after those steps. Re-running `init.mjs` is safe.

## Permanent install (signing)

Release Firefox and LibreWolf only keep signed extensions across restarts. Mozilla signs self-distributed ("unlisted") extensions for free:

1. Create an account and API credentials at <https://addons.mozilla.org/developers/addon/api/key/>.
2. In `extension/manifest.json` change `browser_specific_settings.gecko.id` to something unique to you, for example `browser-mcp@yourname`.
3. Sign (credentials via environment variables, never in a file in the repository):
   ```sh
   cd extension
   WEB_EXT_API_KEY=... WEB_EXT_API_SECRET=... npx web-ext sign --channel=unlisted
   ```
4. In the browser open `about:addons`, use the gear menu, **Install Add-on From File...**, and pick the `.xpi` from `web-ext-artifacts/`.

**Important:** the signed `.xpi` contains your `config.js`, which contains your secret token. Never upload or share it; every user must sign their own build. `*.xpi` and `web-ext-artifacts/` are git-ignored.

Alternatives: Firefox Developer Edition, Nightly and ESR builds honour `xpinstall.signatures.required = false` in `about:config` and accept the unsigned add-on permanently. Whether LibreWolf honours that preference is untested. Signing was not tested end to end either.

## Optional: real OS keyboard input (`trusted_*`)

These tools need Linux, Wayland, niri and `wtype`. They briefly focus the browser window through niri, press real keys with `wtype`, then return focus to the window you were in. If you use niri's `focus-follows-mouse`, keep the pointer still during an action, otherwise focus may end up on the window under the pointer when it is handed back. See [SECURITY.md](../SECURITY.md) for what this means for safety.
