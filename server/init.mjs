// Creates the secret token and ready-to-load copies of the extension. Never prints the token.
import { ensureToken, installExtension, defaultExtensionDir, defaultChromiumDir } from "./provision.mjs";

const port = Number(process.env.BROWSER_MCP_PORT) || 8787;
const { token, file } = ensureToken();
const ff = installExtension({ dest: defaultExtensionDir(), port, token, family: "firefox" });
const cr = installExtension({ dest: defaultChromiumDir(), port, token, family: "chromium" });
console.log(`token file: ${file} (value not printed)
Firefox / LibreWolf / Zen:  load ${ff}/manifest.json
  in about:debugging#/runtime/this-firefox -> Load Temporary Add-on
Chrome / Edge / Brave / Opera / Vivaldi:  load the folder ${cr}
  in chrome://extensions (or edge://extensions) with Developer mode on -> Load unpacked`);
