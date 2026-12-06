/* browser-mcp content script: page snapshot with refs and synthetic input. Guarded: may be injected twice. */
(() => {
  "use strict";
  if (globalThis.__bmcp) return;

  const INTERACTIVE =
    'a[href],button,input,select,textarea,summary,[role="button"],[role="link"],[role="checkbox"],[role="menuitem"],[role="tab"],[role="switch"],[role="option"],[contenteditable=""],[contenteditable="true"],[onclick],[tabindex]:not([tabindex="-1"])';
  const SKIP = new Set(["script", "style", "noscript", "template", "svg", "head"]);
  const BLOCK = new Set(["p", "div", "li", "ul", "ol", "table", "tr", "section", "article", "header", "footer", "nav", "main", "aside", "form", "pre", "blockquote", "br", "h1", "h2", "h3", "h4", "h5", "h6"]);

  const S = (globalThis.__bmcp = { refs: new Map() });
  const clean = (s, n = 90) => String(s || "").replace(/\s+/g, " ").trim().slice(0, n);

  const visible = (el) => (el.checkVisibility ? el.checkVisibility() : el.getClientRects().length > 0);

  function label(el) {
    const img = el.querySelector && el.querySelector("img[alt]");
    return clean(el.getAttribute("aria-label") || el.innerText || el.value || el.title || el.placeholder || (img && img.alt) || el.getAttribute("name"));
  }

  function describe(el, id) {
    const tag = el.tagName.toLowerCase();
    let s = `[${id}] ${tag}`;
    if (tag === "input") s += ` type=${el.type}`;
    const l = label(el);
    if (l) s += ` "${l}"`;
    if (tag === "a") s += ` href=${clean(el.getAttribute("href"), 120)}`;
    if (tag === "input" || tag === "textarea" || tag === "select") {
      if (el.type === "checkbox" || el.type === "radio") s += el.checked ? " checked" : " unchecked";
      else if (el.type !== "password" && el.value) s += ` value="${clean(el.value, 60)}"`;
      if (el.placeholder) s += ` placeholder="${clean(el.placeholder, 40)}"`;
    }
    if (el.disabled) s += " disabled";
    return s;
  }

  function snapshot({ maxChars = 20000 }) {
    S.refs = new Map();
    let n = 0, buf = "", size = 0, full = false;
    const out = [];
    const push = (line) => { if (full) return; out.push(line); size += line.length + 1; if (size > maxChars) full = true; };
    const flush = () => { const t = clean(buf, 500); buf = ""; if (t) push(t); };

    (function walk(node) {
      if (full) return;
      if (node.nodeType === 3) { buf += " " + node.nodeValue; return; }
      if (node.nodeType !== 1) return;
      const tag = node.tagName.toLowerCase();
      if (SKIP.has(tag) || !visible(node)) return;
      if (node.matches(INTERACTIVE)) {
        flush();
        const id = "e" + ++n;
        S.refs.set(id, new WeakRef(node));
        push(describe(node, id));
        return;
      }
      const block = BLOCK.has(tag);
      if (block) { flush(); if (/^h[1-6]$/.test(tag)) buf = "#".repeat(+tag[1]) + " "; }
      if (node.shadowRoot) node.shadowRoot.childNodes.forEach(walk);
      node.childNodes.forEach(walk);
      if (block) flush();
    })(document.body || document.documentElement);
    flush();

    const head = `url: ${location.href}\ntitle: ${document.title}\nscroll: ${Math.round(scrollY)}/${document.documentElement.scrollHeight}\n`;
    return head + "\n" + out.join("\n") + (full ? "\n[truncated: raise maxChars or scroll and snapshot again]" : "");
  }

  function findByText(text, index = 0) {
    const want = text.trim().toLowerCase();
    const all = [...document.querySelectorAll(INTERACTIVE)].filter(visible);
    const exact = all.filter((e) => label(e).toLowerCase() === want);
    const part = all.filter((e) => label(e).toLowerCase().includes(want));
    let hits = exact.length ? exact : part;
    if (!hits.length) {
      // plain text such as a clickable div without role
      const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let t; (t = w.nextNode()); ) {
        if (t.nodeValue.toLowerCase().includes(want) && t.parentElement && visible(t.parentElement)) hits.push(t.parentElement);
        if (hits.length > 40) break;
      }
    }
    return hits[index] || null;
  }

  function resolve(p) {
    let el = null;
    if (p.ref) {
      el = S.refs.get(p.ref)?.deref();
      if (!el || !el.isConnected) throw new Error(`stale or unknown ref ${p.ref}: take a new snapshot`);
    } else if (p.selector) {
      try { el = document.querySelectorAll(p.selector)[p.index || 0]; } catch { throw new Error("invalid selector: " + p.selector); }
    } else if (p.text && p.op !== "type") { // for type, text is what to type, not a locator
      el = findByText(p.text, p.index || 0);
    } else if (p.op !== "press" && p.op !== "scroll") {
      throw new Error("give one of ref, selector or text");
    }
    if (!el && (p.ref || p.selector || (p.text && p.op !== "type"))) throw new Error(`target not found (${p.ref ? "ref " + p.ref : p.selector ? "selector " + p.selector : 'text "' + p.text + '"'}): call snapshot to see what is on the page now`);
    return el;
  }

  // "Show" mode: a visible cursor, a ring around the target and a short label, so the user can follow what the agent does.
  // The overlay lives in a closed shadow root outside <body>, ignores the pointer and is removed again when idle.
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  let ui = null, fade = 0;
  function overlay() {
    if (ui && ui.host.isConnected) return ui;
    const host = document.createElement("div");
    host.style.cssText = "all:initial;position:fixed;inset:0;z-index:2147483647;pointer-events:none";
    const root = host.attachShadow({ mode: "closed" });
    root.innerHTML = `<style>
      .c{position:fixed;left:0;top:0;width:22px;height:22px;transition:transform .28s cubic-bezier(.22,.8,.3,1);will-change:transform}
      .r{position:fixed;border:2px solid #7c3aed;border-radius:6px;background:rgba(124,58,237,.12);transition:all .3s;opacity:0}
      .t{position:fixed;font:12px/1.3 system-ui,sans-serif;color:#fff;background:#5b21b6;padding:3px 8px;border-radius:6px;white-space:nowrap;transition:transform .28s cubic-bezier(.22,.8,.3,1)}
    </style><div class="r"></div>
    <svg class="c" viewBox="0 0 22 22"><path d="M3 2l15 7-6.5 2L9 18z" fill="#7c3aed" stroke="#fff" stroke-width="1.5" stroke-linejoin="round"/></svg>
    <div class="t"></div>`;
    document.documentElement.appendChild(host);
    return (ui = { host, cur: root.querySelector(".c"), ring: root.querySelector(".r"), tag: root.querySelector(".t") });
  }
  // Moves the cursor onto the element, rings it, waits for the glide to finish. No-op in quiet mode.
  async function pointAt(p, el, text) {
    if (p.quiet || !el) return;
    el.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" });
    const o = overlay(), r = el.getBoundingClientRect(), [x, y] = [r.left + r.width / 2, r.top + r.height / 2];
    Object.assign(o.ring.style, { left: r.left - 3 + "px", top: r.top - 3 + "px", width: r.width + 6 + "px", height: r.height + 6 + "px", opacity: 1 });
    o.cur.style.transform = `translate(${x - 3}px,${y - 2}px)`;
    o.tag.style.transform = `translate(${x + 16}px,${y + 14}px)`;
    o.tag.textContent = "Claudie: " + text;
    clearTimeout(fade);
    fade = setTimeout(() => { ui && ui.host.remove(); ui = null; }, 2500);
    await sleep(300);
  }

  const mouse = (el, type, x, y, button = 0) =>
    el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, composed: true, view: window, button, clientX: x, clientY: y }));
  const center = (el) => { const r = el.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };

  async function click(p) {
    const el = resolve(p);
    if (el.disabled) throw new Error("element is disabled");
    await pointAt(p, el, "click");
    const [x, y] = center(el);
    el.focus && el.focus({ preventScroll: true });
    if (p.button === "right") {
      for (const t of ["pointerdown", "mousedown", "pointerup", "mouseup", "contextmenu"]) mouse(el, t, x, y, 2);
      return { rightClicked: describe(el, p.ref || "-") };
    }
    for (const t of ["pointerdown", "mousedown", "pointerup", "mouseup"]) mouse(el, t, x, y);
    el.click();
    if (p.double) { mouse(el, "dblclick", x, y); }
    return { clicked: describe(el, p.ref || "-") };
  }

  function selectAll(el) {
    if (el.select) el.select();
    else { const r = document.createRange(); r.selectNodeContents(el); const s = getSelection(); s.removeAllRanges(); s.addRange(r); }
  }

  const KEYS = { Enter: 13, Escape: 27, Tab: 9, Backspace: 8, Delete: 46, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, " ": 32, Home: 36, End: 35, PageUp: 33, PageDown: 34 };

  function sendKey(el, spec) {
    const parts = spec.split("+");
    const key = parts.pop() || "+";
    const mods = { ctrlKey: parts.includes("Control") || parts.includes("Ctrl"), shiftKey: parts.includes("Shift"), altKey: parts.includes("Alt"), metaKey: parts.includes("Meta") };
    const init = Object.assign({ key, code: key.length === 1 ? "Key" + key.toUpperCase() : key, keyCode: KEYS[key] || key.toUpperCase().charCodeAt(0), bubbles: true, cancelable: true, composed: true }, mods);
    el = el || document.activeElement || document.body;
    let notCanceled = el.dispatchEvent(new KeyboardEvent("keydown", init));
    if (key.length === 1 || key === "Enter") el.dispatchEvent(new KeyboardEvent("keypress", init));
    el.dispatchEvent(new KeyboardEvent("keyup", init));
    if (key === "Enter" && notCanceled && el.form) el.form.requestSubmit(); // synthetic Enter does not submit natively
    return notCanceled;
  }

  async function type(p) {
    const el = resolve(p);
    await pointAt(p, el, "typing");
    el.focus({ preventScroll: true });
    const isField = el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement;
    if (!isField && !el.isContentEditable) throw new Error("target is not a text field");
    if (!p.append) selectAll(el);
    else if (isField) try { el.setSelectionRange(el.value.length, el.value.length); } catch { /* email, number and date inputs have no selection */ }
    // execCommand fires real-looking input events, which frameworks accept more often than a bare value set
    let ok = document.execCommand("insertText", false, p.text);
    if (isField && !el.value.includes(p.text)) ok = false;
    if (!ok && isField) {
      const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, "value").set.call(el, p.append ? el.value + p.text : p.text);
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
    } else if (!ok) {
      el.textContent = p.append ? el.textContent + p.text : p.text;
      el.dispatchEvent(new Event("input", { bubbles: true }));
    }
    if (p.submit) sendKey(el, "Enter");
    return { typed: p.text.length + " chars", value: isField && el.type !== "password" ? clean(el.value, 80) : undefined };
  }

  async function scroll(p) {
    const el = p.ref || p.selector || p.text ? resolve(p) : null;
    const box = el || document.scrollingElement;
    const before = box.scrollTop;
    const step = p.amount ?? Math.round(innerHeight * 0.8);
    const top = { up: box.scrollTop - step, down: box.scrollTop + step, top: 0, bottom: box.scrollHeight }[p.direction];
    box.scrollTo({ top, behavior: "instant" });
    const result = { scrollTop: Math.round(box.scrollTop), scrollHeight: box.scrollHeight };
    if (p.quiet) { // shortcut: lazy content only loads while the new position is on screen, so it is shown for 300 ms before jumping back
      await sleep(300);
      box.scrollTo({ top: before, behavior: "instant" });
    }
    return result;
  }

  async function hover(p) {
    const el = resolve(p);
    await pointAt(p, el, "hover");
    const [x, y] = center(el);
    for (const t of ["pointerover", "mouseover", "pointerenter", "mouseenter", "pointermove", "mousemove"]) mouse(el, t, x, y);
    return { hovered: describe(el, p.ref || "-") };
  }

  // HTML5 drag and drop with a DataTransfer. Libraries that listen to raw mouse events need real input instead.
  async function drag(p) {
    const src = resolve(p);
    const dst = resolve({ op: "drag", ref: p.toRef, selector: p.toSelector, text: p.toText, index: p.toIndex });
    await pointAt(p, src, "drag");
    await pointAt(p, dst, "drop");
    const dt = new DataTransfer();
    const [sx, sy] = center(src), [dx, dy] = center(dst);
    const ev = (el, type, x, y) => el.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y, dataTransfer: dt }));
    mouse(src, "mousedown", sx, sy);
    ev(src, "dragstart", sx, sy);
    ev(dst, "dragenter", dx, dy);
    ev(dst, "dragover", dx, dy);
    ev(dst, "drop", dx, dy);
    ev(src, "dragend", dx, dy);
    mouse(dst, "mouseup", dx, dy);
    return { dragged: describe(src, p.ref || "-"), to: describe(dst, p.toRef || "-") };
  }

  async function waitFor(p) {
    const limit = Math.min(p.timeoutMs || 10000, 40000), t0 = Date.now();
    for (;;) {
      let hit = false;
      if (p.text) hit = (document.body.innerText || "").toLowerCase().includes(p.text.toLowerCase());
      else if (p.selector) { try { const e = document.querySelector(p.selector); hit = !!e && visible(e); } catch { throw new Error("invalid selector: " + p.selector); } }
      else throw new Error("give text or selector");
      if (hit) return { found: true, waitedMs: Date.now() - t0 };
      if (Date.now() - t0 > limit) return { found: false, waitedMs: Date.now() - t0 };
      await new Promise((r) => setTimeout(r, 200));
    }
  }

  // Focus without activating: used before OS-level key presses. Reports what was focused so the caller can choose Enter or Space.
  async function focus(p) {
    if (!(p.ref || p.selector || p.text)) return {};
    const el = resolve(p);
    el.scrollIntoView({ block: "center", inline: "nearest" }); // real mouse/keys need the element on screen, even in quiet mode
    await pointAt(p, el, "trusted input");
    el.focus();
    if (p.select) selectAll(el);
    else if (p.end && (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)) try { el.setSelectionRange(el.value.length, el.value.length); } catch { /* no selection on this input type */ }
    const field = el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement;
    const r = el.getBoundingClientRect();
    return {
      tag: el.tagName.toLowerCase(), type: el.type || null, role: el.getAttribute("role"), label: label(el),
      focused: document.activeElement === el,
      docFocus: document.hasFocus(), // true only when the browser window is active and focus is inside the page
      value: field && el.type !== "password" ? el.value : undefined,
      center: { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }, // viewport CSS px, for real mouse input
    };
  }

  // Bridge to page-hook.js (page world): synchronous request and answer as JSON strings in events. null when the hook is not in this page
  // (a tab that was already open when the extension was installed or updated: reload it).
  // The hook's own listener was registered first, so its answer arrives first. Only that first answer, and only while a request is
  // open, is taken: a page that listens for the request and answers again, or fires stray answers, is ignored.
  let slot, waiting = false;
  document.addEventListener("bmcp-res", (e) => { if (!waiting || slot !== undefined) return; try { slot = JSON.parse(e.detail); } catch { slot = null; } });
  const hook = (q, args = {}) => {
    slot = undefined; waiting = true;
    try { document.dispatchEvent(new CustomEvent("bmcp-req", { detail: JSON.stringify({ q, ...args }) })); } finally { waiting = false; }
    return slot === undefined ? null : slot;
  };
  // A page can replace the hook and send anything, so everything it returns is checked and capped here.
  const LEVELS = new Set(["log", "info", "warn", "error", "debug", "uncaught", "unhandledrejection", "csp"]);
  const str = (v, n) => (typeof v === "string" ? v.slice(0, n) : "");

  function consoleLogs(p) {
    const logs = hook("logs", { limit: p.limit, level: p.level, clear: p.clear });
    if (!logs) throw new Error("the console recorder is not active in this page: reload the tab (it only records pages loaded after the extension started)");
    if (!Array.isArray(logs)) return [];
    return logs.slice(-200).filter((l) => l && LEVELS.has(l.level) && Number.isFinite(l.t)).map((l) => ({ time: new Date(l.t).toISOString().slice(11, 23), level: l.level, text: str(l.text, 1000) }));
  }

  function pageText(p) {
    const max = p.maxChars || 20000;
    const t = ((document.body || document.documentElement).innerText || "").replace(/\n{3,}/g, "\n\n").trim();
    return `url: ${location.href}\ntitle: ${document.title}\n\n` + t.slice(0, max) + (t.length > max ? "\n[truncated: raise maxChars]" : "");
  }

  // Form helpers locate by ref or selector only: `value` and `text` mean something else here.
  const field = (p) => {
    if (!(p.ref || p.selector)) throw new Error("give ref or selector");
    return resolve(p);
  };

  async function selectOption(p) {
    const el = field(p);
    if (!(el instanceof HTMLSelectElement)) throw new Error("target is not a <select>");
    if (el.multiple) throw new Error("<select multiple> is not supported: use eval, or click the options");
    const want = String(p.value).trim().toLowerCase();
    const opts = [...el.options];
    const list = () => opts.slice(0, 20).map((o) => `${clean(o.text, 40)} (${o.value})`).join(", ");
    let hits = opts.filter((o) => o.value.toLowerCase() === want);
    if (!hits.length) hits = opts.filter((o) => o.text.trim().toLowerCase() === want);
    if (!hits.length) throw new Error(`no option "${p.value}"; options: ` + list());
    if (hits.length > 1) throw new Error(`"${p.value}" matches ${hits.length} options: use the exact value; options: ` + list());
    const hit = hits[0];
    if (hit.disabled) throw new Error(`option "${clean(hit.text, 40)}" is disabled`);
    await pointAt(p, el, "select");
    el.focus({ preventScroll: true });
    el.value = hit.value;
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    if (el.value !== hit.value) throw new Error("the page reset the selection");
    return { selected: clean(hit.text, 60), value: hit.value };
  }

  async function setChecked(p) {
    const el = field(p);
    if (![undefined, true, false, "true", "false"].includes(p.checked)) throw new Error('checked must be true or false, not ' + JSON.stringify(p.checked));
    const want = p.checked === undefined || p.checked === true || p.checked === "true";
    const isInput = el instanceof HTMLInputElement && (el.type === "checkbox" || el.type === "radio");
    const state = () => (isInput ? el.checked : el.getAttribute("aria-checked") === "true");
    if (!isInput && !["checkbox", "switch", "radio"].includes(el.getAttribute("role"))) throw new Error("target is not a checkbox, radio or switch");
    if (state() !== want) {
      if (isInput && el.type === "radio" && !want) throw new Error("a radio button cannot be unchecked: select another one in the group");
      await click({ ...p, op: "click" });
    }
    if (state() !== want) throw new Error("clicked, but the page did not " + (want ? "check" : "uncheck") + " it");
    return { checked: want, element: describe(el, p.ref || "-") };
  }

  // Fills several fields in one call. A failing field does not stop the rest; failures are listed with their position.
  async function fillForm(p) {
    if (!Array.isArray(p.fields) || !p.fields.length) throw new Error("fields must be a non-empty list of { ref or selector, value }");
    const done = [], failed = [];
    for (const [i, f] of p.fields.entries()) {
      try {
        const q = { quiet: p.quiet, ref: f.ref, selector: f.selector, index: f.index };
        const el = field(q);
        if (el instanceof HTMLSelectElement) await selectOption({ ...q, value: f.value });
        else if (el instanceof HTMLInputElement && (el.type === "checkbox" || el.type === "radio")) await setChecked({ ...q, checked: f.value });
        else await type({ ...q, op: "type", text: String(f.value) });
        done.push(i);
      } catch (e) { failed.push({ index: i, target: f.ref || f.selector, error: e.message }); }
    }
    if (!done.length) throw new Error("no field could be filled: " + failed.map((f) => `#${f.index} ${f.error}`).join("; "));
    return { filled: done.length, failed };
  }

  const OPS = {
    console: consoleLogs,
    page_text: pageText,
    select_option: selectOption,
    set_checked: setChecked,
    fill_form: fillForm,
    hover,
    drag,
    wait: waitFor,
    focus,
    snapshot,
    click,
    type,
    scroll,
    press: (p) => ({ pressed: p.key, defaultPrevented: !sendKey(p.ref || p.selector ? resolve(p) : null, p.key) }),
  };

  // Tell the agent which dialogs were answered on its behalf (a confirm("Delete?") that got Cancel changes what happened).
  function dialogNotes() {
    const d = hook("dialogs");
    if (!Array.isArray(d)) return [];
    return d.slice(0, 20).filter((x) => x && ["alert", "confirm", "prompt"].includes(x.kind)).map((x) => `${x.kind}(${JSON.stringify(str(x.message, 300))}) was answered ${x.answer === "OK" ? "OK" : "Cancel"} automatically`);
  }
  function withDialogs(r) {
    const notes = dialogNotes();
    if (!notes.length) return r;
    if (typeof r === "string") return r + "\n[dialog] " + notes.join("\n[dialog] ");
    return r && typeof r === "object" && !Array.isArray(r) ? { ...r, dialogs: notes } : { result: r, dialogs: notes };
  }

  // Reply through sendResponse so this works in Firefox and Chromium (Chrome cannot answer with a returned promise).
  (globalThis.browser || globalThis.chrome).runtime.onMessage.addListener((m, _sender, send) => {
    if (!m || !OPS[m.op]) return false;
    hook("lease", { until: Date.now() + 30000 }); // from here on, dialogs the page opens are answered, not shown
    Promise.resolve().then(() => OPS[m.op](m)).then(
      (r) => send({ ok: true, result: withDialogs(r) }),
      (e) => send({ ok: false, error: e.message + dialogNotes().map((n) => "\n[dialog] " + n).join("") })
    ).catch((e) => send({ ok: false, error: "internal error: " + (e && e.message) })); // never leave the caller waiting
    return true;
  });
})();
