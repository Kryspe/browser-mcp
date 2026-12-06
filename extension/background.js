/* browser-mcp background: WebSocket client + browser-level operations.
   Runs as a persistent background page in Firefox (MV2) and as a service worker in Chromium (MV3, via service-worker.js). */
"use strict";

const B = globalThis.browser || globalThis.chrome;
const FIREFOX = typeof B.runtime.getBrowserInfo === "function"; // Chromium has no getBrowserInfo

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---------- settings, blocked sites, pause ----------
   Firefox: settings live in this page's localStorage. Page scripts and the eval tool run in the content-script world,
   where localStorage is the web page's, so the agent cannot read or change them.
   Chromium: chrome.storage.local, restricted to trusted extension contexts (content scripts cannot touch it).
   Defaults come from config.js. All reads go through CACHE, loaded at start. */
const CACHE = {};
async function loadSettings() {
  if (FIREFOX) {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k.startsWith("bmcp_")) try { CACHE[k.slice(5)] = JSON.parse(localStorage.getItem(k)); } catch { /* ignore a corrupt entry */ }
    }
    return;
  }
  try { await B.storage.local.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" }); } catch { /* older Chromium: content scripts here only run our own ops */ }
  for (const [k, v] of Object.entries(await B.storage.local.get(null))) if (k.startsWith("bmcp_")) CACHE[k.slice(5)] = v;
}
function saveSetting(k, v) {
  CACHE[k] = v;
  if (FIREFOX) localStorage.setItem("bmcp_" + k, JSON.stringify(v));
  else B.storage.local.set({ ["bmcp_" + k]: v });
}
const stored = (k, d) => (k in CACHE ? CACHE[k] : d);
const setting = {
  endpoint: () => stored("endpoint", "") || CONFIG.endpoint,
  token: () => stored("token", "") || CONFIG.token,
  paused: () => stored("paused", false),
  // The next three are set by the user on the options page. config.js only supplies defaults (the tests use that).
  allowReload: () => stored("allowReload", CONFIG.allowReload || false),
  cookieValues: () => stored("cookieValues", CONFIG.cookieValues || false),
  evalEnabled: () => stored("evalEnabled", true),
  mode: () => (stored("mode", CONFIG.mode || "show") === "quiet" ? "quiet" : "show"), // set by the user on the options page only
  blocked: () => [...(CONFIG.blocked || []), ...stored("blocked", [])].map(normHost).filter(Boolean),
};
// Returns the matching blocked entry for a URL or bare domain, or null (helpers in urlguard.js).
const blockedHost = (u) => matchBlocked(setting.blocked(), u);
const dropBlocked = (arr, urlOf) => arr.filter((x) => !blockedHost(urlOf(x) || ""));

let busy = 0;
function paintBadge() {
  const paused = setting.paused();
  const act = B.action || B.browserAction; // MV3 renamed browserAction to action
  act.setBadgeText({ text: paused ? "||" : busy > 0 ? "AI" : "" });
  act.setBadgeBackgroundColor({ color: paused ? "#4b5563" : "#b91c1c" });
  act.setTitle({ title: paused ? "browser-mcp is paused: click to resume" : "browser-mcp: click to pause the agent" });
}
(B.action || B.browserAction).onClicked.addListener(async () => { await loadSettings(); saveSetting("paused", !setting.paused()); paintBadge(); });

// Methods that act on one tab: refused when that tab shows a blocked site. tabs/tabinfo/activate/close only get redacted output.
const TAB_METHODS = new Set(["snapshot", "click", "type", "press", "scroll", "hover", "drag", "wait", "focus", "screenshot", "eval", "go", "trusted", "console", "network", "page_text", "select_option", "set_checked", "fill_form"]);
// These return page content: if the tab landed on a blocked site while they ran, the result is thrown away.
const READ_METHODS = new Set(["snapshot", "eval", "screenshot", "wait", "console", "network", "page_text"]);
// Actions that load or store a URL: only absolute http(s) URLs (the extension's own settings page may be opened for the user).
const needsWebUrl = (method, p) =>
  method === "open" || method === "navigate" ||
  (method === "windows" && p.action === "create") || (method === "downloads" && p.action === "start") ||
  (method === "bookmarks" && p.action === "add") || (method === "cookies" && (p.action === "set" || p.action === "remove"));
