// First-run setup shared by init.mjs and the server: the secret token and a ready-to-load copy of the extension.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
export const extensionSource = path.join(here, "..", "extension");

// Stable location outside the repo/plugin cache, so the path you load in the browser survives updates.
export const defaultExtensionDir = () =>
  path.join(process.env.XDG_DATA_HOME || path.join(os.homedir(), ".local", "share"), "browser-mcp", "extension");

export function ensureToken() {
  const dir = path.join(os.homedir(), ".config", "browser-mcp");
  const file = path.join(dir, "token");
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  if (!fs.existsSync(file)) fs.writeFileSync(file, crypto.randomBytes(32).toString("hex"), { mode: 0o600 });
  return { token: fs.readFileSync(file, "utf8").trim(), file };
}

// Copies the extension sources to dest and writes config.js (endpoint + token) there. Re-running is safe.
export function installExtension({ dest, port, token }) {
  fs.mkdirSync(dest, { recursive: true, mode: 0o700 });
  for (const f of fs.readdirSync(extensionSource, { withFileTypes: true })) {
    if (f.isFile() && f.name !== "config.js") fs.copyFileSync(path.join(extensionSource, f.name), path.join(dest, f.name));
  }
  fs.writeFileSync(path.join(dest, "config.js"), `const CONFIG = ${JSON.stringify({ endpoint: `ws://127.0.0.1:${port}`, token })};\n`, { mode: 0o600 });
  return dest;
}
