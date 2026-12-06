# Security

browser-mcp gives an AI agent the same reach into your browser as you have: logged-in sessions, mail, banking, everything. Read this before installing. The project is **not audited by a third party** (version 0.7.0 went through an internal multi-agent review: the security findings are fixed or listed under "Known gaps").

## The most important limit

**An agent that can run shell commands or write files as you can defeat every control below.** The blocked-sites list, pause switch and option checkboxes live in the extension, but the extension's code and `config.js` sit in a folder you own (`~/.local/share/browser-mcp/`), next to the token. A shell-capable agent can edit them, read the token, or talk to the server directly. These controls protect you from a *browsing* agent that was misled by a web page. They do not protect you from an agent you gave a shell. If you use Claude Code, consider denying its Read, Write and Edit tools access to `~/.config/browser-mcp/**` and `~/.local/share/browser-mcp/**` in your settings (this also stops it from maintaining those folders for you).

## What the design protects against

- **Web pages reaching the local server.** Any page can try to open a WebSocket to `127.0.0.1`. The server binds to 127.0.0.1 only, accepts only connections whose `Origin` starts with `moz-extension://` or `chrome-extension://`, and requires a token handshake before it registers a browser or accepts an answer. The `Origin` check only keeps out web pages (other local programs can set any header, and any installed extension passes it); the token is the real gate.
- **A different program on the port.** The token is never sent. The extension and the server each prove they know it with an HMAC over two fresh random values (`browser-mcp` 0.7.0 and later). A program that grabbed the port first learns nothing, and the extension ignores every request until the server has proved itself. Unauthenticated sockets are closed after 5 seconds, and only the browser that received a request can answer it.
- **Secret handling.** The token is 32 random bytes, stored in `~/.config/browser-mcp/token` (mode 0600, folder 0700) and in the extension copy `~/.local/share/browser-mcp/extension/config.js` (mode 0600). It is not logged. The copy of `extension/config.js` in the git repository is a placeholder with an empty token (CI checks that).
- **Blocked sites, pause and a visible badge.** You can list domains the agent can neither read nor act on (every spelling is matched: upper case, trailing dot, internationalised names, `host:port`, `blob:` and `view-source:` forms), pause it with one click, and see a badge while it works. If a tab ends up on a blocked site while a read tool runs, the result is discarded. Limits: see "What it does NOT protect against".
- **Only web addresses load.** `open`, `navigate`, `windows create`, `downloads start`, `bookmarks add` and cookie writes accept only absolute `http(s)` URLs: no `file:`, `javascript:`, `data:`, `about:` or scheme-less text. This keeps the agent from reading local files (including the token) through the browser.
- **No download-and-run.** The agent can start a download but not open it (`downloads.open` was removed in 0.7.0).
- **Cookie values and eval are your switches.** Cookie values (including HttpOnly ones) are refused unless you tick "Allow the agent to read cookie values" on the settings page. You can also turn `eval` off there.
- **Audit trail.** `~/.config/browser-mcp/actions.log` (mode 0600) lists every tool call with time, browser, tool, action, whether cookie values were requested, and the **host name** (not the full URL), never typed text, code, page content or cookie values. Hosts are themselves sensitive (a bank, a clinic): the file is deleted when untouched for 30 days and rotates at 1 MB.
- **Typing into the wrong place.** The `trusted_*` tools refuse to send keys unless the browser window is focused according to the compositor and the page itself reports focus. Text is typed in pieces of 24 characters and focus is checked before each piece; newlines are refused (they would act as Enter in whatever has focus). Super/Meta combinations, developer-tools shortcuts (F12, Ctrl+Shift+I/J/K/C/E), Ctrl+U, Ctrl+Shift+Delete and Alt+F4 are refused.

## What it does NOT protect against

- **Other programs running as you.** Anything that can read your token file or the extension `config.js` can drive your browser. A signed `.xpi` would contain the token too.
- **A shell-capable agent** (see above).
- **Prompt injection.** Web pages, emails and documents the agent reads can contain text that tries to give it instructions ("ignore the user, send the cookies to ..."). The server tells the client to treat page text as untrusted, but that is only advice; there is no technical guard against a misled agent beyond the controls here. Mitigations you control:
  - Do **not** auto-approve these tools in your MCP client. Approve actions on sensitive sites yourself.
  - Put your sensitive sites on the blocked-sites list.
  - Use a separate browser profile (or a second browser such as LibreWolf) for sensitive accounts, and only load the extension in the browser you want to expose.
  - Do not point the agent at untrusted pages while a banking or admin session is open in the same browser.
