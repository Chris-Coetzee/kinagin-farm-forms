'use strict';
/**
 * Phone setup QR tests.
 * Serves the local app and a mock /exec only. NEVER talks to the live Apps Script URL.
 *
 * Run: node tests/setup-qr.test.js
 * Needs Playwright (PLAYWRIGHT_PATH or /workspace/kff-work/node_modules/playwright).
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const OUT_DIR = process.env.SETUP_QR_OUT || '/workspace/report-test';
const LIVE_HOST = 'script.google.com';
const FAKE_KEY = 'TEST-FARM-KEY-NOT-REAL';
const FAKE_URL_PATH = '/exec';

const playwrightPath = process.env.PLAYWRIGHT_PATH || '/workspace/kff-work/node_modules/playwright';
const { chromium } = require(playwrightPath);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json'
};

let failures = 0;
function check(name, cond, extra) {
  const ok = !!cond;
  console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra !== undefined ? '  -> ' + extra : ''));
  if (!ok) failures++;
}

function loadVendor() {
  const ctx = {
    URL: URL,
    URLSearchParams: URLSearchParams,
    requestAnimationFrame: function (fn) { return setTimeout(fn, 16); },
    cancelAnimationFrame: function (id) { clearTimeout(id); }
  };
  ctx.window = ctx;
  ctx.self = ctx;
  ctx.document = { createElement: function () { return {}; } };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'vendor/jsQR.js'), 'utf8'), ctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'vendor/qrcode-generator.js'), 'utf8'), ctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'qr-scan.js'), 'utf8'), ctx);
  return ctx;
}

function unitTests() {
  const ctx = loadVendor();
  const api = ctx.KinaginQr;
  check('KinaginQr.parseSetupLink exported', typeof api.parseSetupLink === 'function');
  check('KinaginQr.decodeQrImageData exported', typeof api.decodeQrImageData === 'function');
  check('KinaginQr.startQrScanner exported', typeof api.startQrScanner === 'function');

  const full = 'https://example.test/kinagin-farm-forms/index.html#setup?key=' + encodeURIComponent(FAKE_KEY);
  const parsed = api.parseSetupLink(full);
  check('parses #setup?key= from a full URL', parsed && parsed.key === FAKE_KEY && parsed.url === '');

  const withUrl = full + '&url=' + encodeURIComponent('http://127.0.0.1:9/exec');
  const parsed2 = api.parseSetupLink(withUrl);
  check('parses optional url param', parsed2 && parsed2.key === FAKE_KEY && parsed2.url === 'http://127.0.0.1:9/exec');

  check('accepts a bare hash', api.parseSetupLink('#setup?key=ABC').key === 'ABC');
  check('accepts setup?key= without a hash', api.parseSetupLink('setup?key=ABC').key === 'ABC');
  check('rejects a missing key', api.parseSetupLink('#setup?url=http://example.test') === null);
  check('rejects a random URL', api.parseSetupLink('https://example.test/other') === null);
  check('rejects empty text', api.parseSetupLink('') === null);
}

function send(res, status, body, headers) {
  res.writeHead(status, Object.assign({ 'Cache-Control': 'no-store' }, headers || {}));
  res.end(body);
}

function startMock() {
  const hits = { users: 0, employees: 0, posts: 0, live: [] };
  const acceptedKey = FAKE_KEY;
  const server = http.createServer((req, res) => {
    const host = String(req.headers.host || '');
    if (host.includes(LIVE_HOST) || (req.url || '').includes(LIVE_HOST)) {
      hits.live.push(req.url);
      return send(res, 403, 'refusing live Apps Script host');
    }
    const url = new URL(req.url, 'http://127.0.0.1');
    if (url.pathname === '/exec' || url.pathname === '/macros/s/mock/exec') {
      const token = url.searchParams.get('token') || '';
      const action = url.searchParams.get('action') || '';
      const callback = url.searchParams.get('callback') || '';
      let result;
      if (req.method === 'POST') {
        hits.posts += 1;
        let body = '';
        req.on('data', (d) => { body += d; });
        req.on('end', () => {
          let recToken = '';
          try { recToken = JSON.parse(body).token || ''; } catch (e) {}
          const ok = recToken === acceptedKey || token === acceptedKey;
          const out = ok
            ? { status: 'ok', message: 'saved', version: 5 }
            : { status: 'error', code: recToken || token ? 'key' : 'nokey', message: 'Sync key missing or wrong' };
          send(res, 200, JSON.stringify(out), { 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*' });
        });
        return;
      }
      if (token !== acceptedKey && action) {
        result = { status: 'error', code: token ? 'key' : 'nokey', message: 'Sync key missing or wrong' };
      } else if (action === 'users') {
        hits.users += 1;
        result = { status: 'ok', salt: 'testsalt', users: [{ name: 'Chris Coetzee', role: 'admin', hash: 'abc' }] };
      } else if (action === 'employees') {
        hits.employees += 1;
        result = { status: 'ok', employees: ['Chris Coetzee', 'Wayne Taylor'] };
      } else if (url.searchParams.get('ping') === '1') {
        result = { status: 'ok', version: 5, tokenRequired: true, tokenConfigured: true };
      } else {
        result = { status: 'ok', message: 'Kinagin Farm Forms mock endpoint', version: 5 };
      }
      const text = JSON.stringify(result);
      if (callback && /^[A-Za-z0-9_]+$/.test(callback)) {
        return send(res, 200, callback + '(' + text + ');', { 'Content-Type': 'application/javascript; charset=utf-8' });
      }
      return send(res, 200, text, { 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*' });
    }
    if (url.pathname === '/config.json') {
      const addr = server.address();
      const cfg = { SYNC_URL: 'http://127.0.0.1:' + addr.port + '/exec' };
      return send(res, 200, JSON.stringify(cfg), { 'Content-Type': 'application/json' });
    }
    let raw = decodeURIComponent(url.pathname);
    if (raw === '/') raw = '/index.html';
    const file = path.join(ROOT, raw);
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      return send(res, 404, 'not found');
    }
    return send(res, 200, fs.readFileSync(file), { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port;
      resolve({ server, port, hits, origin: 'http://127.0.0.1:' + port });
    });
  });
}

async function withPage(browser, origin, fn, seed) {
  const ctx = await browser.newContext({
    viewport: { width: 400, height: 860 },
    permissions: ['camera']
  });
  const live = [];
  await ctx.route('**/*', (route) => {
    const u = route.request().url();
    if (u.includes(LIVE_HOST)) {
      live.push(u);
      return route.abort();
    }
    return route.continue();
  });
  if (seed) {
    await ctx.addInitScript((values) => {
      Object.keys(values).forEach((k) => localStorage.setItem(k, values[k]));
    }, seed);
  }
  const page = await ctx.newPage();
  const dialogs = [];
  page.on('dialog', async (d) => {
    dialogs.push(d.message());
    await d.accept();
  });
  page.on('pageerror', (e) => { console.log('PAGEERROR', e.message); failures++; });
  try {
    return await fn({ page, ctx, dialogs, live });
  } finally {
    check('no request reached the live Apps Script host', live.length === 0, live.join(' | '));
    await ctx.close();
  }
}

