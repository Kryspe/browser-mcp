# Using other MCP clients

browser-mcp is a standard MCP server over stdio: `node /path/to/browser-mcp/server/index.mjs`. Run `node server/init.mjs` once (and `npm install` in `server/`), load the extension (see [SETUP.md](SETUP.md)), then register the server in your client.

**Only Claude Code has been tested.** The snippets below follow each client's documented format but are untested here; check your client's documentation if one does not work. Use absolute paths.

## Claude Desktop

`claude_desktop_config.json`:

```json
{ "mcpServers": { "browser": { "command": "node", "args": ["/absolute/path/to/browser-mcp/server/index.mjs"] } } }
```

## Cursor, Windsurf, Cline, VS Code (MCP servers file)

Same shape (`mcp.json`, `.vscode/mcp.json` uses `"servers"` instead of `"mcpServers"`):

```json
{ "mcpServers": { "browser": { "command": "node", "args": ["/absolute/path/to/browser-mcp/server/index.mjs"] } } }
```

## Codex CLI

`~/.codex/config.toml`:

```toml
[mcp_servers.browser]
command = "node"
args = ["/absolute/path/to/browser-mcp/server/index.mjs"]
```

## Gemini CLI

`~/.gemini/settings.json`:

```json
{ "mcpServers": { "browser": { "command": "node", "args": ["/absolute/path/to/browser-mcp/server/index.mjs"] } } }
```

## Two clients at once

Only one server can own the port. Give the second client its own port with the environment variable `BROWSER_MCP_PORT`, and set the same address on the extension's settings page for the browser it should drive.
