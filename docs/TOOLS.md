# Tool reference

Every tool also accepts `browser` (optional when only one browser is connected): the name (`firefox`, `librewolf`, case-insensitive substring) or the start of the `id` shown by `browsers`. Most tools accept `tabId`; if omitted they act on the active tab of the last focused window. Tab ids differ between browsers and change after a restart.

Refusals: while the user has paused the agent every call fails with `paused by the user`. Calls that target a blocked site fail with `blocked: <domain> is on the user's blocked-sites list`; blocked tabs and entries appear as `[blocked]` or are omitted from lists. Do not retry or work around these: tell the user.

Targets: element tools take one of `ref` (from `snapshot`, like `e12`), `selector` (CSS) or `text` (visible text, `click`/`hover`/`trusted_click` only), plus an optional `index` for the nth match.

## Reading and navigation

| Tool | Parameters | Notes |
|---|---|---|
| `browsers` | - | Connected browsers with name, id, pid, user agent |
| `tabs` | - | All tabs: id, title, url, active, window. Can be long |
| `open` | `url`, `tabId?`, `newTab?` (default true) | Waits for the page to load |
| `navigate` | `url`, `tabId?` | Load a URL in a tab |
| `go` | `action`: back, forward, reload | |
| `activate` / `close` | `tabId` | |
| `snapshot` | `tabId?`, `maxChars?` (1000-200000, default 20000) | Page as text. Interactive elements get `[eN]` refs. Refs stop working after navigation (the error says so): snapshot again |
| `screenshot` | `tabId?`, `scale?` (0.2-1, default 0.7), `format?` (jpeg default, png) | Visible part of the tab; activates the tab first |
| `wait` | `text?` or `selector?`, `timeoutMs?` (max 40000) | Returns whether it appeared |
| `page_text` | `tabId?`, `maxChars?` | The readable text of the page, no refs: for articles and results. Use `snapshot` when you need to click |
| `console` | `tabId?`, `limit?` (default 50), `level?`, `clear?` | What the page logged (log, info, warn, error, debug), uncaught errors, unhandled rejections and CSP violations. Recorded only for pages loaded after the extension started: reload an older tab |
| `network` | `tabId?`, `filter?`, `failedOnly?`, `limit?` | Requests the tab made: method, URL **without query string**, type, status, duration. No headers or bodies. Last 300 per tab since the page loaded (a new page starts a new log); long token-like path segments and `;params` are masked (a Chromium service worker that restarts begins empty) |
| `eval` | `code`, `tabId?` | Runs in the content-script world with full DOM access; page globals via `window.wrappedJSObject`. The last expression is the result, promises are awaited |

## Interacting (synthetic events)

| Tool | Parameters | Notes |
|---|---|---|
| `click` | target, `double?`, `button?` (left, right) | Right click fires a `contextmenu` event, it does not open the browser's own menu |
| `type` | `ref` or `selector`, `text`, `append?`, `submit?` | Replaces content unless `append`. `text` is the text to type here, not a locator. `submit` presses Enter |
| `select_option` | `ref` or `selector`, `value` | Chooses an option of a `<select>` by value or visible text; unknown options list the available ones |
| `set_checked` | `ref` or `selector`, `checked?` (default true) | Clicks only when the state differs, then verifies it. A radio button cannot be unchecked |
| `fill_form` | `fields`: list of `{ ref or selector, value }` | Text fields are typed, selects choose an option, checkboxes and radios take true or false. A failing field does not stop the others: the result lists `failed` with the position |
| `press` | `key`, optional target | e.g. `Enter`, `Escape`, `ArrowDown`, `Control+a` |
| `scroll` | `direction` (up, down, top, bottom), `amount?` px, optional target | |
| `hover` | target | Pointer-move events |
| `drag` | target (source), `toRef`/`toSelector`/`toText`/`toIndex` | HTML5 drag and drop. Libraries that use raw mouse events will not react |

All synthetic events have `isTrusted=false`.

## Browser data

