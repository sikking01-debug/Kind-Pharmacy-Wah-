/**
 * Minimal Chrome DevTools Protocol harness (no npm dependencies).
 * Used by the QA scripts to load the suite's file:// pages, evaluate JS in
 * them, measure layout and capture screenshots.
 */
import { spawn } from 'node:child_process';
import { mkdirSync, rmSync, existsSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';

const CHROME_CANDIDATES = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
];

export function findChrome() {
  for (const p of CHROME_CANDIDATES) if (existsSync(p)) return p;
  throw new Error('No Chrome/Edge executable found');
}

class CDP {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    this.listeners = new Map();
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id) {
        const p = this.pending.get(msg.id);
        if (p) {
          this.pending.delete(msg.id);
          msg.error ? p.reject(new Error(msg.error.message)) : p.resolve(msg.result);
        }
      } else if (msg.method) {
        for (const fn of this.listeners.get(msg.method) || []) fn(msg.params);
      }
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  on(method, fn) {
    if (!this.listeners.has(method)) this.listeners.set(method, []);
    this.listeners.get(method).push(fn);
  }
  once(method, timeoutMs = 20000) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`timeout waiting ${method}`)), timeoutMs);
      const fn = (params) => {
        clearTimeout(timer);
        const arr = this.listeners.get(method) || [];
        arr.splice(arr.indexOf(fn), 1);
        resolve(params);
      };
      this.on(method, fn);
    });
  }
}

/**
 * Attach to a browser that is already listening on `port`.
 * The test browser is started once outside the sandbox (Chrome needs named
 * pipes for its own IPC); everything here only needs localhost TCP.
 */
export async function connectBrowser(port = 9333) {
  for (let i = 0; i < 40; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/version`);
      if (res.ok) {
        const version = await res.json();
        return { port, version, close: async () => {} };
      }
    } catch { /* retry */ }
    await sleep(250);
  }
  throw new Error(`No debug browser on port ${port}. Start it with tools/start-browser.ps1`);
}

export async function launchChrome({ port = 9333, userDataDir } = {}) {
  const profile = userDataDir || `${process.cwd()}\\.tmp\\chrome-profile-${port}`;
  rmSync(profile, { recursive: true, force: true });
  mkdirSync(profile, { recursive: true });
  const exe = findChrome();
  const proc = spawn(exe, [
    '--headless=new',
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profile}`,
    '--remote-allow-origins=*',
    '--allow-file-access-from-files',
    '--disable-gpu',
    '--hide-scrollbars',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--disable-background-networking',
    '--window-size=1440,1000',
    'about:blank'
  ], { stdio: 'ignore' });

  let version = null;
  for (let i = 0; i < 80; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/version`);
      if (res.ok) { version = await res.json(); break; }
    } catch { /* not up yet */ }
    await sleep(150);
  }
  if (!version) { proc.kill(); throw new Error('Chrome did not expose the debugging port'); }
  return { proc, port, version, close: () => { try { proc.kill(); } catch {} } };
}

export async function openPage(port, url, { width = 1440, height = 950, blockUrls = [], downloadPath = null } = {}) {
  const res = await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent(url)}`, { method: 'PUT' });
  const target = await res.json();
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });
  const cdp = new CDP(ws);
  const consoleErrors = [];
  const pageErrors = [];

  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Log.enable');
  cdp.on('Runtime.consoleAPICalled', (p) => {
    if (p.type === 'error') consoleErrors.push(p.args.map(a => a.value ?? a.description ?? '').join(' '));
  });
  cdp.on('Runtime.exceptionThrown', (p) => {
    pageErrors.push(p.exceptionDetails?.exception?.description || p.exceptionDetails?.text || 'exception');
  });
  cdp.on('Log.entryAdded', (p) => {
    if (p.entry?.level === 'error') consoleErrors.push(p.entry.text || '');
  });

  if (blockUrls.length) {
    await cdp.send('Network.enable');
    await cdp.send('Network.setBlockedURLs', { urls: blockUrls });
  }
  if (downloadPath) {
    try {
      await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath, eventsEnabled: true });
    } catch (e) {
      await cdp.send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath });
    }
  }

  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width, height, deviceScaleFactor: 2, mobile: width < 600
  });
  await cdp.send('Page.navigate', { url });
  await cdp.once('Page.loadEventFired', 30000).catch(() => {});
  await sleep(1200);

  const api = {
    cdp,
    consoleErrors,
    pageErrors,
    async eval(expression) {
      const r = await cdp.send('Runtime.evaluate', {
        expression, awaitPromise: true, returnByValue: true, allowUnsafeEvalBlockedByCSP: false
      });
      if (r.exceptionDetails) {
        throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text || 'eval failed');
      }
      return r.result?.value;
    },
    async setViewport(w, h = height, mobile = w < 600) {
      await cdp.send('Emulation.setDeviceMetricsOverride', {
        width: w, height: h, deviceScaleFactor: 1, mobile
      });
      await sleep(350);
    },
    async screenshot(path) {
      const r = await cdp.send('Page.captureScreenshot', { format: 'png' });
      const { writeFileSync } = await import('node:fs');
      writeFileSync(path, Buffer.from(r.data, 'base64'));
    },
    async reload() {
      await cdp.send('Page.reload', { ignoreCache: true });
      await cdp.once('Page.loadEventFired', 30000).catch(() => {});
      await sleep(1000);
    },
    async close() {
      try { ws.close(); } catch {}
      try { await fetch(`http://127.0.0.1:${port}/json/close/${target.id}`); } catch {}
    }
  };
  return api;
}

export { sleep };
