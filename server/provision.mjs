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

export const configDir = () => path.join(os.homedir(), ".config", "browser-mcp");

export function ensureToken() {
  const dir = configDir();
  const file = path.join(dir, "token");
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  if (!fs.existsSync(file)) fs.writeFileSync(file, crypto.randomBytes(32).toString("hex"), { mode: 0o600 });
  return { token: fs.readFileSync(file, "utf8").trim(), file };
}

// Domains from ~/.config/browser-mcp/blocked.txt (one per line, # comments) become the extension's default blocked sites,
// so they survive browser restarts of a temporary add-on. The options page can add more.
function readBlocked() {
  try {
    return fs.readFileSync(path.join(configDir(), "blocked.txt"), "utf8").split("\n").map((l) => l.replace(/#.*/, "").trim()).filter(Boolean);
  } catch {
    return [];
  }
}

// Copies the extension to dest and writes config.js (endpoint, token, blocked sites) there. Re-running is safe.
export function installExtension({ dest, port, token }) {
  fs.mkdirSync(dest, { recursive: true, mode: 0o700 });
  fs.cpSync(extensionSource, dest, { recursive: true, filter: (f) => path.basename(f) !== "config.js" });
  fs.writeFileSync(path.join(dest, "config.js"), `const CONFIG = ${JSON.stringify({ endpoint: `ws://127.0.0.1:${port}`, token, blocked: readBlocked() })};\n`, { mode: 0o600 });
  return dest;
}
