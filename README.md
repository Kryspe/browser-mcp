# browser-mcp

Let an AI agent (Claude Code or any MCP client) use your **real, logged-in Firefox or LibreWolf**: read pages, click, type, take screenshots, manage tabs, cookies, history and more. Think "Claude in Chrome", but for Firefox-based browsers.

```
MCP client --stdio-- server/index.mjs --ws://127.0.0.1:8787-- extension (in your browser)
(Claude Code)        (starts on demand)   token + origin check
```

- Works with the browser you already use, with your sessions and extensions. No separate automation browser, no profile copy.
- Nothing runs permanently: the server is started by your MCP client and exits with it.
- Several browsers at once (for example Firefox and LibreWolf), addressed by name.

> **Read [SECURITY.md](SECURITY.md) before installing.** The extension can read and act on every page you are logged in to. Only run it with an AI client you trust, and treat web page text as untrusted.

## Status and support

| Part | Status |
|---|---|
| Page tools (snapshot, click, type, tabs, screenshot, eval, ...) | Tested on Firefox 161 and LibreWolf 161, Linux |
| Browser data tools (cookies, history, bookmarks, downloads, windows) | Tested on Firefox 161 (headless), Linux |
| `trusted_*` tools (real OS key events) | Linux + Wayland + [niri](https://github.com/YaLTeR/niri) + `wtype` only. Tested on Firefox and LibreWolf 161 |
| macOS, Windows, other Linux desktops | Page tools should work, but are **untested**. `trusted_*` will not work |
| Zen and other Firefox forks | Untested |
| Chrome, Edge, Brave | Not supported (the extension is Manifest V2 for Firefox) |
| Node.js | Developed on Node 26. The MCP SDK needs 18 or newer, older versions are untested |

## Quick start

```sh
git clone https://github.com/Kryspe/browser-mcp.git
cd browser-mcp/server
npm install
node init.mjs            # creates a secret token and extension/config.js
```

1. In Firefox or LibreWolf open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on** and pick `extension/manifest.json`. Repeat in each browser you want to control.
2. Register the server with your MCP client. For Claude Code:
   ```sh
   claude mcp add --scope user browser -- node /absolute/path/to/browser-mcp/server/index.mjs
   ```
3. Restart the client and ask it to call `browsers`. You should see your browser listed.

Full instructions, other MCP clients, permanent installation and troubleshooting: [docs/SETUP.md](docs/SETUP.md) and [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md).

## What the agent can do

Page: `tabs open navigate go activate close snapshot click type press scroll hover drag wait screenshot eval`
Browser data: `cookies history bookmarks downloads windows`
Real OS keyboard input (Linux/niri): `trusted_type trusted_click trusted_key trusted_text`

The central idea: `snapshot` returns the page as text with reference ids (`[e12] button "Sign in"`), and `click` / `type` take those ids. Details for every tool: [docs/TOOLS.md](docs/TOOLS.md).

## Known limits

- `click`, `type`, `press`, `hover`, `drag` send **synthetic** events (`isTrusted=false`). Some sites and anti-bot systems ignore them. The `trusted_*` tools send real key events but only on Linux/niri, and only keyboard (no mouse coordinates).
- No access to `about:` pages, addons.mozilla.org, `view-source:`, the built-in PDF viewer or cross-origin iframes (the browser blocks content scripts there). Top frame only.
- Temporary add-ons disappear when the browser restarts. Permanent install needs your own signed build, see [docs/SETUP.md](docs/SETUP.md#permanent-install-signing).
- One MCP client at a time per port (default 8787).

## Development

See [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md). Pull requests and issues are welcome.

## License

[MIT](LICENSE)
