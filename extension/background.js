/* browser-mcp background page: WebSocket client + browser-level operations. */
"use strict";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---------- settings, blocked sites, pause ----------
   Settings live in this page's localStorage: page scripts and the eval tool run in the content-script world, where
   localStorage is the web page's, so the agent cannot read or change them. Defaults come from config.js. */
const stored = (k, d) => { try { const v = localStorage.getItem("bmcp_" + k); return v === null ? d : JSON.parse(v); } catch { return d; } };
const normHost = (h) => String(h).trim().toLowerCase().replace(/^[a-z]+:\/\//, "").replace(/[/:?#].*$/, "").replace(/^\*?\./, "");
const setting = {
  endpoint: () => stored("endpoint", "") || CONFIG.endpoint,
  token: () => stored("token", "") || CONFIG.token,
  paused: () => stored("paused", false),
  blocked: () => [...(CONFIG.blocked || []), ...stored("blocked", [])].map(normHost).filter(Boolean),
};
// Returns the matching blocked entry for a URL or bare domain, or null. Only web hosts are matched.
function blockedHost(u) {
  let host;
  try { host = new URL(/^[a-z]+:/i.test(u) ? u : "https://" + u).hostname.toLowerCase(); } catch { return null; }
  return setting.blocked().find((b) => host === b || host.endsWith("." + b)) || null;
}
const dropBlocked = (arr, urlOf) => arr.filter((x) => !blockedHost(urlOf(x) || ""));

let busy = 0;
function paintBadge() {
  const paused = setting.paused();
  browser.browserAction.setBadgeText({ text: paused ? "||" : busy > 0 ? "AI" : "" });
  browser.browserAction.setBadgeBackgroundColor({ color: paused ? "#4b5563" : "#b91c1c" });
  browser.browserAction.setTitle({ title: paused ? "browser-mcp is paused: click to resume" : "browser-mcp: click to pause the agent" });
}
browser.browserAction.onClicked.addListener(() => { localStorage.setItem("bmcp_paused", JSON.stringify(!setting.paused())); paintBadge(); });
paintBadge();

// Methods that act on one tab: refused when that tab shows a blocked site. tabs/tabinfo/activate/close only get redacted output.
const TAB_METHODS = new Set(["snapshot", "click", "type", "press", "scroll", "hover", "drag", "wait", "focus", "screenshot", "eval", "go"]);
async function guard(method, p) {
  if (setting.paused()) throw new Error("paused by the user (browser-mcp toolbar button): ask them to resume it");
  const urls = [];
  if (TAB_METHODS.has(method)) {
    const t = await resolveTab(p.tabId);
    // the settings page holds the blocklist and pause switch: never let the agent act on it
    if ((t.url || "").startsWith(browser.runtime.getURL(""))) throw new Error("the extension's own pages are off limits to the agent");
    urls.push(t.url);
  }
  if (p.url) urls.push(p.url);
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

async function getId() {
  const s = await browser.storage.local.get("id");
  if (s.id) return s.id;
  const id = crypto.randomUUID();
  await browser.storage.local.set({ id });
  return id;
}

async function resolveTab(tabId) {
  if (tabId) return browser.tabs.get(tabId).catch(() => { throw new Error(`no tab with id ${tabId}: call tabs to list the current ids`); });
  const [t] = await browser.tabs.query({ active: true, lastFocusedWindow: true });
  if (!t) throw new Error("no active tab");
  return t;
}

function waitLoaded(tabId, ms = 20000) {
  return new Promise((resolve) => {
    const done = () => { browser.tabs.onUpdated.removeListener(on); clearTimeout(timer); resolve(); };
    const on = (id, info) => { if (id === tabId && info.status === "complete") done(); };
    const timer = setTimeout(done, ms);
    browser.tabs.onUpdated.addListener(on);
  });
}

// Content script is declared in the manifest, but tabs open before install or discarded tabs lack it: inject and retry.
async function ask(tabId, msg) {
  try {
    return await browser.tabs.sendMessage(tabId, msg);
  } catch (err) {
    // only "no listener" means the script is missing; real errors from the page script pass through
    if (!/Receiving end|Could not establish/i.test(String(err.message))) throw err;
    try {
      await browser.tabs.executeScript(tabId, { file: "content.js" });
    } catch (e) {
      throw new Error("cannot run on this page (about:, addons site, view-source: and PDF viewer are blocked by the browser): " + e.message);
    }
    return browser.tabs.sendMessage(tabId, msg);
  }
}

const brief = (t) => (blockedHost(t.url || "") ? { id: t.id, title: "[blocked site]", url: "[blocked]", active: t.active } : { id: t.id, title: t.title, url: t.url, active: t.active });

// After an action that may navigate, report where the tab ended up.
async function withState(tabId, result) {
  await sleep(400);
  const t = await browser.tabs.get(tabId);
  return Object.assign({}, result, { tab: brief(t) });
}

const H = {
  // Current state of a tab once it has finished loading (max 3 s), so results do not show the page from before a click.
  async tabinfo({ tabId }) {
    let t = await browser.tabs.get(tabId);
    for (let i = 0; i < 10 && t.status !== "complete"; i++) { await sleep(300); t = await browser.tabs.get(tabId); }
    return brief(t);
  },
  async tabs() {
    return (await browser.tabs.query({})).map((t) => Object.assign(brief(t), { window: t.windowId }));
  },
  async open({ url, tabId, newTab = true }) {
    const t = newTab && !tabId ? await browser.tabs.create({ url }) : await browser.tabs.update(tabId || (await resolveTab()).id, { url });
    await waitLoaded(t.id);
    return brief(await browser.tabs.get(t.id));
  },
  async navigate({ url, tabId }) {
    const t = await resolveTab(tabId);
    await browser.tabs.update(t.id, { url });
    await waitLoaded(t.id);
    return brief(await browser.tabs.get(t.id));
  },
  async go({ action, tabId }) {
    const t = await resolveTab(tabId);
    if (action === "back") await browser.tabs.goBack(t.id);
    else if (action === "forward") await browser.tabs.goForward(t.id);
    else await browser.tabs.reload(t.id);
    await waitLoaded(t.id);
    return brief(await browser.tabs.get(t.id));
  },
  async activate({ tabId }) {
    return brief(await browser.tabs.update(tabId, { active: true }));
  },
  async close({ tabId }) {
    await browser.tabs.remove(tabId);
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
  // Activates the tab, optionally focuses an element in it, and reports the tab title so the server can find the OS window.
  async focus(p) {
    const t = await resolveTab(p.tabId);
    await browser.tabs.update(t.id, { active: true });
    const el = await ask(t.id, Object.assign({ op: "focus" }, p));
    return Object.assign({}, el, { tab: brief(await browser.tabs.get(t.id)) });
  },

  async cookies({ action = "list", url, domain, name, value, path, secure, httpOnly, sameSite, expires, includeValues, limit = 200 }) {
    if (action === "set") {
      if (!url || !name) throw new Error("set needs url and name");
      const c = await browser.cookies.set({ url, name, value: value || "", path, secure, httpOnly, sameSite, expirationDate: expires });
      return { set: c.name, domain: c.domain };
    }
    if (action === "remove") {
      if (!url || !name) throw new Error("remove needs url and name");
      return (await browser.cookies.remove({ url, name })) || { removed: false };
    }
    const all = await browser.cookies.getAll({ url, domain, name });
    const list = all.slice(0, limit).map((c) => ({
      name: c.name, domain: c.domain, path: c.path, secure: c.secure, httpOnly: c.httpOnly, sameSite: c.sameSite, expires: c.expirationDate,
      value: includeValues ? c.value : undefined,
    }));
    return { total: all.length, shown: list.length, cookies: list };
  },
  async history({ action = "search", query = "", maxResults = 50, startTime, url }) {
    if (action === "delete") { await browser.history.deleteUrl({ url }); return { deleted: url }; }
    const r = await browser.history.search({ text: query, maxResults, startTime: startTime ? new Date(startTime).getTime() : 0 });
    return r.map((h) => ({ title: h.title, url: h.url, lastVisit: new Date(h.lastVisitTime).toISOString(), visits: h.visitCount }));
  },
  async bookmarks({ action = "search", query = "", title, url, id, parentId }) {
    if (action === "add") { const b = await browser.bookmarks.create({ title, url, parentId }); return { id: b.id, title: b.title, url: b.url }; }
    if (action === "remove") { await browser.bookmarks.remove(id); return { removed: id }; }
    if (action === "tree") {
      const out = [];
      (function walk(n, depth) { if (out.length < 400) { out.push({ id: n.id, depth, title: n.title, url: n.url }); (n.children || []).forEach((c) => walk(c, depth + 1)); } })({ id: "root", title: "", children: await browser.bookmarks.getTree() }, 0);
      return out;
    }
    return (await browser.bookmarks.search(query)).slice(0, 100).map((b) => ({ id: b.id, title: b.title, url: b.url }));
  },
  async downloads({ action = "list", url, filename, id, limit = 20 }) {
    if (action === "start") { const d = await browser.downloads.download({ url, filename, saveAs: false }); return { id: d }; }
    if (action === "cancel") { await browser.downloads.cancel(id); return { cancelled: id }; }
    if (action === "open") { await browser.downloads.open(id); return { opened: id }; }
    const r = await browser.downloads.search({ orderBy: ["-startTime"], limit });
    return r.map((d) => ({ id: d.id, filename: d.filename, url: d.url, state: d.state, bytes: d.bytesReceived, total: d.totalBytes }));
  },
  async windows({ action = "list", windowId, url, state }) {
    if (action === "create") { const w = await browser.windows.create({ url }); return { id: w.id }; }
    if (action === "close") { await browser.windows.remove(windowId); return { closed: windowId }; }
    if (action === "focus") { await browser.windows.update(windowId, { focused: true }); return { focused: windowId }; }
    if (action === "state") { await browser.windows.update(windowId, { state }); return { windowId, state }; }
    return (await browser.windows.getAll({ populate: true })).map((w) => ({ id: w.id, focused: w.focused, state: w.state, tabs: w.tabs.length, incognito: w.incognito }));
  },
  async screenshot({ tabId, scale = 0.7, format = "jpeg" }) {
    const t = await resolveTab(tabId);
    if (!t.active) { await browser.tabs.update(t.id, { active: true }); await sleep(250); }
    const dataUrl = await browser.tabs.captureVisibleTab(t.windowId, { format, quality: 70, scale });
    return { dataUrl };
  },
  async eval({ tabId, code }) {
    const t = await resolveTab(tabId);
    let r;
    try {
      [r] = await browser.tabs.executeScript(t.id, { code });
    } catch (e) {
      throw new Error("eval failed: " + e.message);
    }
    return r === undefined ? "undefined" : r;
  },
};

/* ---------- socket ---------- */
let ws = null;
let backoff = 1000;

async function connect() {
  if (ws && ws.readyState <= WebSocket.OPEN) return;
  const id = await getId();
  const info = await browser.runtime.getBrowserInfo().catch(() => ({ name: "browser" }));
  // LibreWolf reports itself as "Firefox"; tell it apart by its defaults: Global Privacy Control on, WebGL off (heuristic, see README).
  if (info.name === "Firefox" && navigator.globalPrivacyControl === true && !document.createElement("canvas").getContext("webgl")) info.name = "LibreWolf";
  let sock;
  try { sock = new WebSocket(setting.endpoint() + "/?token=" + encodeURIComponent(setting.token())); } catch { return; }
  ws = sock;
  sock.onopen = () => {
    backoff = 1000;
    sock.send(JSON.stringify({ t: "hello", id, name: info.name, ua: navigator.userAgent, version: browser.runtime.getManifest().version, options: browser.runtime.getURL("options.html") }));
  };
  sock.onmessage = async (ev) => {
    let m;
    try { m = JSON.parse(ev.data); } catch { return; }
    if (m.t !== "req") return;
    busy++; paintBadge();
    try {
      if (!H[m.method]) throw new Error("unknown method " + m.method);
      const params = m.params || {};
      await guard(m.method, params);
      const result = await H[m.method](params);
      sock.send(JSON.stringify({ t: "res", id: m.id, ok: true, result: redact[m.method] ? redact[m.method](result) : result }));
    } catch (e) {
      sock.send(JSON.stringify({ t: "res", id: m.id, ok: false, error: { message: String(e.message || e) } }));
    } finally {
      setTimeout(() => { busy--; paintBadge(); }, 700); // keep the badge visible a moment after short actions
    }
  };
  sock.onclose = () => { ws = null; setTimeout(connect, backoff); backoff = Math.min(backoff * 2, 10000); };
  sock.onerror = () => { try { sock.close(); } catch {} };
}
window.addEventListener("storage", (e) => {
  if (e.key === "bmcp_token" || e.key === "bmcp_endpoint") { try { ws && ws.close(); } catch {} }
  paintBadge();
});
connect();
