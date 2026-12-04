// Unit tests for extension/urlguard.js (blocked-sites matching and the web-URL check). No browser needed.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const src = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "extension", "urlguard.js"), "utf8");
const { normHost, hostOfUrl, matchBlocked, webUrl } = new Function(src + "\nreturn { normHost, hostOfUrl, matchBlocked, webUrl };")();
const blocked = (entries, url) => matchBlocked(entries.map(normHost).filter(Boolean), url);

test("normHost gives one canonical form", () => {
  assert.equal(normHost("Bank.CZ."), "bank.cz");
  assert.equal(normHost("*.bank.cz"), "bank.cz");
  assert.equal(normHost("https://bank.cz:8443/x?y"), "bank.cz");
  assert.equal(normHost("[::1]:3000"), "[::1]");
  assert.equal(normHost("bánk.cz"), new URL("https://bánk.cz").hostname);
  assert.equal(normHost(""), "");
});

test("blocked sites match every spelling of the host", () => {
  for (const u of ["https://bank.cz/", "https://bank.cz./", "https://BANK.cz", "https://sub.bank.cz/x", "bank.cz", "bank.cz:8080/p", "blob:https://bank.cz/0b1c", "view-source:https://bank.cz/"])
    assert.equal(blocked(["bank.cz"], u), "bank.cz", u);
  const puny = new URL("https://bánk.cz").hostname;
  assert.ok(puny.startsWith("xn--"));
  assert.equal(blocked(["bánk.cz"], `https://${puny}/`), puny, "IDN entry vs punycode URL");
  assert.equal(blocked([puny], "https://bánk.cz/"), puny, "punycode entry vs IDN URL");
  assert.equal(blocked(["bank.cz."], "https://bank.cz/"), "bank.cz", "entry with trailing dot");
  assert.equal(blocked(["localhost"], "localhost:3000"), "localhost", "host:port is not a scheme");
  assert.equal(blocked(["[::1]"], "http://[::1]:3000/"), "[::1]");
});

test("blocked sites do not over-match", () => {
  for (const u of ["https://notbank.cz/", "https://bank.cz.evil.com/", "https://evil.com/?bank.cz", "https://bank.cz@evil.com/", "about:blank", "data:text/html,bank.cz", ""])
    assert.equal(blocked(["bank.cz"], u), null, u);
});

test("webUrl accepts only absolute http(s) URLs", () => {
  for (const u of ["https://example.com", "http://127.0.0.1:8080/a?b#c"]) assert.ok(webUrl(u), u);
  for (const u of ["file:///etc/passwd", "javascript:alert(1)", "data:text/html,x", "about:blank", "about:config", "blob:https://a.com/x", "example.com", "", "moz-extension://abc/options.html", "chrome://settings"])
    assert.ok(!webUrl(u), u);
});

test("hostOfUrl returns null when there is no host", () => {
  assert.equal(hostOfUrl("about:blank"), null);
  assert.equal(hostOfUrl("https://a.com./"), "a.com");
});
