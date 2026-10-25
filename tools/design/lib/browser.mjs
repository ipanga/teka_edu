// Locates the bundled Playwright runtime and an existing local Chromium-family
// browser. Nothing is downloaded or installed: if no browser is found, callers
// must report the limitation instead of claiming visual results.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const RUNTIME_MODULES = process.env.TEKA_NODE_MODULES ||
  '/Users/Apple/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules';

export function loadPlaywright() {
  const require = createRequire(path.join(RUNTIME_MODULES, 'noop.js'));
  return require('playwright');
}

function playwrightCacheCandidates() {
  const root = path.join(os.homedir(), 'Library', 'Caches', 'ms-playwright');
  const out = [];
  let dirs = [];
  try { dirs = fs.readdirSync(root); } catch { return out; }
  for (const d of dirs.sort().reverse()) {
    if (!/^chromium/.test(d)) continue;
    for (const rel of [
      'chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
      'chrome-mac/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
      'chrome-mac/Chromium.app/Contents/MacOS/Chromium',
      'chrome-headless-shell-mac-arm64/chrome-headless-shell',
      'chrome-mac-arm64/chrome-headless-shell',
    ]) out.push(path.join(root, d, rel));
  }
  return out;
}

export function findBrowserExecutable() {
  const candidates = [
    process.env.TEKA_BROWSER,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
    ...playwrightCacheCandidates(),
  ].filter(Boolean);
  return candidates.find((p) => { try { return fs.statSync(p).isFile(); } catch { return false; } }) || null;
}

export async function launch() {
  const { chromium } = loadPlaywright();
  const executablePath = findBrowserExecutable();
  try {
    const browser = await chromium.launch(executablePath ? { executablePath } : {});
    return { browser, executablePath: executablePath || 'playwright-managed', version: browser.version() };
  } catch (err) {
    throw new Error(`No usable local browser (${executablePath || 'none found'}): ${err.message.split('\n')[0]}`);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  launch().then(async ({ browser, executablePath, version }) => {
    console.log(JSON.stringify({ executablePath, version }));
    await browser.close();
  }).catch((e) => { console.error(e.message); process.exit(1); });
}
