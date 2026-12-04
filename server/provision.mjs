// First-run setup shared by init.mjs and the server: the secret token and a ready-to-load copy of the extension.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
export const extensionSource = path.join(here, "..", "extension");

const home = os.homedir();
// Where the token and logs live: ~/.config/browser-mcp, or %APPDATA%\browser-mcp on Windows.
export const configDir = () =>
  process.platform === "win32" ? path.join(process.env.APPDATA || path.join(home, "AppData", "Roaming"), "browser-mcp") : path.join(home, ".config", "browser-mcp");

// Stable folders outside the repo/plugin cache, so the path you load in the browser survives updates.
const dataRoot = () =>
  process.platform === "win32" ? path.join(process.env.LOCALAPPDATA || path.join(home, "AppData", "Local"), "browser-mcp")
  : process.platform === "darwin" ? path.join(home, "Library", "Application Support", "browser-mcp")
  : path.join(process.env.XDG_DATA_HOME || path.join(home, ".local", "share"), "browser-mcp");
export const defaultExtensionDir = () => path.join(dataRoot(), "extension"); // Firefox and forks
export const defaultChromiumDir = () => path.join(dataRoot(), "extension-chromium"); // Chrome, Edge, Brave, Opera, Vivaldi

export function ensureToken() {
  const dir = configDir();
  const file = path.join(dir, "token");
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  // "wx" fails if the file exists, so two sessions starting at once cannot overwrite each other's token
  try { fs.writeFileSync(file, crypto.randomBytes(32).toString("hex"), { mode: 0o600, flag: "wx" }); } catch (e) { if (e.code !== "EEXIST") throw e; }
  // modes given at creation do not tighten what already exists (no effect on Windows, where the profile's ACL protects the folder)
  try { fs.chmodSync(dir, 0o700); fs.chmodSync(file, 0o600); } catch { /* not supported here */ }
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

// Copies the extension for one browser family to dest and writes config.js (endpoint, token, blocked sites). Re-running is safe.
export function installExtension({ dest, port, token, family = "firefox", blocked = readBlocked() }) {
  fs.mkdirSync(dest, { recursive: true, mode: 0o700 });
  fs.cpSync(extensionSource, dest, { recursive: true, filter: (f) => path.basename(f) !== "config.js" });
  const rm = (f) => fs.rmSync(path.join(dest, f), { force: true });
  if (family === "chromium") {
    fs.renameSync(path.join(dest, "manifest.chromium.json"), path.join(dest, "manifest.json"));
  } else {
    ["manifest.chromium.json", "service-worker.js", "cdp.js"].forEach(rm);
  }
  // allowReload, cookie values and eval are the user's switches on the options page; nothing here turns them on.
  const cfg = path.join(dest, "config.js");
  fs.writeFileSync(cfg, `const CONFIG = ${JSON.stringify({ endpoint: `ws://127.0.0.1:${port}`, token, blocked })};\n`, { mode: 0o600 });
  try { fs.chmodSync(cfg, 0o600); fs.chmodSync(dest, 0o700); } catch { /* not supported here */ }
  return dest;
}