async function guard(method, p) {
  if (setting.paused()) throw new Error("paused by the user (browser-mcp toolbar button): ask them to resume it");
  if (method === "eval" && !setting.evalEnabled()) throw new Error("eval is turned off on the extension's settings page");
  if (method === "cookies" && p.includeValues && !setting.cookieValues()) throw new Error("cookie values are hidden: the user must tick \"Allow cookie values\" on the extension's settings page");
  const urls = [];
  if (TAB_METHODS.has(method)) {
    const t = await resolveTab(p.tabId);
    // the settings page holds the blocklist and pause switch: never let the agent act on it
    if ((t.url || "").startsWith(B.runtime.getURL(""))) throw new Error("the extension's own pages are off limits to the agent");
    urls.push(t.url);
    p.tabId = t.id; // act on exactly the tab that was checked, even if the user switches tabs meanwhile
  }
  if (p.url) {
    if (needsWebUrl(method, p) && !webUrl(p.url) && p.url !== B.runtime.getURL("options.html")) throw new Error("only full http(s) URLs are allowed here, for example https://example.com (no file:, javascript:, data:, about: or scheme-less text)");
    urls.push(p.url);
  }
  if (method === "cookies" && p.domain) urls.push(p.domain);
  for (const u of urls) {
    const b = blockedHost(u);
    if (b) throw new Error(`blocked: ${b} is on the user's blocked-sites list. Do not work around this; tell the user`);
  }
}
const redact = {
  history: (r) => (Array.isArray(r) ? dropBlocked(r, (x) => x.url) : r),
  bookmarks: (r) => (Array.isArray(r) ? dropBlocked(r, (x) => x.url) : r),
  downloads: (r) => (Array.isArray(r) ? dropBlocked(r, (x) => x.url) : r),
  cookies: (r) => (r && r.cookies ? Object.assign(r, { cookies: dropBlocked(r.cookies, (x) => x.domain) }) : r),
};

let idPromise; // memoised: concurrent first calls must not each invent a different id
function getId() {
  return (idPromise ||= (async () => {
    const s = await B.storage.local.get("id");
    if (s.id) return s.id;
    const id = crypto.randomUUID();
    await B.storage.local.set({ id });
    return id;
  })().catch((e) => { idPromise = null; throw e; })); // do not cache a failure: the next reconnect tries again
}

async function resolveTab(tabId) {
  if (tabId) return B.tabs.get(tabId).catch(() => { throw new Error(`no tab with id ${tabId}: call tabs to list the current ids`); });
  const [t] = await B.tabs.query({ active: true, lastFocusedWindow: true });
  if (!t) throw new Error("no active tab");
  return t;
}

// checkNow: also accept a tab that is already complete. Not for navigations we start ourselves (the old page still says "complete").
function waitLoaded(tabId, ms = 20000, checkNow = false) {
  return new Promise((resolve) => {
    const done = () => { B.tabs.onUpdated.removeListener(on); clearTimeout(timer); resolve(); };
    const on = (id, info) => { if (id === tabId && info.status === "complete") done(); };
    const timer = setTimeout(done, ms);
    B.tabs.onUpdated.addListener(on);
    if (checkNow) B.tabs.get(tabId).then((t) => t.status === "complete" && done(), done);
  });
}

