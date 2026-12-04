/* Settings page. Writes the keys that background.js reads: localStorage in Firefox, chrome.storage.local in Chromium. */
"use strict";
const B = globalThis.browser || globalThis.chrome;
const FIREFOX = typeof B.runtime.getBrowserInfo === "function";
const $ = (id) => document.getElementById(id);

async function load() {
  const all = {};
  if (FIREFOX) {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k.startsWith("bmcp_")) try { all[k.slice(5)] = JSON.parse(localStorage.getItem(k)); } catch { /* ignore */ }
    }
  } else {
    for (const [k, v] of Object.entries(await B.storage.local.get(null))) if (k.startsWith("bmcp_")) all[k.slice(5)] = v;
  }
  return all;
}
async function put(k, v) {
  if (FIREFOX) localStorage.setItem("bmcp_" + k, JSON.stringify(v));
  else await B.storage.local.set({ ["bmcp_" + k]: v });
}

(async () => {
  const cur = await load();
  $("blocked").value = (cur.blocked || []).join("\n");
  $("paused").checked = !!cur.paused;
  $("quiet").checked = cur.mode === "quiet";
  $("allowReload").checked = !!cur.allowReload;
  $("cookieValues").checked = !!cur.cookieValues;
  $("evalEnabled").checked = cur.evalEnabled !== false;
  $("endpoint").value = cur.endpoint || "";
})();

$("save").addEventListener("click", async () => {
  const status = $("status");
  const endpoint = $("endpoint").value.trim();
  // The token goes to this address, so refuse anything that is not this machine.
  if (endpoint && !/^wss?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?\/?$/.test(endpoint)) {
    status.style.color = "#b91c1c";
    status.textContent = "Server address must be 127.0.0.1, localhost or [::1].";
    return;
  }
  await put("blocked", $("blocked").value.split("\n").map((l) => l.trim()).filter(Boolean));
  await put("paused", $("paused").checked);
  await put("mode", $("quiet").checked ? "quiet" : "show");
  await put("allowReload", $("allowReload").checked);
  await put("cookieValues", $("cookieValues").checked);
  await put("evalEnabled", $("evalEnabled").checked);
  await put("endpoint", endpoint.replace(/\/$/, ""));
  if ($("token").value.trim()) { await put("token", $("token").value.trim()); $("token").value = ""; }
  status.style.color = "";
  status.textContent = "Saved.";
});
