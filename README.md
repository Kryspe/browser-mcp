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

### Claude Code plugin (recommended)

```
/plugin marketplace add Kryspe/browser-mcp
/plugin install browser-mcp@browser-mcp
```

(On Claude Code 2.1.275 or newer, `/plugin install browser-mcp --marketplace Kryspe/browser-mcp` does both in one step.) Restart Claude Code. The first start installs the server's dependencies (a few seconds, needs Node.js with npm) and creates everything else by itself. The plugin also adds two skills: `browser-mcp` (how and when to use the tools, safety rules) and `browser-setup` (connecting and repairing).

Then load the extension in each browser you want to control:

1. Open `about:debugging#/runtime/this-firefox` and click **Load Temporary Add-on...**
2. Choose `~/.local/share/browser-mcp/extension/manifest.json` (or `$XDG_DATA_HOME/browser-mcp/extension/manifest.json`).
3. Ask Claude to call `browsers`. Each connected browser should be listed (allow up to 10 seconds).

### Manual install (any MCP client)

```sh
git clone https://github.com/Kryspe/browser-mcp.git
cd browser-mcp/server
npm install
node init.mjs            # prints the extension path to load
claude mcp add --scope user browser -- node "$PWD/index.mjs"    # or the equivalent for your MCP client
```

Load the extension as above, restart the client, call `browsers`. Do not use the plugin and a manual registration at the same time: both would fight for the same port.

Full instructions, other MCP clients, permanent installation and troubleshooting: [docs/SETUP.md](docs/SETUP.md) and [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md).

## Safety controls

- **Toolbar button:** shows a red `AI` badge while the agent is acting, and one click pauses it (`||`). Click again to resume.
- **Blocked sites:** list domains (bank, mail, admin panels) that the agent can neither read nor act on, and that are hidden from tab, history, bookmark and cookie lists. Set them on the extension's settings page or in `~/.config/browser-mcp/blocked.txt`. The agent cannot change the list.
- **Action log:** `~/.config/browser-mcp/actions.log` records time, browser, tool and site for every call, never page content, typed text, code or cookie values.

Details in [docs/SETUP.md](docs/SETUP.md#settings-blocked-sites-pause-and-log) and [SECURITY.md](SECURITY.md).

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