// Content script is declared in the manifest, but tabs open before install or discarded tabs lack it: inject and retry.
// The content script answers {ok, result} or {ok:false, error} so that errors read the same in every browser.
async function ask(tabId, msg) {
  msg = Object.assign({ quiet: setting.mode() === "quiet" }, msg);
  const send = async () => {
    const r = await B.tabs.sendMessage(tabId, msg);
    if (!r) throw new Error("the page script did not answer (page still loading or navigated away): try again");
    if (!r.ok) throw new Error(r.error);
    return r.result;
  };
  try {
    return await send();
  } catch (err) {
    // only "no listener" means the script is missing; real errors from the page script pass through
    if (!/Receiving end|Could not establish/i.test(String(err.message))) throw err;
    try {
      if (FIREFOX) await B.tabs.executeScript(tabId, { file: "content.js" });
      else await B.scripting.executeScript({ target: { tabId }, files: ["content.js"] });
    } catch (e) {
      throw new Error("cannot run on this page (browser-internal pages, extension stores, view-source: and PDF viewers are blocked by the browser): " + e.message);
    }
    return send();
  }
}

const brief = (t) => (blockedHost(t.url || "") ? { id: t.id, title: "[blocked site]", url: "[blocked]", active: t.active } : { id: t.id, title: t.title, url: t.url, active: t.active });

// After an action that may navigate, report where the tab ended up.
// Waits only as long as a navigation needs: 200 ms for one to start, then until the page has loaded (max 10 s).
// shortcut: a navigation that starts later than 200 ms after the action (delayed script) is reported with the old url.
async function withState(tabId, result) {
  await sleep(200);
  const gone = { closed: true }; // the action itself may have closed the tab
  const now = await B.tabs.get(tabId).catch(() => null);
  if (!now) return Object.assign({}, result, { tab: gone });
  if (now.status === "loading") await waitLoaded(tabId, 10000, true);
  const t = await B.tabs.get(tabId).catch(() => null);
  return Object.assign({}, result, { tab: t ? brief(t) : gone });
}

// Chromium: run in the page world (so page globals are directly visible). Strict page CSP forbids eval there: fall back to the debugger protocol.
async function evalChromium(tabId, code) {
  let out;
  try {
    [{ result: out }] = await B.scripting.executeScript({
      target: { tabId }, world: "MAIN", args: [code],
      func: async (c) => {
        try { const v = await (0, eval)(c); return { ok: true, v: v === undefined ? "undefined" : JSON.parse(JSON.stringify(v)) }; }
        catch (e) { return { ok: false, csp: !!e && e.name === "EvalError", msg: String((e && e.message) || e) }; }
      },
    });
  } catch (e) { throw new Error("cannot run on this page: " + e.message); }
  if (!out) throw new Error("no result (the page navigated or scripting is blocked here)");
  if (out.ok) return out.v;
  if (out.csp && typeof cdpEval === "function") return cdpEval(tabId, code);
  throw new Error("eval failed: " + out.msg);
}