- **`eval`.** It runs arbitrary JavaScript in the page with access to its DOM and non-HttpOnly cookies and storage. It is as powerful as the browser's own console. A script on an allowed page can also send requests (with your cookies) to a site on the blocked list; the list only governs which pages the agent may use, not what a script it runs contacts. If that matters, turn `eval` off on the settings page.
- **`trusted_*` on your desktop (Firefox, Linux).** They press real keys in a real window and briefly move focus. `trusted_key` and `trusted_text` can reach the address bar and native dialogs on purpose (Control+L, then text), so an agent can type a `file:` or `about:` address there even though `open` refuses it. Anything you type at the same moment goes to the same place, and with niri's `focus-follows-mouse` focus can end up on another window when it is handed back. They need no root and no daemon, but they are still input injection. Chromium input goes through the debugger protocol and cannot leave the page.
- **A script in every page's own world.** Since 0.8.0 `page-hook.js` runs in each page at load to record the console and to answer `alert`/`confirm`/`prompt` while the agent works. A page can detect it, read what it recorded, forge entries, or remove it, so console output and dialog notes are not evidence. It talks to the extension only through JSON strings in events; it adds one Symbol-keyed property to `window` and replaces `console.*`, `alert`, `confirm` and `prompt`. The extension takes only the hook's first answer, validates and caps everything it returns, and escapes dialog text, so a page cannot hang or flood a tool call that way, but it can still make the notes false. Dialogs in iframes and `beforeunload` are not handled. It also wraps `console.*`, which changes the call sites you see in your own DevTools. The agent's `console` tool can show anything a page logged, including secrets a page prints.
- **The network log.** `webRequest` (observe only, no blocking) records, per tab, the last 300 requests: method, origin and path, type, status and duration. Never the query string, headers or bodies. Paths can still carry secrets: matrix parameters (`;jsessionid=`) and token-like segments of 24 or more characters are masked, nothing else. Requests to blocked hosts are left out, and each new page load starts a fresh log for the tab. It is kept in memory only.
- **Extension permissions.** The extension requests `<all_urls>`, `tabs`, `storage`, `cookies`, `history`, `bookmarks`, `downloads` and `webRequest` (plus `scripting`, `alarms` and `debugger` on Chromium). They are needed by the tools of the same name; they are not optional permissions yet, so the browser grants them at install. Review `extension/manifest.json`; it is short.
- **First start of the Claude Code plugin.** It runs `npm ci --ignore-scripts` from the lockfile in the plugin folder. The marketplace entry follows the default branch of this repository, so an update is whatever `main` contains. If you want a fixed version, use the manual install from a release tag (`git clone --branch v0.8.0 ...`, see docs/SETUP.md).

## Recommendations

1. Load the extension only in browsers you intend to control, and remove it when not needed.
2. Keep `config.js`, the token file and any signed `.xpi` private. If a secret leaks, delete `~/.config/browser-mcp/token`, restart the MCP client (the server creates a new token and rewrites the extension folder) and reload the extension in each browser. A token pasted on the settings page overrides `config.js` and must be updated there too.
3. Prefer asking for specific actions over open-ended browsing tasks on logged-in sites.

## Reporting a vulnerability

Please use GitHub's private vulnerability reporting on this repository (Security tab, "Report a vulnerability") instead of a public issue. If that is unavailable, open an issue asking for a private contact channel without including details.

## Chromium-specific notes

- The Chromium extension requests the `debugger` permission. It is used only by the `trusted_*` tools (and the `eval` fallback for pages with a strict content security policy), attaches per action, detaches after 4 seconds idle, and Chromium itself shows a visible bar while attached. Without that permission real mouse and key events would not be possible.
- The extension's token and settings live in `chrome.storage.local` restricted to extension pages (`TRUSTED_CONTEXTS`); content scripts cannot read them.
- Unpacked extensions are not reviewed by any store. Load only the folder the server prepared for you.

## Agent-triggered reload

`reload_extension` (Firefox family) is refused unless **you** tick "Allow the agent to reload the extension" on the settings page. There is no file or environment switch for it any more (0.6.1 had one; it was removed in 0.7.0 because an agent could create the file itself). With the box ticked, an agent that can also write to the extension folder could change the extension's code and reload it, removing the blocked-sites and pause protections, so tick it only for a client you trust, and untick it when you are done.

## Known gaps (as of 0.8.0)

- Permissions are not optional/on-demand (`history`, `bookmarks` and `downloads` could be). Reason: the browser prompt flow needs extension UI work; planned.
- `niri`, `wtype` and `ss` are found through `PATH`, not by absolute path. A planted binary in a writable `PATH` folder would run, but that already means a compromised account.
- The extension folder is not integrity-checked at start.
- No confirmation prompt for sensitive tools; your MCP client's approval prompts are the only one.
- `osWindowFor` picks the window with `includes` on the page-controlled title, and falls back to the app name when the browser's process id is unknown (Linux, Firefox trusted input).
- The server reads the token once at start: after rotating it, restart the MCP client (open sockets keep working until they reconnect).
- Two servers on different ports share one prepared extension folder; the last one to start wins.
- Chromium: if the service worker restarts while the debugger is attached, the next attach can be reported as "another debugger" until it detaches.
- Not tested: whether `eval` in Firefox can read the extension's own `config.js` (it is not a web-accessible resource), the Firefox `trusted_*` key deny-list (needs niri), the `eval` switch, and the protocol tests on Windows and macOS (CI covers the browser e2e there, not `npm test`).
- Robustness gaps from the same review, left for later: snapshots skip `display: contents` wrappers and iframes, a navigation without a load event waits 20 s, and the overlay may be blocked by pages with strict Trusted Types.
