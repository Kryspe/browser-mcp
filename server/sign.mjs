// Builds a token-free Firefox copy, has Mozilla sign it as an UNLISTED add-on (not published anywhere), and prepares the self-update file.
// Usage: node server/sign.mjs [--dry-run]     Credentials: WEB_EXT_API_KEY / WEB_EXT_API_SECRET, or ~/.config/browser-mcp/amo.env (mode 0600).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { installExtension, configDir } from "./provision.mjs";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const dry = process.argv.includes("--dry-run");
const die = (m) => { console.error(m); process.exit(1); };

const envFile = path.join(configDir(), "amo.env");
if (fs.existsSync(envFile)) {
  if (process.platform !== "win32" && fs.statSync(envFile).mode & 0o077) die(`${envFile} must be readable by you only: chmod 600 it`);
  for (const l of fs.readFileSync(envFile, "utf8").split("\n")) { const m = l.match(/^\s*(WEB_EXT_API_(?:KEY|SECRET))\s*=\s*(\S+)\s*$/); if (m && !process.env[m[1]]) process.env[m[1]] = m[2]; }
}
if (!dry && !(process.env.WEB_EXT_API_KEY && process.env.WEB_EXT_API_SECRET)) die(`no credentials: create an API key at https://addons.mozilla.org/developers/addon/api/key/ and put WEB_EXT_API_KEY=... and WEB_EXT_API_SECRET=... in ${envFile} (chmod 600)`);

// What Mozilla receives is a public, shared file: no token, no blocked-sites list, no port other than the default.
const work = fs.mkdtempSync(path.join(os.tmpdir(), "bmcp-sign-"));
const src = path.join(work, "src");
installExtension({ dest: src, port: 8787, token: "", blocked: [], family: "firefox" });
const cfg = fs.readFileSync(path.join(src, "config.js"), "utf8");
if (!/"token":""/.test(cfg) || !/"blocked":\[\]/.test(cfg)) die("refusing to sign: config.js is not empty\n" + cfg.replace(/"token":"[^"]+"/, '"token":"<hidden>"'));
const manifest = JSON.parse(fs.readFileSync(path.join(src, "manifest.json"), "utf8"));
const id = manifest.browser_specific_settings.gecko.id, version = manifest.version;
console.log(`built ${id} ${version} without token or blocked list in ${src}`);
if (dry) { console.log("dry run: nothing sent to Mozilla; build kept in", src); process.exit(0); }

const out = path.join(work, "signed");
const r = spawnSync("npx", ["--yes", "web-ext@10.9.0", "sign", "--channel=unlisted", "--source-dir", src, "--artifacts-dir", out], { stdio: "inherit", env: process.env }); // key and secret travel in the environment, not on the command line
if (r.status !== 0) die("signing failed (see above). If Mozilla rejected update_url, remove it from extension/manifest.json and install updates by hand.");
const built = fs.readdirSync(out).find((f) => f.endsWith(".xpi"));
if (!built) die("no .xpi produced");
const name = `browser-mcp-bridge-${version}.xpi`;
const xpi = path.join(root, "dist", name);
fs.mkdirSync(path.dirname(xpi), { recursive: true });
fs.copyFileSync(path.join(out, built), xpi);

const hash = "sha256:" + crypto.createHash("sha256").update(fs.readFileSync(xpi)).digest("hex");
const file = path.join(root, "updates.json");
const doc = JSON.parse(fs.readFileSync(file, "utf8"));
const list = (doc.addons[id] ||= { updates: [] }).updates.filter((u) => u.version !== version);
list.push({ version, update_link: `https://github.com/Kryspe/browser-mcp/releases/download/v${version}/${name}`, update_hash: hash });
doc.addons[id].updates = list;
fs.writeFileSync(file, JSON.stringify(doc, null, 2) + "\n");
fs.rmSync(work, { recursive: true, force: true }); // the exact temp dir made above
console.log(`signed: ${xpi}\nupdates.json now lists ${version}.\nNext: gh release upload v${version} ${xpi}   then commit and push updates.json`);
