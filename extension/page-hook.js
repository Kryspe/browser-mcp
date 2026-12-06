/* browser-mcp page hook. Runs in the PAGE's own world at document_start, before the page's scripts (manifest world: "MAIN").
   1. Records console output and uncaught errors, so the agent can read what the page logged.
   2. While the agent drives the tab (a short "lease"), answers alert/confirm/prompt itself: a native dialog would freeze the page and every tool call.
   It talks to content.js only through JSON strings in CustomEvents and adds nothing to window. The page can see and tamper with this script. */
(() => {
  "use strict";
  const FLAG = Symbol.for("bmcp.hook"); // a symbol: not listed by Object.keys(window)
  if (window[FLAG]) return;
  window[FLAG] = true;

  const logs = [], dialogs = [];
  let lease = 0; // dialogs are auto-answered until this time (ms since epoch)
  const fmt = (v) => {
    try {
      if (typeof v === "string") return v.slice(0, 500);
      if (v instanceof Error) return (v.name + ": " + v.message).slice(0, 500);
      if (typeof v === "function") return "[function " + (v.name || "anonymous") + "]";
      if (v && typeof v === "object") return (Array.isArray(v) ? v.length : Object.keys(v).length) > 50 ? "[large " + (Array.isArray(v) ? "Array(" + v.length + ")" : "Object") + "]" : JSON.stringify(v).slice(0, 500); // big objects are not serialised on every log call
      return String(v).slice(0, 500);
    } catch { return "[unprintable]"; }
  };
  const rec = (level, text) => { logs.push({ t: Date.now(), level, text: String(text).slice(0, 1000) }); if (logs.length > 200) logs.shift(); };

  for (const level of ["log", "info", "warn", "error", "debug"]) {
    const orig = console[level];
    console[level] = function (...args) {
      try { rec(level, args.map(fmt).join(" ")); } catch { /* never break the page's logging */ }
      return orig.apply(this, args);
    };
  }
  addEventListener("error", (e) => e.target === window && rec("uncaught", e.error instanceof Error ? e.error.name + ": " + e.error.message : e.message + " @ " + e.filename + ":" + e.lineno), true);
  addEventListener("unhandledrejection", (e) => rec("unhandledrejection", fmt(e.reason)), true);
  addEventListener("securitypolicyviolation", (e) => rec("csp", "blocked " + (e.blockedURI || "inline") + " by " + e.violatedDirective), true);

  for (const kind of ["alert", "confirm", "prompt"]) {
    const orig = window[kind];
    window[kind] = function (message) {
      if (Date.now() > lease) return orig.apply(this, arguments);
      // safe answers: OK for alert, Cancel for confirm and prompt (never agree to something the user did not see)
      const answer = kind === "alert" ? undefined : kind === "confirm" ? false : null;
      dialogs.push({ kind, message: fmt(message).slice(0, 300), answer: answer === undefined ? "OK" : answer === false || answer === null ? "Cancel" : answer });
      return answer;
    };
  }
  // The user touching the page hands dialogs back to them at once.
  const handBack = (e) => { if (e.isTrusted) lease = 0; };
  addEventListener("pointerdown", handBack, true);
  addEventListener("keydown", handBack, true);

  document.addEventListener("bmcp-req", (e) => {
    let m, data = null;
    try { m = JSON.parse(e.detail); } catch { return; }
    if (m.q === "lease") { lease = Math.max(lease, Number(m.until) || 0); data = true; }
    else if (m.q === "dialogs") data = dialogs.splice(0);
    else if (m.q === "logs") {
      data = logs.filter((l) => !m.level || l.level === m.level).slice(-(Number(m.limit) || 50));
      if (m.clear) logs.length = 0;
    }
    document.dispatchEvent(new CustomEvent("bmcp-res", { detail: JSON.stringify(data) }));
  });
})();
