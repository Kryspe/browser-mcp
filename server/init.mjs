// Creates the secret token and a ready-to-load copy of the extension. Never prints the token.
import path from "node:path";
import { ensureToken, installExtension, defaultExtensionDir } from "./provision.mjs";

const port = Number(process.env.BROWSER_MCP_PORT) || 8787;
const { token, file } = ensureToken();
const dest = installExtension({ dest: defaultExtensionDir(), port, token });
console.log(`token file: ${file} (value not printed)\nextension ready: ${path.join(dest, "manifest.json")}\nLoad that file in about:debugging#/runtime/this-firefox -> Load Temporary Add-on.`);
