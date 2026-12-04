/* Settings page. Writes localStorage keys read by background.js (same extension origin; page scripts cannot reach them). */
"use strict";
const $ = (id) => document.getElementById(id);
const get = (k, d) => { try { const v = localStorage.getItem("bmcp_" + k); return v === null ? d : JSON.parse(v); } catch { return d; } };
const put = (k, v) => localStorage.setItem("bmcp_" + k, JSON.stringify(v));

$("blocked").value = get("blocked", []).join("\n");
$("paused").checked = get("paused", false);
$("endpoint").value = get("endpoint", "");

$("save").addEventListener("click", () => {
  const status = $("status");
  const endpoint = $("endpoint").value.trim();
  // The token goes to this address, so refuse anything that is not this machine.
  if (endpoint && !/^wss?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?\/?$/.test(endpoint)) {
    status.style.color = "#b91c1c";
    status.textContent = "Server address must be 127.0.0.1, localhost or [::1].";
    return;
  }
  put("blocked", $("blocked").value.split("\n").map((l) => l.trim()).filter(Boolean));
  put("paused", $("paused").checked);
  put("endpoint", endpoint.replace(/\/$/, ""));
  if ($("token").value.trim()) { put("token", $("token").value.trim()); $("token").value = ""; }
  status.style.color = "";
  status.textContent = "Saved.";
});
