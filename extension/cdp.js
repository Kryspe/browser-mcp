/* Chromium only: real (isTrusted) input and CSP-proof eval through the debugger protocol (chrome.debugger).
   While attached, Chromium shows its "is debugging this browser" bar. We attach per action and detach after 4 s idle.
   Works the same on Windows, macOS and Linux and needs no OS tools. Browser UI (address bar, menus) is out of reach. */
"use strict";

const attached = new Map(); // tabId -> { ready: attach promise, busy: calls in flight, timer: idle detach }

async function cdp(tabId, method, params) {
  const target = { tabId };
  let a = attached.get(tabId);
  if (!a) { // the entry exists before the attach finishes, so two calls at once do not both attach
    a = { busy: 0, timer: null, ready: null };
    a.ready = (async () => {
      try {
        await B.debugger.attach(target, "1.3");
      } catch (e) {
        throw new Error(/already attached/i.test(e.message) ? "another debugger (for example DevTools) is attached to this tab: close it and retry" : "cannot attach the debugger to this page: " + e.message);
      }
      await B.debugger.sendCommand(target, "Emulation.setFocusEmulationEnabled", { enabled: true }).catch(() => {}); // page counts as focused even if the window is not
    })();
    attached.set(tabId, a);
    a.ready.catch(() => { if (attached.get(tabId) === a) attached.delete(tabId); });
  }
  await a.ready;
  a.busy++;
  clearTimeout(a.timer);
  try {
    return await B.debugger.sendCommand(target, method, params);
  } finally {
    // the idle timer starts only when no call is running, so a slow evaluation is never detached mid-flight
    if (--a.busy === 0) a.timer = setTimeout(() => { if (attached.get(tabId) === a) attached.delete(tabId); B.debugger.detach({ tabId }).catch(() => {}); }, 4000);
  }
}
B.debugger.onDetach.addListener((src) => { clearTimeout(attached.get(src.tabId)?.timer); attached.delete(src.tabId); });

async function cdpEval(tabId, code) {
  const r = await cdp(tabId, "Runtime.evaluate", { expression: code, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error("eval failed: " + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
  return r.result.value === undefined ? "undefined" : r.result.value;
}

const VK = { Enter: 13, Escape: 27, Tab: 9, Backspace: 8, Delete: 46, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, Home: 36, End: 35, PageUp: 33, PageDown: 34, Space: 32 };
const EDIT = { a: "selectAll", c: "copy", x: "cut", v: "paste", z: "undo" }; // Ctrl+key shortcuts need an editing command over CDP

async function cdpKey(tabId, spec) {
  const parts = spec.split("+");
  let key = parts.pop() || "+";
  if (key === " ") key = "Space";
  const mods = (parts.includes("Alt") ? 1 : 0) | (/Control|Ctrl/.test(parts.join()) ? 2 : 0) | (parts.includes("Meta") ? 4 : 0) | (parts.includes("Shift") ? 8 : 0);
  const named = key in VK;
  if (!named && key.length !== 1) throw new Error(`unknown key "${key}": use a single character or one of ${Object.keys(VK).join(", ")}`);
  const ch = named ? (key === "Space" ? " " : key) : mods & 8 ? key.toUpperCase() : key;
  const vk = named ? VK[key] : key.toUpperCase().charCodeAt(0);
  const code = named ? key : /[a-z]/i.test(key) ? "Key" + key.toUpperCase() : /\d/.test(key) ? "Digit" + key : "";
  const text = key === "Enter" ? "\r" : key === "Tab" ? "\t" : ch;
  const typed = (key.length === 1 || key === "Enter" || key === "Tab" || key === "Space") && !(mods & 7); // Ctrl/Alt/Meta combos produce no text
  const base = { key: named && key !== "Space" ? key : ch, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, modifiers: mods };
  const commands = mods & 2 && EDIT[key.toLowerCase()] ? [EDIT[key.toLowerCase()]] : undefined;
  await cdp(tabId, "Input.dispatchKeyEvent", { ...base, type: typed ? "keyDown" : "rawKeyDown", text: typed ? text : undefined, unmodifiedText: typed ? text : undefined, commands });
  await cdp(tabId, "Input.dispatchKeyEvent", { ...base, type: "keyUp" });
}

async function cdpClick(tabId, x, y, button, count) {
  await cdp(tabId, "Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
  await cdp(tabId, "Input.dispatchMouseEvent", { type: "mousePressed", x, y, button, clickCount: count });
  await cdp(tabId, "Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button, clickCount: count });
}

// One entry point for the four trusted_* tools (kind: type, click, key, text).
H.trusted = async (p) => {
  const t = await resolveTab(p.tabId);
  const id = t.id;
  const targeted = !!(p.ref || p.selector || p.locText);
  const find = (extra) => ask(id, { op: "focus", ref: p.ref, selector: p.selector, text: p.locText, index: p.index, ...extra });
  const tab = () => H.tabinfo({ tabId: id });

  if (p.kind === "type") {
    const field = !!(p.ref || p.selector);
    if (field) {
      const info = await find({ select: !p.append, end: !!p.append });
      if (!info.focused) throw new Error(`<${info.tag}> is not a text field and cannot take keyboard focus: pick an input, textarea or editable element`);
    }
    await cdp(id, "Input.insertText", { text: p.text });
    if (p.submit) await cdpKey(id, "Enter");
    else if (field) {
      await sleep(100);
      const after = await find({});
      if (after.value !== undefined && !after.value.includes(p.text)) throw new Error("text was sent but the field does not contain it");
    }
    return { typed: p.text.length + " chars", tab: await tab() };
  }
  if (p.kind === "click") {
    if (!targeted) throw new Error("give ref, selector or text");
    const info = await find({});
    await cdpClick(id, info.center.x, info.center.y, "left", p.double ? 2 : 1);
    await sleep(200); // let a navigation start; tab() then waits for it to finish
    return { clicked: info.label || info.tag, via: "real mouse event", tab: await tab() };
  }
  if (p.kind === "key") {
    if (targeted) await find({});
    await cdpKey(id, p.key);
    return { pressed: p.key, tab: await tab() };
  }
  if (p.kind === "text") {
    await cdp(id, "Input.insertText", { text: p.text });
    return { typed: p.text.length + " chars", tab: await tab() };
  }
  throw new Error("unknown trusted kind " + p.kind);
};