const H = {
  // Reloads the extension from its folder (picks up an update). Off unless the user ticked it: an agent that can reload could edit the files first.
  async reload_extension() {
    // shortcut: on Chromium the service worker did not restart after runtime.reload() in testing, so it is refused there.
    if (!FIREFOX) throw new Error("not supported on Chromium browsers: click the reload icon of browser-mcp on chrome://extensions (or edge://extensions)");
    if (!setting.allowReload()) throw new Error("reloading is off: the user must tick \"Allow the agent to reload the extension\" on the extension's settings page");
    setTimeout(() => B.runtime.reload(), 150); // after the answer has been sent
    return { reloading: true, from: B.runtime.getManifest().version };
  },
  // Current state of a tab once it has finished loading (max 3 s), so results do not show the page from before a click.
  async tabinfo({ tabId }) {
    await waitLoaded(tabId, 3000, true);
    return brief(await B.tabs.get(tabId));
  },
  async tabs() {
    return (await B.tabs.query({})).map((t) => Object.assign(brief(t), { window: t.windowId }));
  },
  async open({ url, tabId, newTab = true }) {
    const t = newTab && !tabId ? await B.tabs.create({ url }) : await B.tabs.update(tabId || (await resolveTab()).id, { url });
    await waitLoaded(t.id);
    return brief(await B.tabs.get(t.id));
  },
  async navigate({ url, tabId }) {
    const t = await resolveTab(tabId);
    await B.tabs.update(t.id, { url });
    await waitLoaded(t.id);
    return brief(await B.tabs.get(t.id));
  },
  async go({ action, tabId }) {
    const t = await resolveTab(tabId);
    // Chromium's back button skips entries made without a user gesture (every page we click through), so fall back to history.go.
    const step = async (d) => {
      try { await (d < 0 ? B.tabs.goBack(t.id) : B.tabs.goForward(t.id)); }
      catch (e) {
        if (FIREFOX) throw e;
        await B.scripting.executeScript({ target: { tabId: t.id }, world: "MAIN", func: (n) => history.go(n), args: [d] });
      }
    };
    if (action === "back") await step(-1);
    else if (action === "forward") await step(1);
    else await B.tabs.reload(t.id);
    // The load event may already have fired, or never fires (same-document history step): decide from the tab state, do not wait for an event.
    return withState(t.id, {}).then((r) => r.tab);
  },
  async activate({ tabId }) {
    return brief(await B.tabs.update(tabId, { active: true }));
  },
  async close({ tabId }) {
    await B.tabs.remove(tabId);
    return { closed: tabId };
  },
  async snapshot({ tabId, maxChars }) {
    const t = await resolveTab(tabId);
    return ask(t.id, { op: "snapshot", maxChars });
  },
  async click(p) { const t = await resolveTab(p.tabId); return withState(t.id, await ask(t.id, Object.assign({ op: "click" }, p))); },
  async type(p) { const t = await resolveTab(p.tabId); return withState(t.id, await ask(t.id, Object.assign({ op: "type" }, p))); },
  async press(p) { const t = await resolveTab(p.tabId); return withState(t.id, await ask(t.id, Object.assign({ op: "press" }, p))); },
  async scroll(p) { const t = await resolveTab(p.tabId); return ask(t.id, Object.assign({ op: "scroll" }, p)); },
  async hover(p) { const t = await resolveTab(p.tabId); return ask(t.id, Object.assign({ op: "hover" }, p)); },
  async drag(p) { const t = await resolveTab(p.tabId); return withState(t.id, await ask(t.id, Object.assign({ op: "drag" }, p))); },
  async wait(p) { const t = await resolveTab(p.tabId); return ask(t.id, Object.assign({ op: "wait" }, p)); },
  async console(p) { const t = await resolveTab(p.tabId); return ask(t.id, Object.assign({ op: "console" }, p)); },
  async page_text(p) { const t = await resolveTab(p.tabId); return ask(t.id, Object.assign({ op: "page_text" }, p)); },
  async select_option(p) { const t = await resolveTab(p.tabId); return withState(t.id, await ask(t.id, Object.assign({ op: "select_option" }, p))); },
  async set_checked(p) { const t = await resolveTab(p.tabId); return withState(t.id, await ask(t.id, Object.assign({ op: "set_checked" }, p))); },
  async fill_form(p) { const t = await resolveTab(p.tabId); return withState(t.id, await ask(t.id, Object.assign({ op: "fill_form" }, p))); },
  // Requests of one tab, newest last: method, path (no query string), type, status, duration. Never headers, bodies or query strings.
  async network({ tabId, filter, limit = 100, failedOnly }) {
    let list = (NET.get(tabId) || []).filter((e) => !blockedHost(e.url));
    if (filter) list = list.filter((e) => e.url.includes(filter));
    if (failedOnly) list = list.filter((e) => e.error || e.status >= 400);
    return list.slice(-limit).map((e) => ({ time: new Date(e.t).toISOString().slice(11, 23), method: e.method, url: e.url, type: e.type, status: e.status, ms: e.ms, error: e.error, cached: e.cached }));
  },
  // Activates the tab, optionally focuses an element in it, and reports the tab title so the server can find the OS window.
  async focus(p) {
    const t = await resolveTab(p.tabId);
    await B.tabs.update(t.id, { active: true });
    const el = await ask(t.id, Object.assign({ op: "focus" }, p));
    return Object.assign({}, el, { tab: brief(await B.tabs.get(t.id)) });
  },

  async cookies({ action = "list", url, domain, name, value, path, secure, httpOnly, sameSite, expires, includeValues, limit = 200 }) {
    if (action === "set") {
      if (!url || !name) throw new Error("set needs url and name");
      const c = await B.cookies.set({ url, name, value: value || "", path, secure, httpOnly, sameSite, expirationDate: expires });
      return { set: c.name, domain: c.domain };
    }
    if (action === "remove") {
      if (!url || !name) throw new Error("remove needs url and name");
      return (await B.cookies.remove({ url, name })) || { removed: false };
    }
    const all = await B.cookies.getAll({ url, domain, name });
    const list = all.slice(0, limit).map((c) => ({
      name: c.name, domain: c.domain, path: c.path, secure: c.secure, httpOnly: c.httpOnly, sameSite: c.sameSite, expires: c.expirationDate,
      value: includeValues ? c.value : undefined,
    }));
    return { total: all.length, shown: list.length, cookies: list };
  },
  async history({ action = "search", query = "", maxResults = 50, startTime, url }) {
    if (action === "delete") { await B.history.deleteUrl({ url }); return { deleted: url }; }
    const r = await B.history.search({ text: query, maxResults, startTime: startTime ? new Date(startTime).getTime() : 0 });
    return r.map((h) => ({ title: h.title, url: h.url, lastVisit: new Date(h.lastVisitTime).toISOString(), visits: h.visitCount }));
  },
  async bookmarks({ action = "search", query = "", title, url, id, parentId }) {
    if (action === "add") { const b = await B.bookmarks.create({ title, url, parentId }); return { id: b.id, title: b.title, url: b.url }; }
    if (action === "remove") { await B.bookmarks.remove(id); return { removed: id }; }
    if (action === "tree") {
      const out = [];
      (function walk(n, depth) { if (out.length < 400) { out.push({ id: n.id, depth, title: n.title, url: n.url }); (n.children || []).forEach((c) => walk(c, depth + 1)); } })({ id: "root", title: "", children: await B.bookmarks.getTree() }, 0);
      return out;
    }
    return (await B.bookmarks.search(query)).slice(0, 100).map((b) => ({ id: b.id, title: b.title, url: b.url }));
  },
  async downloads({ action = "list", url, filename, id, limit = 20 }) {
    if (action === "start") { const d = await B.downloads.download({ url, filename, saveAs: false }); return { id: d }; }
    if (action === "cancel") { if (!id) throw new Error("cancel needs id"); await B.downloads.cancel(id); return { cancelled: id }; }
    const r = await B.downloads.search({ orderBy: ["-startTime"], limit });
    return r.map((d) => ({ id: d.id, filename: d.filename, url: d.url, state: d.state, bytes: d.bytesReceived, total: d.totalBytes }));
  },
  async windows({ action = "list", windowId, url, state }) {
    if (action === "create") { const w = await B.windows.create({ url }); return { id: w.id }; }
    if (action !== "list" && action !== "create" && !windowId) throw new Error(action + " needs windowId (see windows list)");
    if (action === "close") { await B.windows.remove(windowId); return { closed: windowId }; }
    if (action === "focus") { await B.windows.update(windowId, { focused: true }); return { focused: windowId }; }
    if (action === "state") { await B.windows.update(windowId, { state }); return { windowId, state }; }
    return (await B.windows.getAll({ populate: true })).map((w) => ({ id: w.id, focused: w.focused, state: w.state, tabs: w.tabs.length, incognito: w.incognito }));
  },
  async screenshot({ tabId, scale = 0.7, format = "jpeg" }) {
    const t = await resolveTab(tabId);
    if (!t.active) { await B.tabs.update(t.id, { active: true }); await sleep(250); }
    const opts = { format, quality: 70 };
    if (FIREFOX) opts.scale = scale; // Chromium rejects unknown options
    const dataUrl = await B.tabs.captureVisibleTab(t.windowId, opts);
    return { dataUrl };
  },
  async eval({ tabId, code }) {
    const t = await resolveTab(tabId);
    if (!FIREFOX) return evalChromium(t.id, code);
    let r;
    try {
      [r] = await B.tabs.executeScript(t.id, { code });
    } catch (e) {
      throw new Error("eval failed: " + e.message);
    }
    return r === undefined ? "undefined" : r;
  },
};

