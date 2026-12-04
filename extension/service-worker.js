/* Chromium (MV3) entry point: a classic service worker that loads the shared background code plus the debugger-based input.
   A service worker is stopped when idle. The server pings every 20 s, which keeps it alive while a session runs, and an alarm
   wakes it so it reconnects when a session starts later. */
importScripts("config.js", "urlguard.js", "background.js", "cdp.js");

chrome.alarms.create("bmcp-reconnect", { periodInMinutes: 0.5 });
chrome.alarms.onAlarm.addListener(() => start());
chrome.runtime.onStartup.addListener(() => start());
chrome.runtime.onInstalled.addListener(() => start());
