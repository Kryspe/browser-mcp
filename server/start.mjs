// Entry point for the Claude Code plugin: installs dependencies on first start, then runs the server.
// stdout is the MCP channel, so everything here goes to stderr.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
if (!fs.existsSync(path.join(here, "node_modules", ".package-lock.json"))) { // npm writes this last, so a half-finished install is retried
  console.error("[browser-mcp] first start: installing dependencies, this takes a few seconds");
  // npm is npm.cmd on Windows, which Node only runs through a shell
  const r = spawnSync(process.platform === "win32" ? "npm.cmd" : "npm", ["ci", "--omit=dev", "--ignore-scripts", "--no-audit", "--no-fund", "--silent"], { cwd: here, stdio: ["ignore", 2, 2], shell: process.platform === "win32" });
  if (r.status !== 0) {
    console.error("[browser-mcp] npm ci failed: is Node.js with npm installed?");
    process.exit(1);
  }
}
await import("./index.mjs");