/* ---------- network log (observe only) ----------
   Kept in memory per tab: the last 300 requests, as origin + path only. A Chromium service worker that restarts starts with an empty log. */
const NET = new Map(); // tabId -> entries
const netOpen = new Map(); // requestId -> entry still waiting for its answer
if (B.webRequest) {
  const filter = { urls: ["http://*/*", "https://*/*"] };
  const finish = (d, fn) => { const e = netOpen.get(d.requestId); if (e) { netOpen.delete(d.requestId); e.ms = Date.now() - e.t; fn(e); } };
  B.webRequest.onBeforeRequest.addListener((d) => {
    if (d.tabId < 0) return; // not a tab: includes this extension's own socket
    let u; try { u = new URL(d.url); } catch { return; }
    // path only: matrix parameters (;jsessionid=...) and long token-like segments (reset links, OAuth codes) are masked
    const path = u.pathname.replace(/;[^/]*/g, "").replace(/[A-Za-z0-9_-]{24,}/g, ":token");
    const e = { t: Date.now(), method: d.method, url: u.origin + path, type: d.type, status: null };
    if (d.type === "main_frame") NET.set(d.tabId, []); // a new page starts a new log, so one site's requests never show under another
    const list = NET.get(d.tabId) || NET.set(d.tabId, []).get(d.tabId);
    list.push(e); if (list.length > 300) list.shift();
    netOpen.set(d.requestId, e);
    if (netOpen.size > 1000) netOpen.delete(netOpen.keys().next().value);
  }, filter);
  B.webRequest.onBeforeRedirect.addListener((d) => finish(d, (e) => { e.status = d.statusCode; }), filter); // the next hop is a new entry
  B.webRequest.onCompleted.addListener((d) => finish(d, (e) => { e.status = d.statusCode; if (d.fromCache) e.cached = true; }), filter);
  B.webRequest.onErrorOccurred.addListener((d) => finish(d, (e) => { e.error = d.error; }), filter);
  B.tabs.onRemoved.addListener((id) => NET.delete(id));
}

