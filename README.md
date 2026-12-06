# browser-mcp

Let an AI agent (Claude Code or any MCP client) use your **real, logged-in browser**: read pages, click, type, take screenshots, manage tabs, cookies, history and more. Think "Claude in Chrome", but for **Firefox, LibreWolf, Chrome, Edge, Brave and friends**, on Linux, macOS and Windows.

[![CI](https://github.com/Kryspe/browser-mcp/actions/workflows/ci.yml/badge.svg)](https://github.com/Kryspe/browser-mcp/actions/workflows/ci.yml)

```
MCP client --stdio-- server/index.mjs --ws://127.0.0.1:8787-- extension (in your browser)
(Claude Code)        (starts on demand)   token + origin check
```

- Works with the browser you already use, with your sessions and extensions. No separate automation browser, no profile copy.
- Nothing runs permanently: the server is started by your MCP client and exits with it.
- Several browsers at once (for example Firefox and LibreWolf), addressed by name.

> **Read [SECURITY.md](SECURITY.md) before installing.** The extension can read and act on every page you are logged in to. Only run it with an AI client you trust, and treat web page text as untrusted.

## Status and support

| Browser family | Extension | Page tools | `trusted_*` input |
|---|---|---|---|
| Firefox, LibreWolf (Zen and other forks: untested) | Manifest V2, folder `extension` | Tested: Firefox 161 headless in CI, Firefox and LibreWolf 161 by hand | Real OS keys, **Linux + Wayland + niri + wtype only** |
| Chrome, Chromium, Edge, Brave, Opera, Vivaldi | Manifest V3, folder `extension-chromium` | Tested: Chromium 159 in CI on Linux, macOS and Windows. Other brands share the engine but are not tested individually | Real events through the Chrome debugger protocol, **every OS** (Chromium shows a "debugging this browser" bar meanwhile) |

| Part | Status |
|---|---|
| Server on Linux, macOS, Windows | CI runs the full end-to-end test on all three (Chromium) and on Linux (Firefox) |
| MCP clients | Built and tested with Claude Code. Any client that speaks MCP over stdio should work, see [docs/CLIENTS.md](docs/CLIENTS.md) (configs there are untested) |
| Node.js | 20 or newer (CI tests 20 and 22) |
| Mozilla add-on listing | Not published. Planned for later, see [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md#publishing-to-addonsmozillaorg) |

## Quick start

### Claude Code plugin (recommended)

```
/plugin marketplace add Kryspe/browser-mcp
/plugin install browser-mcp@browser-mcp
```

(On Claude Code 2.1.275 or newer, `/plugin install browser-mcp --marketplace Kryspe/browser-mcp` does both in one step.) Restart Claude Code. The first start installs the server's dependencies (a few seconds, needs Node.js with npm) and creates everything else by itself. The plugin also adds two skills: `browser-mcp` (how and when to use the tools, safety rules) and `browser-setup` (connecting and repairing).

Then load the extension in each browser you want to control:

- **Firefox / LibreWolf:** open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on...**, choose `manifest.json` in the `extension` folder.
- **Chrome / Edge / Brave / Opera / Vivaldi:** open `chrome://extensions` (or `edge://extensions`), switch on **Developer mode**, click **Load unpacked**, choose the `extension-chromium` folder.

> Want it to survive browser restarts and update itself? See [docs/SIGNING.md](docs/SIGNING.md) (signed add-on, optional).

> **Load the prepared copy, not the repo folder.** The `extension` folder inside this repository has no token on purpose, so a browser that loads it cannot connect (it shows no error). Always load the folder the server prepares for you (`~/.local/share/browser-mcp/extension` on Linux, see below for macOS and Windows); `node server/init.mjs` prints the exact path.

Both folders are prepared for you in `~/.local/share/browser-mcp/` (Linux), `~/Library/Application Support/browser-mcp/` (macOS) or `%LOCALAPPDATA%\browser-mcp\` (Windows). Then ask Claude to call `browsers`; each connected browser is listed (allow up to 10 seconds).

### Manual install (any MCP client)

```sh
git clone https://github.com/Kryspe/browser-mcp.git
cd browser-mcp/server
npm install
node init.mjs            # prepares both extension folders and prints where they are
claude mcp add --scope user browser -- node "$PWD/index.mjs"    # or the equivalent for your MCP client
```

Load the extension as above, restart the client, call `browsers`. Do not use the plugin and a manual registration at the same time: both would fight for the same port.

Full instructions, other MCP clients, permanent installation and troubleshooting: [docs/SETUP.md](docs/SETUP.md) and [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md).

## Safety controls

- **Show or quiet mode:** by default you see the agent work: a purple cursor glides to each element it clicks or types into, with a ring and a short label ("click", "typing"). Tick **Quiet mode** on the extension's settings page and the page no longer moves under you: no cursor, no scrolling, you only see the results (pages it opens, text it types). Only you can change it, the agent cannot.
- **Toolbar button:** shows a red `AI` badge while the agent is acting, and one click pauses it (`||`). Click again to resume.
- **Blocked sites:** list domains (bank, mail, admin panels) that the agent can neither read nor act on, and that are hidden from tab, history, bookmark and cookie lists. Set them on the extension's settings page or in `~/.config/browser-mcp/blocked.txt`. The agent cannot change the list.
- **Reload on request:** the agent can restart the extension itself after an update (Firefox only), but only if you tick "Allow the agent to reload the extension" on the settings page. Off by default, and only you can turn it on. See [SECURITY.md](SECURITY.md).
- **Action log:** `~/.config/browser-mcp/actions.log` records time, browser, tool, site and how long the call took for every call, never page content, typed text, code or cookie values. The site is the host name only, and the file is deleted after 30 days without use.

Details in [docs/SETUP.md](docs/SETUP.md#settings-blocked-sites-pause-and-log) and [SECURITY.md](SECURITY.md).

## What the agent can do

Page: `tabs open navigate go activate close snapshot page_text click type press scroll hover drag wait screenshot eval`
Forms: `fill_form select_option set_checked`
Debugging: `console network` (what the page logged, which requests it made)
Browser data: `cookies history bookmarks downloads windows`
Real input events (isTrusted=true): `trusted_type trusted_click trusted_key trusted_text` (Chromium everywhere, Firefox on Linux/niri)

The central idea: `snapshot` returns the page as text with reference ids (`[e12] button "Sign in"`), and `click` / `type` take those ids. Details for every tool: [docs/TOOLS.md](docs/TOOLS.md).

Some ideas here (dialog handling, console and network reading, form tools) come from a friend's `librewolf-mcp` project, used with permission and reimplemented for this architecture.

## Known limits

- `click`, `type`, `press`, `hover`, `drag` send **synthetic** events (`isTrusted=false`). Some sites and anti-bot systems ignore them. The `trusted_*` tools send real events: on Chromium keyboard and mouse through the debugger protocol, on Firefox only keyboard and only on Linux/niri.
- No access to browser-internal pages (`about:`, `chrome://`), the add-on stores, `view-source:`, the built-in PDF viewer or cross-origin iframes (the browser blocks content scripts there). Top frame only.
- No file upload through the native file chooser (deliberately not offered: it would let an agent pick any file on your disk).
- Firefox: temporary add-ons disappear when the browser restarts; permanent install needs a signed build ([docs/SETUP.md](docs/SETUP.md#permanent-install-signing)). Chromium: an unpacked extension stays, but Chrome may nag about developer-mode extensions at startup.
- One MCP client at a time per port (default 8787).

## Development

See [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) and [CONTRIBUTING.md](CONTRIBUTING.md). Changes are listed in [CHANGELOG.md](CHANGELOG.md). Pull requests and issues are welcome.

## License

[MIT](LICENSE)
