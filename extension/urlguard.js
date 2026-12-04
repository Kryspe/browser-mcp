/* Pure URL helpers for the blocked-sites list and the web-URL check. No browser APIs, so the tests can load this file directly. */
"use strict";

// Host of a blocklist entry or URL, in one canonical form: lowercase, punycode, no port, no trailing dot, no leading "*." or ".".
function normHost(h) {
  let s = String(h).trim().toLowerCase().replace(/^[a-z][a-z0-9+.-]*:\/\//, "").replace(/^\*?\./, "").replace(/[/?#].*$/, "");
  try { s = new URL("https://" + s).hostname; } catch { return ""; }
  return s.replace(/\.$/, "");
}

// Host a URL (or a bare domain such as "bank.cz" or "localhost:3000") belongs to; null when there is none.
// blob: URLs belong to the site that made them, view-source: to the page it shows.
function hostOfUrl(u) {
  let s = String(u || "").trim().replace(/^view-source:/i, "");
  if (/^blob:/i.test(s)) s = s.slice(5);
  try { return new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(s) ? s : "https://" + s).hostname.replace(/\.$/, "").toLowerCase() || null; } catch { return null; }
}

// The blocked entry (already normalised with normHost) that covers this URL or domain, or null.
function matchBlocked(list, u) {
  const host = hostOfUrl(u);
  return host ? list.find((b) => host === b || host.endsWith("." + b)) || null : null;
}

// True only for an absolute http(s) URL: no file:, javascript:, data:, blob:, about: or extension pages, and no scheme-less text.
function webUrl(u) {
  try { const x = new URL(String(u)); return (x.protocol === "http:" || x.protocol === "https:") && !!x.hostname; } catch { return false; }
}