/* ---------- socket ---------- */
let ws = null;
let backoff = 1000;

async function identity() {
  if (FIREFOX) {
    const info = await B.runtime.getBrowserInfo().catch(() => ({ name: "Firefox" }));
    // LibreWolf reports itself as "Firefox"; tell it apart by its defaults: Global Privacy Control on, WebGL off (heuristic, see README).
    if (info.name === "Firefox" && navigator.globalPrivacyControl === true && !document.createElement("canvas").getContext("webgl")) info.name = "LibreWolf";
    return { name: info.name, family: "firefox" };
  }
  const brands = (navigator.userAgentData?.brands || []).map((b) => b.brand);
  const name = brands.includes("Microsoft Edge") ? "Edge" : brands.includes("Brave") ? "Brave" : brands.includes("Opera") ? "Opera" : brands.includes("Vivaldi") ? "Vivaldi" : brands.includes("Google Chrome") ? "Chrome" : "Chromium";
  return { name, family: "chromium" };
}

/* Handshake: the token never goes over the wire. Both sides prove they know it with an HMAC over two fresh nonces, so an impostor that
   grabbed the port first learns nothing, and the extension ignores every request until the server has proved itself. */
const bytes = (n) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (x) => x.toString(16).padStart(2, "0")).join("");
async function hmac(token, label, cn, sn) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(token), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(`${label}|${cn}|${sn}`));
  return Array.from(new Uint8Array(sig), (x) => x.toString(16).padStart(2, "0")).join("");
}
function sameText(a, b) { // no early exit
  a = String(a); b = String(b);
  let d = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) d |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return d === 0;
}

