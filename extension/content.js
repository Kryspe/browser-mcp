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
    } else if (p.text) {
      el = findByText(p.text, p.index || 0);
    } else if (p.op !== "press" && p.op !== "scroll") {
      throw new Error("give one of ref, selector or text");
    }
    if (!el && (p.ref || p.selector || p.text)) throw new Error(`target not found (${p.ref ? "ref " + p.ref : p.selector ? "selector " + p.selector : 'text "' + p.text + '"'}): call snapshot to see what is on the page now`);
    return el;
  }

  const mouse = (el, type, x, y, button = 0) =>
    el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, composed: true, view: window, button, clientX: x, clientY: y }));
  const center = (el) => { const r = el.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };

  function click(p) {
    const el = resolve(p);
    if (el.disabled) throw new Error("element is disabled");
    el.scrollIntoView({ block: "center", inline: "nearest" });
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
    const mods = { ctrlKey: parts.includes("Control"), shiftKey: parts.includes("Shift"), altKey: parts.includes("Alt"), metaKey: parts.includes("Meta") };
    const init = Object.assign({ key, code: key.length === 1 ? "Key" + key.toUpperCase() : key, keyCode: KEYS[key] || key.toUpperCase().charCodeAt(0), bubbles: true, cancelable: true, composed: true }, mods);
    el = el || document.activeElement || document.body;
    let notCanceled = el.dispatchEvent(new KeyboardEvent("keydown", init));
    if (key.length === 1 || key === "Enter") el.dispatchEvent(new KeyboardEvent("keypress", init));
    el.dispatchEvent(new KeyboardEvent("keyup", init));
    if (key === "Enter" && notCanceled && el.form) el.form.requestSubmit(); // synthetic Enter does not submit natively
    return notCanceled;
  }

  function type(p) {
    const el = resolve(p);
    el.scrollIntoView({ block: "center" });
    el.focus();
    const isField = el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement;
    if (!isField && !el.isContentEditable) throw new Error("target is not a text field");
    if (!p.append) selectAll(el);
    else if (isField) el.setSelectionRange(el.value.length, el.value.length);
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

  function scroll(p) {
    const el = p.ref || p.selector || p.text ? resolve(p) : null;
    const box = el || document.scrollingElement;
    const step = p.amount ?? Math.round(innerHeight * 0.8);
    const top = { up: box.scrollTop - step, down: box.scrollTop + step, top: 0, bottom: box.scrollHeight }[p.direction];
    box.scrollTo({ top, behavior: "instant" });
    return { scrollTop: Math.round(box.scrollTop), scrollHeight: box.scrollHeight };
  }

  function hover(p) {
    const el = resolve(p);
    el.scrollIntoView({ block: "center", inline: "nearest" });
    const [x, y] = center(el);
    for (const t of ["pointerover", "mouseover", "pointerenter", "mouseenter", "pointermove", "mousemove"]) mouse(el, t, x, y);
    return { hovered: describe(el, p.ref || "-") };
  }

  // HTML5 drag and drop with a DataTransfer. Libraries that listen to raw mouse events need real input instead.
  function drag(p) {
    const src = resolve(p);
    const dst = resolve({ op: "drag", ref: p.toRef, selector: p.toSelector, text: p.toText, index: p.toIndex });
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
  function focus(p) {
    if (!(p.ref || p.selector || p.text)) return {};
    const el = resolve(p);
    el.scrollIntoView({ block: "center", inline: "nearest" });
    el.focus();
    if (p.select) selectAll(el);
    else if (p.end && (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)) el.setSelectionRange(el.value.length, el.value.length);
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

  const OPS = {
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

  // Reply through sendResponse so this works in Firefox and Chromium (Chrome cannot answer with a returned promise).
  (globalThis.browser || globalThis.chrome).runtime.onMessage.addListener((m, _sender, send) => {
    if (!m || !OPS[m.op]) return false;
    Promise.resolve().then(() => OPS[m.op](m)).then((r) => send({ ok: true, result: r }), (e) => send({ ok: false, error: e.message }));
    return true;
  });
})();
