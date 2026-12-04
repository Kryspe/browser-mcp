# Signed, self-updating Firefox extension (optional)

A temporary add-on (`about:debugging`) disappears when the browser restarts and has to be reloaded by hand after every update. A **signed** add-on is installed once, stays, and updates itself. Mozilla signs it as an **unlisted** add-on: nothing is published on addons.mozilla.org, you get a file to distribute yourself (here: a GitHub release).

## One-time setup (you)

1. Make a free account at https://addons.mozilla.org and create API credentials at https://addons.mozilla.org/developers/addon/api/key/.
2. Put them in `~/.config/browser-mcp/amo.env` (mode 0600, never in git):
   ```
   WEB_EXT_API_KEY=user:12345:67
   WEB_EXT_API_SECRET=...
   ```
3. Sign: `node server/sign.mjs`. It builds a copy **without your token and without your blocked-sites list** (it aborts if either is present, because the file goes to Mozilla and is shared), sends it for signing, and writes `dist/browser-mcp-bridge-<version>.xpi` and an entry in `updates.json`. `node server/sign.mjs --dry-run` only builds and checks, and sends nothing.
4. Publish: `gh release upload v<version> dist/browser-mcp-bridge-<version>.xpi`, then commit and push `updates.json` (the extension checks `https://raw.githubusercontent.com/Kryspe/browser-mcp/main/updates.json`).
5. Install the `.xpi` once in each Firefox-family browser (`about:addons`, gear icon, "Install Add-on From File"). Remove the temporary add-on first.
6. Open the extension's settings page and paste the token from `~/.config/browser-mcp/token`. The signed file has no token of its own, so this is needed once per browser (and again if you rotate the token). Blocked sites are also set on that page.

## Updates after that

Every release needs a new version number (Mozilla refuses a version it has signed before). Run steps 3 and 4 for each release. Firefox checks for new versions about once a day (`extensions.update.interval`, default 86400 s). The server and the extension must stay in step: a protocol change needs both updated.

## What is not verified yet

- Whether Mozilla's server accepts `update_url` in an unlisted upload. The local linter accepts it with `--self-hosted` and rejects it without. If signing fails for this reason, remove `update_url` from `extension/manifest.json`, sign again, and install each new `.xpi` by hand (steps 4 and 5).
- Whether LibreWolf checks for add-on updates (it may disable some update behaviour). Test with `extensions.update.interval` set to 120.
- Whether GitHub serves release files with a content type Firefox installs directly. Installing from file (step 5) does not depend on it.