let connecting = false; // start(), onInstalled and the alarm can all call connect() at once
async function connect() {
  if (connecting || (ws && ws.readyState <= WebSocket.OPEN)) return;
  if (!connect.ready) return; // settings not loaded yet
  const token = setting.token();
  if (!token) { console.warn("browser-mcp: no token in this copy of the extension. Load the prepared folder (see the README), not the repository's extension/ folder."); return; }
  connecting = true;
  let id, who, sock;
  const cn = bytes(16);
  try {
    id = await getId();
    who = await identity();
    try { sock = new WebSocket(setting.endpoint()); } catch { return; }
    ws = sock;
  } finally { connecting = false; }
  let serverOk = false;
  const reply = (obj) => { if (sock.readyState === WebSocket.OPEN) sock.send(JSON.stringify(obj)); };
  sock.onopen = () => {
    backoff = 1000;
    reply({ t: "hello", cn, id, name: who.name, family: who.family, ua: navigator.userAgent, version: B.runtime.getManifest().version, options: B.runtime.getURL("options.html") });
  };
  sock.onmessage = async (ev) => {
    let m;
    try { m = JSON.parse(ev.data); } catch { return; }
    if (!m || typeof m !== "object") return;
    if (m.t === "auth") {
      if (serverOk || typeof m.sn !== "string") return;
      if (!sameText(await hmac(token, "server", cn, m.sn), m.proof)) { console.warn("browser-mcp: the server on this port did not prove it knows the token; disconnected"); sock.close(); return; }
      serverOk = true;
      reply({ t: "auth", proof: await hmac(token, "client", cn, m.sn) });
      return;
    }
    if (!serverOk || m.t !== "req") return; // "ping" from the server only keeps a Chromium service worker alive
    busy++; paintBadge();
    try {
      if (!Object.hasOwn(H, m.method)) throw new Error("unknown method " + m.method);
      const params = m.params || {};
      await guard(m.method, params);
      const t0 = Date.now();
      const result = await H[m.method](params);
      if (READ_METHODS.has(m.method)) {
        const now = await B.tabs.get(params.tabId).catch(() => null);
        if (now && blockedHost(now.url || "")) throw new Error("blocked: the tab moved to a blocked site while this ran, so the result was discarded");
      }
      reply({ t: "res", id: m.id, ok: true, ms: Date.now() - t0, result: redact[m.method] ? redact[m.method](result) : result });
    } catch (e) {
      reply({ t: "res", id: m.id, ok: false, error: { message: String(e.message || e) } });
    } finally {
      setTimeout(() => { busy--; paintBadge(); }, 700); // keep the badge visible a moment after short actions
    }
  };
  // Only the socket that is current may clear state and schedule the retry: an old socket closing must not kill a newer one.
  sock.onclose = () => { if (ws === sock) { ws = null; setTimeout(connect, backoff); backoff = Math.min(backoff * 2, 10000); } };
  sock.onerror = () => { try { sock.close(); } catch {} };
}
// Settings changed on the options page: reload, reconnect if the address or token changed, repaint the badge.
async function onSettingsChanged(key) {
  await loadSettings();
  if (!key || key === "bmcp_token" || key === "bmcp_endpoint") { try { ws && ws.close(); } catch { /* already closed */ } }
  paintBadge();
}
if (FIREFOX) window.addEventListener("storage", (e) => onSettingsChanged(e.key));
else B.storage.onChanged.addListener((changes, area) => { const k = Object.keys(changes).find((x) => x.startsWith("bmcp_")); if (area === "local" && k) onSettingsChanged(k); }); // the stored id is not a setting

// Entry point for both families; the Chromium service worker also calls it from alarms (see service-worker.js).
async function start() {
  await loadSettings();
  connect.ready = true;
  paintBadge();
  connect();
}
start();