| Tool | Parameters | Notes |
|---|---|---|
| `cookies` | `action` (list, set, remove), `url`, `domain`, `name`, `value`, `path`, `secure`, `httpOnly`, `sameSite`, `expires` (unix seconds), `includeValues?`, `limit?` | Values are **hidden unless `includeValues`**, and `includeValues` is refused unless the user ticked "Allow cookie values" on the settings page: they are login secrets |
| `history` | `action` (search, delete), `query`, `maxResults`, `startTime` (ISO), `url` | `delete` removes one exact URL |
| `bookmarks` | `action` (search, tree, add, remove), `query`, `title`, `url`, `id`, `parentId` | |
| `downloads` | `action` (list, start, cancel), `url`, `filename`, `id`, `limit` | `start` takes an `http(s)` URL only. Opening a downloaded file is not offered |
| `windows` | `action` (list, create, close, focus, state), `windowId`, `url`, `state` | `state`: normal, minimized, maximized, fullscreen |

## Trusted input (isTrusted=true)

**Chromium family (all operating systems):** events go through the Chrome debugger protocol, so no window focus is needed and mouse clicks at the element's position work. Chromium shows a debugging bar while attached (detached after 4 s idle). Keys reach the page only, not browser UI.

**Firefox family (Linux + niri + wtype only):** real OS key events.

Real OS key events, so pages see `isTrusted=true`. They focus the browser window, wait until the page reports focus, press the keys, check the result where possible, then give focus back. Calls are serialised. If anything cannot be confirmed, nothing is typed and an error explains why.

| Tool | Parameters | Notes |
|---|---|---|
| `trusted_type` | `ref`/`selector` (optional), `text`, `append?`, `submit?` | With a target: focuses it, replaces its content (Ctrl+A) unless `append`, types, and verifies the field afterwards. Without a target: types into whatever has focus |
| `trusted_click` | target | Focuses the element and presses Enter (links, buttons) or Space (checkboxes, radios, switches). Only for elements that can take keyboard focus |
| `trusted_key` | `key`, optional target | Combos such as `Control+l`, `Alt+Left`, `Control+Shift+t`. Reaches browser UI and native dialogs too |
| `trusted_text` | `text` | Raw text into whatever has focus, including the address bar (after `trusted_key Control+l`) or a file chooser |

Not covered: mouse movement or clicks at screen coordinates, so canvas widgets, pointer-only controls and real drag operations still do not work.

## Differences between browser families

- `eval` runs in the page's own context on Chromium (page variables are visible); on Firefox it runs in the extension's isolated content-script world (the DOM is shared, page JavaScript variables are not). If a page's content security policy blocks `eval` on Chromium, the call falls back to the debugger protocol.
- `screenshot` `scale` is honoured on Firefox only.
- `back`/`forward` work on pages you reached by clicking, even though Chromium's own back button skips entries without a user gesture.
- There is deliberately no file-upload tool.

## JavaScript dialogs

While the agent works on a tab, `alert`, `confirm` and `prompt` are answered automatically instead of freezing the page: OK for alert, Cancel for confirm and prompt (never agreement to something you did not see). The result of the tool call lists them under `dialogs`. The moment you click or type in the page yourself, dialogs are yours again. Real (trusted) input also hands them back, so a dialog opened by a `trusted_*` action stays open. This needs the page-hook script, so it applies to pages loaded after the extension started. Dialogs in iframes and `beforeunload` prompts are not handled.

## Show mode and quiet mode

`click`, `type`, `hover` and `drag` show a cursor, ring and label and scroll to the target, unless the user ticked **Quiet mode** on the settings page: then nothing visible happens and `scroll` jumps back after 0.3 s. The agent cannot change the mode. `trusted_*` always scroll the target into view.

## reload_extension

Restarts the browser extension from its folder so an update takes effect. **Off by default and only the user can turn it on**: they must tick "Allow the agent to reload the extension" on the extension's settings page (the agent cannot reach that page). Firefox family only; on Chromium browsers it is refused and the reload icon on `chrome://extensions` has to be used. The browser reconnects within a few seconds. Security note: an agent that can both edit the extension's files and reload it could change the extension's own limits (blocked sites, pause), so enable it only for an AI client you trust.
