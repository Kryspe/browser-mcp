// End-to-end: throwaway Firefox profile (via web-ext, headless) + local test page + the real MCP server over stdio.
// Usage: BROWSER_KIND=firefox WEBEXT=/path/to/web-ext node test/e2e.mjs
//        BROWSER_KIND=chromium PLAYWRIGHT_CORE=/path/to/playwright-core node test/e2e.mjs
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { installExtension, ensureToken } from "../provision.mjs";
const KIND = process.env.BROWSER_KIND || "firefox";
const MODE = process.env.BMCP_MODE === "quiet" ? "quiet" : "show";

const here = path.dirname(fileURLToPath(import.meta.url));
const PAGE = `<!doctype html><title>Test page</title><h1>Hello</h1><p>Some text here.</p>
<input id="q" placeholder="search"><button id="b" onclick="document.getElementById('out').textContent='clicked'">Press me</button>
<form onsubmit="event.preventDefault();document.getElementById('out').textContent='submitted:'+document.getElementById('f').value"><input id="f" name="f"></form>
<div id="ctx" oncontextmenu="document.getElementById('out').textContent='ctx';return false">menu target</div><div id="out">idle</div><button id="far" style="margin-top:3000px" onclick="document.getElementById('out').textContent='far'">Far away</button><a href="/two">Second page</a> <a href="http://localhost:PORT/two">Blocked link</a>
<select id="sel"><option value="a">Alpha</option><option value="b">Beta</option></select><input type="checkbox" id="cb" aria-label="Agree">
<button id="cf" onclick="document.getElementById('out').textContent='confirm:'+confirm('Really?')">Ask</button><script>console.log('hello-console');console.error('oops-error');
// a hostile page: answers every bridge request again with garbage and fires stray answers
document.addEventListener('bmcp-req',()=>document.dispatchEvent(new CustomEvent('bmcp-res',{detail:'["forged"]'})));setInterval(()=>document.dispatchEvent(new CustomEvent('bmcp-res',{detail:'null'})),5)</script>`;
const srv = http.createServer((req, res) => { res.setHeader("content-type", "text/html"); res.end(req.url === "/two" ? "<title>Two</title><h1>Page two</h1>" : PAGE.replace("PORT", req.socket.localPort)); });
await new Promise((r) => srv.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${srv.address().port}`;

const PORT = 18787; // not the live bridge port, so a running Claude session is untouched
const LOG = path.join(os.tmpdir(), `bmcp-log-${process.pid}.log`);
const extCopy = fs.mkdtempSync(path.join(os.tmpdir(), "bmcp-ext-"));
const { token } = ensureToken();
installExtension({ dest: extCopy, port: PORT, token, family: KIND });
fs.writeFileSync(path.join(extCopy, "config.js"), `const CONFIG = ${JSON.stringify({ endpoint: `ws://127.0.0.1:${PORT}`, token, blocked: ["localhost"], mode: MODE, allowReload: !!process.env.BMCP_RELOAD, cookieValues: MODE === "show" })};\n`);
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "bmcp-profile-"));
let webext = null, pwContext = null;
if (KIND === "chromium") {
  const { chromium } = await import(process.env.PLAYWRIGHT_CORE || "playwright-core");
  pwContext = await chromium.launchPersistentContext(profile, { headless: false, args: [`--headless=new`, `--disable-extensions-except=${extCopy}`, `--load-extension=${extCopy}`, "--no-sandbox"] });
} else {
  webext = spawn(process.env.WEBEXT, ["run", "-s", extCopy, `--firefox=${process.env.BROWSER_BIN || "/usr/bin/firefox"}`, `--firefox-profile=${profile}`, "--no-reload", "--no-input", "--arg=--headless"], { detached: true, stdio: "ignore" });
}
const client = new Client({ name: "e2e", version: "0" });
await client.connect(new StdioClientTransport({ command: "node", args: [path.join(here, "..", "index.mjs")], env: { ...process.env, BROWSER_MCP_PORT: String(PORT), BROWSER_MCP_NO_COPY: "1", BROWSER_MCP_LOG: LOG } }));

const call = async (name, args = {}) => {
  let r;
  try { r = await client.callTool({ name, arguments: args }); } catch (e) { return { err: true, text: e.message }; } // schema errors may arrive as exceptions
  return { err: !!r.isError, text: r.content.find((c) => c.type === "text")?.text, image: r.content.find((c) => c.type === "image") };
};
const ref = (snap, pat) => snap.match(new RegExp(`\\[(e\\d+)\\] ${pat}`))?.[1];

let failed = null;
try {
  for (let i = 0; i < 90 && !(await call("browsers")).text.includes("name"); i++) await new Promise((r) => setTimeout(r, 1000));
  console.log("browsers:", (await call("browsers")).text.replace(/\s+/g, " "));
  assert.match((await call("browsers")).text, /"name"/, "extension never connected");

  const opened = JSON.parse((await call("open", { url: base })).text);
  assert.equal(opened.title, "Test page");
  const snap = (await call("snapshot")).text;
  console.log(snap);
  assert.match(snap, /# Hello/);

  await call("type", { ref: ref(snap, 'input type=text "search"|input type=text.*placeholder'), text: "hello world" });
  const b = ref(snap, 'button "Press me"');
  assert.ok(b, "button ref");
  await call("click", { ref: b });
  assert.match((await call("eval", { code: "document.getElementById('out').textContent" })).text, /clicked/);
  assert.match((await call("eval", { code: "document.getElementById('q').value" })).text, /hello world/);

  const t = await call("type", { selector: "#f", text: "abc", submit: true });
  assert.match((await call("eval", { code: "document.getElementById('out').textContent" })).text, /submitted:abc/, t.text);

  assert.match((await call("click", { text: "Second page" })).text, /Two/);
  assert.match((await call("go", { action: "back" })).text, /Test page/);

  const old = ref((await call("snapshot")).text, 'button "Press me"');
  await call("navigate", { url: base + "/two" });
  const stale = await call("click", { ref: old });
  assert.ok(stale.err && /stale/.test(stale.text), "stale ref error: " + stale.text);


  // extra tools
  await call("navigate", { url: base });
  await call("click", { selector: "#ctx", button: "right" });
  assert.match((await call("eval", { code: "document.getElementById('out').textContent" })).text, /ctx/, "right click");
  assert.match((await call("hover", { selector: "#b" })).text, /hovered/);
  assert.match((await call("wait", { text: "Press me", timeoutMs: 2000 })).text, /true/);
  assert.match((await call("wait", { text: "never-there-xyz", timeoutMs: 400 })).text, /false/);
  await call("eval", { code: "document.cookie = 'bmcp=secretvalue; path=/'" });
  const ck = (await call("cookies", { url: base })).text;
  assert.match(ck, /bmcp/); assert.ok(!ck.includes("secretvalue"), "cookie value must be hidden by default");
  const cv = await call("cookies", { url: base, includeValues: true });
  if (MODE === "show") assert.match(cv.text, /secretvalue/); // the show run has the option on, the quiet run has it off (the default)
  else assert.ok(cv.err && /Allow cookie values/.test(cv.text) && !cv.text.includes("secretvalue"), "cookie values refused by default: " + cv.text);
  assert.match((await call("cookies", { action: "remove", url: base, name: "bmcp" })).text, /bmcp/);
  assert.ok(!(await call("history", { query: "127.0.0.1" })).err);
  await call("bookmarks", { action: "add", title: "bmcp-test", url: base });
  assert.match((await call("bookmarks", { query: "bmcp-test" })).text, /bmcp-test/);
  assert.match((await call("windows")).text, /"id"/);
  assert.ok(!(await call("downloads")).err);

  // blocked sites (localhost is blocked through config.js of the test copy)
  assert.match((await call("browsers")).text, /"extension": "0\.8\.0"/, "extension version reported");
  await call("navigate", { url: base });
  const blk = await call("navigate", { url: base.replace("127.0.0.1", "localhost") });
  assert.ok(blk.err && /blocked/.test(blk.text), "navigate to blocked host must fail: " + blk.text);
  assert.ok((await call("open", { url: base.replace("127.0.0.1", "localhost") })).err, "open blocked");
  const ckb = await call("cookies", { domain: "localhost" });
  assert.ok(ckb.err && /blocked/.test(ckb.text), "cookies for blocked domain");
  // reach a blocked site by clicking a link, then everything about that tab must be refused or redacted
  const via = JSON.parse((await call("click", { text: "Blocked link" })).text);
  assert.equal(via.tab.url, "[blocked]", "tab state after landing on a blocked site is redacted");
  const snapB = await call("snapshot");
  assert.ok(snapB.err && /blocked/.test(snapB.text), "snapshot of blocked tab refused: " + snapB.text);
  assert.ok((await call("eval", { code: "document.title" })).err, "eval on blocked tab refused");
  for (const tool of ["console", "network", "page_text"]) assert.ok((await call(tool)).err, `${tool} on a blocked tab refused`);
  assert.ok(!(await call("tabs")).text.includes("localhost"), "tabs list must not reveal the blocked url");
  await call("navigate", { url: base });

  // the extension's own settings page must be untouchable
  const settingsUrl = JSON.parse((await call("browsers")).text)[0].settings;
  assert.match(settingsUrl, /^(moz|chrome)-extension:\/\/.+\/options\.html$/, "settings url reported");
  const op = await call("open", { url: settingsUrl });
  assert.ok(!op.err, "opening the settings page for the user is allowed: " + op.text);
  const opId = JSON.parse(op.text).id;
  for (const [tool, args] of [["snapshot", {}], ["eval", { code: "localStorage.getItem('bmcp_paused')" }], ["click", { selector: "#save" }], ["type", { selector: "#blocked", text: "x" }], ["screenshot", {}]]) {
    const r = await call(tool, { ...args, tabId: opId });
    assert.ok(r.err && /off limits/.test(r.text), `${tool} on the settings page must be refused: ${r.text}`);
  }
  await call("close", { tabId: opId });

  // action log: sites and tools, never content
  const log = fs.readFileSync(LOG, "utf8");
  if (process.env.BMCP_TIMINGS) console.log("TIMINGS\n" + log);
  assert.match(log, /"method":"navigate"/); assert.match(log, /"host":"127\.0\.0\.1"/);
  for (const secret of ["hello world", "secretvalue", "abc", "document.cookie"]) assert.ok(!log.includes(secret), "log leaks: " + secret);
  if (process.platform !== "win32") assert.equal(fs.statSync(LOG).mode & 0o777, 0o600, "log mode");

  const shot = await call("screenshot");
  assert.ok(shot.image && shot.image.data.length > 1000, "screenshot");

  // console, network log, page text, form tools and dialogs
  await call("navigate", { url: base + "/?secret=1" });
  const cons = (await call("console")).text;
  assert.match(cons, /hello-console/); assert.match(cons, /oops-error/);
  assert.ok(!/hello-console/.test((await call("console", { level: "error" })).text), "level filter");
  const net = (await call("network")).text;
  assert.match(net, /"url": "http:\/\/127\.0\.0\.1:\d+\/"/, "network log lists the page"); assert.ok(!net.includes("secret=1"), "query string must not be logged");
  assert.match((await call("page_text")).text, /Some text here/);
  const snap2 = (await call("snapshot")).text;
  assert.match((await call("select_option", { ref: ref(snap2, "select"), value: "Beta" })).text, /Beta/);
  assert.match((await call("eval", { code: "document.getElementById('sel').value" })).text, /b/);
  assert.ok((await call("select_option", { selector: "#sel", value: "Gamma" })).err, "unknown option is an error");
  const cb = ref(snap2, "input type=checkbox");
  assert.match((await call("set_checked", { ref: cb, checked: true })).text, /"checked": true/);
  assert.match((await call("eval", { code: "document.getElementById('cb').checked" })).text, /true/);
  assert.match((await call("set_checked", { ref: cb, checked: false })).text, /"checked": false/);
  const ff = JSON.parse((await call("fill_form", { fields: [{ selector: "#q", value: "filled" }, { selector: "#sel", value: "a" }, { selector: "#cb", value: true }, { selector: "#nope", value: "x" }] })).text);
  assert.ok((await call("fill_form", { fields: [{ selector: "#nope", value: "x" }] })).err, "fill_form with nothing fillable is an error");
  assert.ok((await call("set_checked", { selector: "#cb", checked: "maybe" })).err, "set_checked wants a real boolean");
  assert.ok(!/forged/.test((await call("console")).text), "a page cannot forge console entries through the bridge");
  assert.equal(ff.filled, 3); assert.equal(ff.failed.length, 1); assert.equal(ff.failed[0].index, 3);
  assert.match((await call("eval", { code: "document.getElementById('q').value + document.getElementById('sel').value + document.getElementById('cb').checked" })).text, /filledatrue/);
  const cf = await call("click", { selector: "#cf" }); // a native confirm() would freeze the page and hang this call
  assert.match(cf.text, /Really\?.*was answered Cancel automatically/); // the note is JSON-escaped inside the result
  assert.match((await call("eval", { code: "document.getElementById('out').textContent" })).text, /confirm:false/);
  assert.match((await call("eval", { code: "1+1" })).text, /2/);

  // hardening: only http(s) URLs load, every spelling of a blocked host is blocked, no download-and-open
  for (const u of ["file:///etc/hostname", "javascript:alert(1)", "data:text/html,hi", "about:config", "example.com"]) {
    const r = await call("open", { url: u });
    assert.ok(r.err && /http\(s\)/.test(r.text), `open ${u} must be refused: ${r.text}`);
  }
  const lp = new URL(base).port;
  for (const u of [`http://localhost.:${lp}/`, `http://LOCALHOST:${lp}/`, `http://sub.localhost:${lp}/`]) {
    const r = await call("navigate", { url: u });
    assert.ok(r.err && /blocked/.test(r.text), `navigate ${u} must be blocked: ${r.text}`);
  }
  for (const [tool, args] of [["downloads", { action: "start", url: "file:///etc/hostname" }], ["bookmarks", { action: "add", title: "x", url: "javascript:alert(1)" }], ["windows", { action: "create", url: "data:text/html,hi" }]]) {
    const r = await call(tool, args);
    assert.ok(r.err && /http\(s\)/.test(r.text), `${tool} with a non-web URL must be refused: ${r.text}`);
  }
  assert.ok((await call("downloads", { action: "open", id: 1 })).err, "downloads has no open action");
  const nt = await call("type", { text: "x" });
  assert.ok(nt.err && /ref, selector/.test(nt.text), "type without a target must not guess an element by its text: " + nt.text);
  assert.ok((await call("snapshot", { tabId: 0 })).err, "tabId 0 is rejected, not read as the active tab");
  if (KIND === "chromium") { // trusted input goes through the debugger protocol; check the page really sees trusted events
    await call("navigate", { url: base });
    await call("eval", { code: "window.__ev=[];for(const t of ['click','keydown','input'])document.addEventListener(t,e=>window.__ev.push(t+':'+e.isTrusted),true);0" });
    const tt = await call("trusted_type", { selector: "#q", text: "real keys" });
    assert.ok(!tt.err, "trusted_type: " + tt.text);
    assert.match((await call("eval", { code: "document.getElementById('q').value" })).text, /real keys/);
    const tc = await call("trusted_click", { selector: "#b" });
    assert.ok(!tc.err, "trusted_click: " + tc.text);
    assert.match((await call("eval", { code: "document.getElementById('out').textContent" })).text, /clicked/);
    const tk = await call("trusted_key", { selector: "#q", key: "Control+a" });
    assert.ok(!tk.err, "trusted_key: " + tk.text);
    const evs = (await call("eval", { code: "JSON.stringify(window.__ev)" })).text;
    assert.match(evs, /click:true/); assert.match(evs, /input:true/); assert.ok(!/:false/.test(evs), "all events trusted: " + evs);
  }
  // show mode: cursor overlay appears and the page scrolls to the target; quiet mode: neither happens
  await call("navigate", { url: base });
  await call("click", { selector: "#far" });
  assert.match((await call("eval", { code: "document.getElementById('out').textContent" })).text, /far/, "far click works in both modes");
  const scrolled = Number((await call("eval", { code: "scrollY" })).text.replace(/\D/g, ""));
  const overlayUp = (await call("eval", { code: "document.documentElement.lastElementChild.style.zIndex" })).text.includes("2147483647");
  if (MODE === "quiet") { assert.equal(scrolled, 0, "quiet: page must not scroll"); assert.ok(!overlayUp, "quiet: no overlay"); }
  else { assert.ok(scrolled > 1000, "show: page scrolled to target"); assert.ok(overlayUp, "show: overlay present"); }
  if (process.env.BMCP_RELOAD && KIND === "firefox") { // reload through the tool, wait for the reconnect, check the extension still works
    assert.match((await call("reload_extension")).text, /reloading/);
    await new Promise((r) => setTimeout(r, 1500));
    let back = false;
    for (let i = 0; i < 40 && !back; i++) { back = /"name"/.test((await call("browsers")).text) && !(await call("tabs")).err; if (!back) await new Promise((r) => setTimeout(r, 500)); }
    assert.ok(back, "extension did not come back after reload_extension");
    assert.ok(!(await call("eval", { code: "1+1" })).err, "works after reload");
  } else {
    const r = await call("reload_extension");
    assert.ok(r.err && /reloading is off|not supported on Chromium/.test(r.text), "reload refused by default: " + r.text);
  }
  console.log("ALL PASSED");
} catch (e) { failed = e; console.error("FAILED:", e.message); }
finally {
  await client.close().catch(() => {});
  if (pwContext) await pwContext.close().catch(() => {});
  if (webext) { try { process.kill(-webext.pid, "SIGTERM"); } catch {}
  await new Promise((r) => setTimeout(r, 3000));
  try { process.kill(-webext.pid, "SIGKILL"); } catch {} }
  srv.close();
  fs.rmSync(profile, { recursive: true, force: true }); // exact paths created above
  fs.rmSync(extCopy, { recursive: true, force: true });
  fs.rmSync(LOG, { force: true }); fs.rmSync(LOG + ".1", { force: true });
  process.exit(failed ? 1 : 0);
}
