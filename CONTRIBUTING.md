# Contributing

Issues and pull requests are welcome. Please read [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) first: it explains the layout, the safety rules (every tab-touching tool goes through `guard()` and `brief()`) and how to run the end-to-end tests for Firefox and Chromium.

- Never commit a token or personal data. `extension/config.js` stays a tracked default with an empty token.
- Declare every tool parameter in the zod schema, document the tool in `docs/TOOLS.md`, add a check to `server/test/e2e.mjs`.
- No emojis in code or tool output.
- Report security problems privately, see [SECURITY.md](SECURITY.md).