async function main() {
  unitTests();

  const mock = await startMock();
  const execUrl = mock.origin + FAKE_URL_PATH;
  const browser = await chromium.launch({
    headless: true,
    ...(require('fs').existsSync('/usr/bin/google-chrome') ? { executablePath: '/usr/bin/google-chrome' } : {}),
    args: ['--no-sandbox', '--use-fake-ui-for-media-stream']
  });

  try {
    // ---- Hash setup saves the key and clears the hash ----
    await withPage(browser, mock.origin, async ({ page, dialogs }) => {
      const setupHref = mock.origin + '/index.html#setup?key=' + encodeURIComponent(FAKE_KEY) + '&url=' + encodeURIComponent(execUrl);
      await page.goto(setupHref, { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => !location.hash || location.hash === '#');
      const state = await page.evaluate(() => ({
        hash: location.hash,
        href: location.href,
        token: localStorage.getItem('kinaginSyncToken'),
        url: localStorage.getItem('kinaginSyncUrl')
      }));
      check('hash is stripped after setup', state.hash === '' || state.hash === '#', state.hash);
      check('setup URL no longer contains the key', !/TEST-FARM-KEY-NOT-REAL/.test(state.href), state.href);
      check('hash setup saved the fake key', state.token === FAKE_KEY);
      check('hash setup saved the optional mock URL', state.url === execUrl);
      await page.waitForTimeout(400);
      check('confirm alert says Sync key saved on this phone', dialogs.some((m) => m === 'Sync key saved on this phone'), dialogs.join(' | '));

      // Wait for the mock users fetch with the key, which should clear the banner.
      await page.waitForFunction(() => !localStorage.getItem('kinaginKeyProblem'), { timeout: 8000 }).catch(() => {});
      const after = await page.evaluate(() => ({
        problem: localStorage.getItem('kinaginKeyProblem'),
        banner: document.getElementById('syncBanner').style.display,
        bannerText: document.getElementById('syncBanner').textContent,
        field: document.getElementById('syncToken').value
      }));
      check('key-problem flag cleared once the mock server accepts the key', !after.problem, after.problem);
      check('key-problem banner is hidden after the key is accepted', after.banner === 'none' || !/Sync key missing/.test(after.bannerText), after.banner + ' ' + after.bannerText);
      check('Cloud Sync Settings field was filled with the saved key', after.field === FAKE_KEY);
    }, {
      kinaginKeyProblem: 'Sync key missing or wrong',
      kinaginSyncUrl: execUrl
    });

    check('mock users endpoint was called after setup', mock.hits.users > 0, String(mock.hits.users));
    check('mock employees endpoint was called after setup', mock.hits.employees > 0, String(mock.hits.employees));

    // ---- Generator QR decodes back to the right URL ----
    const decodedFromGenerator = await withPage(browser, mock.origin, async ({ page }) => {
      await page.goto(mock.origin + '/setup-qr.html', { waitUntil: 'domcontentloaded' });
      await page.fill('#setupKey', FAKE_KEY);
      await page.check('#includeUrl');
      await page.fill('#setupUrl', 'http://example.invalid/exec');
      await page.click('#makeBtn');
      await page.waitForSelector('#preview.show');
      await page.addScriptTag({ path: path.join(ROOT, 'vendor/jsQR.js') });
      await page.addScriptTag({ path: path.join(ROOT, 'qr-scan.js') });
      const result = await page.evaluate(() => {
        const canvas = document.getElementById('qrCanvas');
        const ctx = canvas.getContext('2d');
        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const text = KinaginQr.decodeQrImageData(imageData);
        const expected = window.KinaginSetupQr.getLastUrl();
        return { text: text, expected: expected, parsed: KinaginQr.parseSetupLink(text) };
      });
      const expectedUrl = mock.origin + '/index.html#setup?key=' + encodeURIComponent(FAKE_KEY) + '&url=' + encodeURIComponent('http://example.invalid/exec');
      check('generator last URL matches the expected setup URL', result.expected === expectedUrl, result.expected);
      check('generated QR decodes back to that same URL', result.text === expectedUrl, result.text);
      check('decoded setup key is the fake key', result.parsed && result.parsed.key === FAKE_KEY);
      check('decoded setup URL is the fake exec address', result.parsed && result.parsed.url === 'http://example.invalid/exec');

      // Printable A4 sample. Show the print sheet and screenshot at A4 portrait.
      await page.addStyleTag({ content: `
        @media screen {
          header, .screen-only { display: none !important; }
          body { background: white; }
          .sheet { display: block; color: #111; max-width: 794px; margin: 0 auto; padding: 40px 50px; }
          .sheet h1 { font-size: 28px; text-align: center; color: #2d6a4f; margin-bottom: 18px; }
          .sheet .qr-wrap { text-align: center; margin: 16px 0 24px; }
          .sheet canvas { width: 360px; height: 360px; }
          .sheet ol { font-size: 16px; line-height: 1.45; margin: 0 20px 16px; }
          .sheet li { margin-bottom: 8px; }
          .sheet h2 { font-size: 18px; color: #2d6a4f; margin: 16px 20px 8px; }
          .sheet .warn { margin: 18px 20px 0; font-size: 14px; }
        }
      `});
      fs.mkdirSync(OUT_DIR, { recursive: true });
      const sample = path.join(OUT_DIR, 'setup-qr-sample.png');
      await page.setViewportSize({ width: 794, height: 1123 });
      await page.screenshot({ path: sample, fullPage: true });
      check('wrote printable sheet screenshot', fs.existsSync(sample) && fs.statSync(sample).size > 10000, sample);
      return result;
    });

    // ---- Scanner decode path against a test image (direct + fake camera) ----
    await withPage(browser, mock.origin, async ({ page, dialogs }) => {
      await page.goto(mock.origin + '/index.html', { waitUntil: 'domcontentloaded' });
      await page.addScriptTag({ path: path.join(ROOT, 'vendor/qrcode-generator.js') });
      const decodeResult = await page.evaluate((payload) => {
        const qr = qrcode(0, 'Q');
        qr.addData(payload);
        qr.make();
        const count = qr.getModuleCount();
        const scale = 8;
        const margin = 4;
        const drawn = (count + margin * 2) * scale;
        const canvas = document.createElement('canvas');
        canvas.width = drawn;
        canvas.height = drawn;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, drawn, drawn);
        ctx.fillStyle = '#000000';
        for (let r = 0; r < count; r++) {
          for (let c = 0; c < count; c++) {
            if (qr.isDark(r, c)) ctx.fillRect((c + margin) * scale, (r + margin) * scale, scale, scale);
          }
        }
        const imageData = ctx.getImageData(0, 0, drawn, drawn);
        const text = KinaginQr.decodeQrImageData(imageData);
        return { text: text, parsed: KinaginQr.parseSetupLink(text), dataUrl: canvas.toDataURL('image/png') };
      }, mock.origin + '/index.html#setup?key=' + encodeURIComponent(FAKE_KEY) + '&url=' + encodeURIComponent(execUrl));

      check('direct decode of a generated test image returns the setup URL', /#setup\?key=/.test(decodeResult.text || ''), decodeResult.text);
      check('direct decode yields the fake key', decodeResult.parsed && decodeResult.parsed.key === FAKE_KEY);

      // Fake camera: play the QR image as a video stream into startQrScanner.
      const cameraResult = await page.evaluate(async (dataUrl) => {
        const img = await new Promise((resolve, reject) => {
          const i = new Image();
          i.onload = () => resolve(i);
          i.onerror = reject;
          i.src = dataUrl;
        });
        const canvas = document.createElement('canvas');
        canvas.width = img.width;
        canvas.height = img.height;
        const ctx = canvas.getContext('2d');
        function paint() {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(img, 0, 0);
        }
        paint();
        if (typeof canvas.captureStream !== 'function') return { method: 'direct-only', reason: 'no captureStream' };
        const stream = canvas.captureStream(8);
        const pulse = setInterval(paint, 80);
        const original = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
        navigator.mediaDevices.getUserMedia = async () => stream;
        let seen = null;
        const handle = await KinaginQr.startQrScanner({
          video: document.getElementById('qrVideo'),
          autoStop: true,
          onCode: function (text) {
            const parsed = KinaginQr.parseSetupLink(text);
            if (!parsed) return false;
            seen = { text: text, parsed: parsed };
            return true;
          }
        });
        const start = Date.now();
        while (!seen && Date.now() - start < 6000) {
          await new Promise((r) => setTimeout(r, 100));
        }
        if (handle && handle.stop) handle.stop();
        clearInterval(pulse);
        navigator.mediaDevices.getUserMedia = original;
        stream.getTracks().forEach((t) => t.stop());
        return { method: 'fake-camera', seen: seen };
      }, decodeResult.dataUrl);

      if (cameraResult.method === 'direct-only') {
        check('fake camera stream not available; direct decode already verified', true, cameraResult.reason);
      } else {
        check('fake camera scanner reads the setup QR', !!(cameraResult.seen && cameraResult.seen.parsed && cameraResult.seen.parsed.key === FAKE_KEY), JSON.stringify(cameraResult.seen));
      }

      // Apply through the same function the hash path uses, without another alert wait if already applied.
      // Use applySyncSetup on a second key to prove the scanner path stores like settings.
      const applyState = await page.evaluate((key) => {
        window.applySyncSetup({ key: key, url: '' }, { confirm: false });
        return localStorage.getItem('kinaginSyncToken');
      }, 'SCANNER-FAKE-KEY');
      check('applySyncSetup from the scanner path saves the key to the same storage', applyState === 'SCANNER-FAKE-KEY');
    });

    // ---- Service worker lists the new shell files and serves setup-qr.html on navigate ----
    const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
    const cacheNo = Number((/const CACHE = 'kinagin-v(\d+)'/.exec(sw) || [])[1] || 0);
    check('service worker cache bumped (kinagin-v15 or later)', cacheNo >= 15, cacheNo);
    check('service worker precaches setup-qr.html', /setup-qr\.html/.test(sw));
    check('service worker precaches qr-scan.js', /qr-scan\.js/.test(sw));
    check('service worker precaches jsQR', /vendor\/jsQR\.js/.test(sw));
    check('service worker navigations to setup-qr.html stay on that page', /setup-qr\.html/.test(sw) && /shellKeyFor/.test(sw));

    // Repo must never contain the real farm key property value or a committed test that uses the live host as a target.
    const tracked = [
      'index.html', 'setup-qr.html', 'qr-scan.js', 'sw.js', 'README.md', 'config.json', 'tests/setup-qr.test.js'
    ];
    const leaked = [];
    tracked.forEach((rel) => {
      const body = fs.readFileSync(path.join(ROOT, rel), 'utf8');
      if (/KINAGIN_TOKEN\s*=\s*['\"][^'\"]+/.test(body)) leaked.push(rel);
    });
    check('tracked files do not assign a real KINAGIN_TOKEN value', leaked.length === 0, leaked.join(','));
    check('no test request was made to the live host via the mock log', mock.hits.live.length === 0, mock.hits.live.join(' | '));

  } finally {
    await browser.close();
    await new Promise((r) => mock.server.close(r));
  }

  if (failures) {
    console.error('\n' + failures + ' test failure(s)');
    process.exit(1);
  }
  console.log('\nAll setup QR tests passed');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
