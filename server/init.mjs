// Creates the secret token and a ready-to-load copy of the extension. Never prints the token.
//   node init.mjs             -> copy to the stable folder (default, what you load in the browser)
//   node init.mjs --in-place  -> write extension/config.js next to the sources (for development)
import path from "node:path";
import { ensureToken, installExtension, defaultExtensionDir, extensionSource } from "./provision.mjs";

const port = Number(process.env.BROWSER_MCP_PORT) || 8787;
const { token, file } = ensureToken();
const dest = process.argv.includes("--in-place") ? extensionSource : defaultExtensionDir();
if (dest === extensionSource) {
  const fs = await import("node:fs");
  fs.writeFileSync(path.join(dest, "config.js"), `const CONFIG = ${JSON.stringify({ endpoint: `ws://127.0.0.1:${port}`, token })};\n`, { mode: 0o600 });
} else installExtension({ dest, port, token });
console.log(`token file: ${file} (value not printed)\nextension ready: ${path.join(dest, "manifest.json")}\nLoad that file in about:debugging#/runtime/this-firefox -> Load Temporary Add-on.`);
