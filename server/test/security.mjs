// Protocol and authentication tests: the real server, a fake extension, no browser.
// Runs against a throwaway home directory, so the user's token and prepared extension folders are never touched.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import WebSocket from "ws";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const PORT = 18789;
const home = fs.mkdtempSync(path.join(os.tmpdir(), "bmcp-sec-"));
const env = { ...process.env, HOME: home, USERPROFILE: home, APPDATA: home, LOCALAPPDATA: home, XDG_DATA_HOME: home, XDG_CONFIG_HOME: home, BROWSER_MCP_PORT: String(PORT), BROWSER_MCP_NO_COPY: "1", BROWSER_MCP_NO_LOG: "1" };
const server = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "index.mjs");
const client = new Client({ name: "sec-test", version: "0" });
let token;

const hmac = (label, cn, sn) => crypto.createHmac("sha256", token).update(`${label}|${cn}|${sn}`).digest("hex");
const ORIGIN = "moz-extension://00000000-0000-0000-0000-000000000000";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const call = async (name, args = {}) => { try { const r = await client.callTool({ name, arguments: args }); return { err: !!r.isError, text: r.content?.[0]?.text || "" }; } catch (e) { return { err: true, text: e.message }; } };

// A connected socket with a queue of parsed messages.
function connect(origin = ORIGIN) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${PORT}/`, origin ? { headers: { Origin: origin } } : {});
    ws.queue = []; ws.waiters = []; ws.closed = false;
    ws.on("message", (d) => { const m = JSON.parse(d.toString()); const w = ws.waiters.shift(); w ? w(m) : ws.queue.push(m); });
    ws.on("close", () => { ws.closed = true; for (const w of ws.waiters.splice(0)) w(null); });
    ws.once("open", () => resolve(ws));
    ws.once("error", reject);
    ws.once("unexpected-response", (_, r) => reject(new Error("HTTP " + r.statusCode)));
  });
}
const next = (ws, ms = 3000) => ws.queue.length ? Promise.resolve(ws.queue.shift()) : new Promise((r) => { ws.waiters.push(r); setTimeout(() => r(undefined), ms).unref(); });
const closed = (ws, ms = 3000) => new Promise((r) => { if (ws.closed) return r(true); ws.once("close", () => r(true)); setTimeout(() => r(false), ms).unref(); });

// The extension's side of the handshake. Also checks the server's proof, as the real extension does.
async function login(name, id = crypto.randomUUID()) {
  const ws = await connect();
  const cn = crypto.randomBytes(16).toString("hex");
  ws.send(JSON.stringify({ t: "hello", cn, id, name, family: "chromium", version: "test" }));
  const a = await next(ws);
  assert.equal(a.t, "auth");
  assert.equal(a.proof, hmac("server", cn, a.sn), "server proves it knows the token");
  ws.send(JSON.stringify({ t: "auth", proof: hmac("client", cn, a.sn) }));
  await sleep(150);
  return ws;
}

before(async () => {
  await client.connect(new StdioClientTransport({ command: "node", args: [server], env }));
  const file = path.join(process.platform === "win32" ? path.join(home, "browser-mcp") : path.join(home, ".config", "browser-mcp"), "token");
  token = fs.readFileSync(file, "utf8").trim();
  for (let i = 0; i < 50; i++) { try { (await connect()).close(); break; } catch { await sleep(100); } }
});
after(async () => { await client.close().catch(() => {}); fs.rmSync(home, { recursive: true, force: true }); }); // the exact temp dir made above

test("web pages and clients without an extension origin are refused", async () => {
  await assert.rejects(connect(null), /HTTP 401|ECONNRESET|socket hang up/);
  await assert.rejects(connect("https://evil.example"), /HTTP 401|ECONNRESET|socket hang up/);
  await assert.rejects(connect("http://localhost:3000"), /HTTP 401|ECONNRESET|socket hang up/);
});

test("the token is never sent: a socket cannot register or answer before the handshake", async () => {
  const ws = await connect();
  ws.send(JSON.stringify({ t: "res", id: 1, ok: true, result: "forged" }));
  assert.ok(await closed(ws), "unauthenticated message closes the socket");
  assert.match((await call("browsers")).text, /^\[\s*\]$/);
});

test("a wrong proof is rejected and reported", async () => {
  const ws = await connect();
  const cn = crypto.randomBytes(16).toString("hex");
  ws.send(JSON.stringify({ t: "hello", cn, id: "x", name: "Bad" }));
  const a = await next(ws);
  ws.send(JSON.stringify({ t: "auth", proof: crypto.createHmac("sha256", "not the token").update(`client|${cn}|${a.sn}`).digest("hex") }));
  assert.ok(await closed(ws));
  const r = await call("tabs");
  assert.ok(r.err && /failed the token handshake/.test(r.text), r.text);
});

test("a hello without a nonce, and non-object frames, do not crash the server", async () => {
  const bad = await connect();
  bad.send(JSON.stringify({ t: "hello", id: "x" }));
  assert.ok(await closed(bad));
  const junk = await connect();
  for (const f of ["null", "123", "[]", '"s"', "{not json"]) junk.send(f);
  junk.close();
  const ws = await login("Alpha");
  assert.match((await call("browsers")).text, /Alpha/);
  ws.close();
  await sleep(150);
});

test("a call fails fast when the browser disconnects mid-request", async () => {
  const ws = await login("Dropper");
  const t0 = Date.now();
  const pending = call("tabs");
  const req = await next(ws);
  assert.equal(req.t, "req");
  ws.close();
  const r = await pending;
  assert.ok(r.err && /disconnected/.test(r.text), r.text);
  assert.ok(Date.now() - t0 < 5000, "not the 45 s timeout");
});

test("only the browser that was asked can answer a request", async () => {
  const a = await login("Aaa"), b = await login("Bbb");
  const pending = call("tabs", { browser: "aaa" });
  const req = await next(a);
  b.send(JSON.stringify({ t: "res", id: req.id, ok: true, result: "forged by B" }));
  await sleep(200);
  a.send(JSON.stringify({ t: "res", id: req.id, ok: true, result: "genuine" }));
  const r = await pending;
  assert.equal(r.text, "genuine");
  a.close(); b.close();
  await sleep(150);
});

test("input validation: tab id 0, unknown actions, dates", async () => {
  for (const [name, args] of [["snapshot", { tabId: 0 }], ["close", { tabId: -1 }], ["downloads", { action: "open", id: 1 }], ["history", { startTime: "not a date" }]])
    assert.ok((await call(name, args)).err, name + " " + JSON.stringify(args));
});
