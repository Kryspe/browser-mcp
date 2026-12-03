// Creates the shared secret and the extension config. Re-running keeps the existing token.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const dir = path.join(os.homedir(), ".config", "browser-mcp");
const file = path.join(dir, "token");
fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
if (!fs.existsSync(file)) fs.writeFileSync(file, crypto.randomBytes(32).toString("hex"), { mode: 0o600 });
const token = fs.readFileSync(file, "utf8").trim();

const port = Number(process.env.BROWSER_MCP_PORT) || 8787;
const out = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "extension", "config.js");
fs.writeFileSync(out, `const CONFIG = ${JSON.stringify({ endpoint: `ws://127.0.0.1:${port}`, token })};\n`, { mode: 0o600 });
console.log("token file:", file, "\nextension config:", out, "(token value not printed)");
