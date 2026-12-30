'use strict';
/**
 * Insect report and printing in a real browser, using GoogleAppsScript.js with an
 * in-memory Sheet. All external requests are blocked; never contacts the live script.
 * Run: node tests/insect-report-form.test.js
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const os = require('os');

const ROOT = process.env.REPORT_ROOT ? path.resolve(process.env.REPORT_ROOT) : path.resolve(__dirname, '..');
const OUT = process.env.INSECT_REPORT_OUT || '/workspace/insect-report-preview';
const candidates = [process.env.PLAYWRIGHT_PATH, '/usr/local/lib/pnpm/5/.pnpm/playwright@1.63.0-alpha-2026-08-31/node_modules/playwright', '/workspace/kff-work/node_modules/playwright'].filter(Boolean);
let pw = null;
for (const c of candidates) { try { pw = require(c); break; } catch (e) { /* next */ } }
if (!pw) { console.log('FAIL Playwright not found'); process.exit(1); }
fs.mkdirSync(OUT, { recursive: true });

let failures = 0;
function check(name, ok, extra) {
  console.log((ok ? 'PASS ' : 'FAIL ') + name + (ok ? '' : '  <-- ' + String(JSON.stringify(extra)).slice(0, 700)));
  if (!ok) failures++;
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png' };

const now = new Date();
function ymd(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
const today = ymd(now);
const old = new Date(now.getFullYear(), now.getMonth() - 2, 10);
const oldDay = ymd(old);

function makeSheet() {
  return {
    rows: [],
    getLastRow() { return this.rows.length; },
    getLastColumn() { return this.rows.reduce((m, r) => Math.max(m, r.length), 0); },
    appendRow(r) { this.rows.push(r.slice()); },
    setFrozenRows() {},
    getDataRange() { return this.getRange(1, 1, this.getLastRow(), this.getLastColumn()); },
    getRange(a, b, c, d) {
      const s = this, r0 = a - 1, c0 = b - 1, nr = c || 1, nc = d || 1;
      const range = {
        getValues() {
          if (s.name === 'Insect Reports') reads.push({ row: a, col: b, rows: nr, cols: nc });
          return Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => {
            const v = (s.rows[r0 + i] || [])[c0 + j];
            return v === undefined ? '' : v;
          }));
        },
        setValues(vals) { vals.forEach((row, i) => { s.rows[r0 + i] = s.rows[r0 + i] || []; row.forEach((v, j) => { s.rows[r0 + i][c0 + j] = v; }); }); return range; },
        setFontWeight() { return range; },
        createTextFinder() { const f = { matchCase: () => f, matchEntireCell: () => f, findNext() { return null; } }; return f; }
      };
      return range;
    }
  };
}
let reads = [];
const sheets = {};
const ss = {
  getSheetByName: n => sheets[n] || null,
  insertSheet: n => { sheets[n] = makeSheet(); sheets[n].name = n; return sheets[n]; }
};
const sandbox = {
  SpreadsheetApp: { getActiveSpreadsheet: () => ss },
  PropertiesService: { getScriptProperties: () => ({ getProperty: k => k === 'KINAGIN_TOKEN' ? 'test-key' : null }) },
  ContentService: { MimeType: { JSON: 'json', JAVASCRIPT: 'js' }, createTextOutput: t => ({ text: t, setMimeType() { return this; } }) },
  Utilities: { formatDate: d => ymd(d) },
  Session: { getScriptTimeZone: () => 'Australia/Brisbane' }
};
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(ROOT, 'GoogleAppsScript.js'), 'utf8'), sandbox);
function gas(params) { return JSON.parse(sandbox.doGet({ parameter: params }).text); }

let portrait, landscape, large;
const control = { mode: '', imageDelay: 0, requests: [], bytes: 0 };
let port = 0;

function put(type, records) {
  const name = sandbox.SHEET_NAMES[type];
  const sh = ss.insertSheet(name);
  const headers = sandbox.getHeadersForType(type);
  sh.rows.push(headers.slice());
  records.forEach(r => sh.rows.push(headers.map(h => r[h] === undefined ? '' : r[h])));
}
function insect(i, photo, extra) {
  return Object.assign({
    Timestamp: today + 'T08:00:00', Date: today, Block: i % 2 ? 'Mac 1b' : 'Avo 6',
    Crop: i % 2 ? 'Macadamia' : 'Avocado', 'Trap ID': 'T' + i,
    Insects: 'Thrips x 60; Queensland fruit fly x 3', Counts: '60; 3',
    Photo: photo, 'Recorded By': 'Test Worker', 'Completed By': 'Test Worker',
    Notes: i === 1 ? 'Trap needs changing' : '', 'Exotic Pest Suspected': 'No',
    'Reported To Hotline': 'No', 'Record ID': 'KF-INSECT-' + i
  }, extra || {});
}
function seed(records) {
  Object.keys(sheets).forEach(k => delete sheets[k]);
  put('insect', records || [
    insect(1, large || portrait),
    insect(2, landscape),
    insect(3, ''),
    insect(4, 'https://lh3.googleusercontent.com/d/slowPhoto'),
    insect(5, 'data:image/jpeg;base64,AAAA'),
    insect(6, portrait, { Date: oldDay, Timestamp: oldDay + 'T08:00:00' })
  ]);
  put('spray', [{ Date: today, Block: 'Mac 1b', Crop: 'Macadamia', Products: 'Copper spray', 'Record ID': 'KF-SPRAY-1' }]);
  put('fuel', [{ Date: today, Vehicle: 'Test tractor', Signature: portrait, 'Record ID': 'KF-FUEL-1' }]);
  const full = ss.insertSheet('FullRecords');
  full.rows.push(['Timestamp', 'Type', 'Full JSON']);
  const sh = sheets['Insect Reports'];
  sh.rows.slice(1).forEach(r => {
    const obj = {};
    sh.rows[0].forEach((h, i) => { obj[h] = r[i]; });
    const id = obj['Record ID'];
    const d = { type: 'insect', recordId: id, id: id.replace('KF-INSECT-', '') };
    if (obj.Photo) d.photo = obj.Photo.length > 200 ? '[photo stored on the form sheet]' : obj.Photo;
    full.rows.push([obj.Timestamp, 'insect', JSON.stringify(d)]);
  });
  reads = [];
  Object.assign(control, { mode: '', imageDelay: 0, requests: [], bytes: 0, special: false });
}

(async () => {
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://127.0.0.1');
    if (u.pathname === '/exec') {
      if (req.method !== 'GET') { control.requests.push({ method: req.method }); res.writeHead(405); return res.end(); }
      const params = Object.fromEntries(u.searchParams);
      control.requests.push(Object.assign({}, params, { method: 'GET' }));
      const reply = () => {
        let text;
        if (control.special && (params.action === 'faults' || params.action === 'assets')) {
          const data = params.action === 'faults'
            ? { status: 'ok', faults: [{ faultId: 'F1', machine: 'Test tractor', severity: 'Minor', problem: 'Oil leak', reportedDate: today }], fixedIds: [] }
            : { status: 'ok', today, assets: [], schedule: [], settings: {}, readings: [] };
          res.writeHead(200, { 'Content-Type': 'application/javascript' });
          return res.end(params.callback + '(' + JSON.stringify(data) + ')');
        }
        if (control.mode === 'fail-insect' && params.type === 'insect' && !params.action) {
          res.writeHead(500); return res.end('temporary error');
        }
        if (control.mode === 'fail-images' && params.action === 'reportImages') {
          res.writeHead(500); return res.end('temporary error');
        }
        try {
          const p = Object.assign({}, params);
          if (control.mode === 'legacy') delete p.lite;
          text = sandbox.doGet({ parameter: p }).text;
          if (control.mode === 'legacy') text = text.replace(/"version":16/g, '"version":15');
        } catch (e) {
          console.error(e); res.writeHead(500); return res.end('error');
        }
        control.bytes += Buffer.byteLength(text);
        res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
        res.end(text);
      };
      if (params.action === 'reportImages' && control.imageDelay) setTimeout(reply, control.imageDelay);
      else reply();
      return;
    }
    if (u.pathname === '/config.json') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ SYNC_URL: 'http://127.0.0.1:' + port + '/exec' }));
    }
    const f = path.join(ROOT, u.pathname === '/' ? 'index.html' : decodeURIComponent(u.pathname));
    if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(fs.readFileSync(f));
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  port = server.address().port;
  const base = 'http://127.0.0.1:' + port;

  const browser = await pw.chromium.launch({ executablePath: fs.existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : undefined, args: ['--no-sandbox'] });
  const errors = [];
  let externalPhotoDelay = 0;
  let driveFallback = false;

  async function open(kind, browserToUse) {
    const b = browserToUse || browser;
    const iphone = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' };
    const android = { viewport: { width: 412, height: 915 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true,
      userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36' };
    const opts = kind === 'iphone' ? iphone : kind === 'android' ? android : { viewport: { width: 1280, height: 900 } };
    const contextOptions = Object.assign({ serviceWorkers: 'block', timezoneId: 'Australia/Brisbane' }, opts);
    if (browserToUse) delete contextOptions.isMobile;
    const context = await b.newContext(contextOptions);
    await context.route('**/*', async route => {
      const url = route.request().url();
      if (url.startsWith(base + '/')) return route.continue();
      if (url.includes('lh3.googleusercontent.com') || url.includes('drive.google.com')) {
        if (url.includes('slowPhoto')) {
          if (externalPhotoDelay) await sleep(externalPhotoDelay);
          if (driveFallback && url.startsWith('https://lh3.googleusercontent.com')) return route.abort();
          return route.fulfill({ status: 200, contentType: 'image/jpeg', body: Buffer.from(portrait.split(',')[1], 'base64') }).catch(() => {});
        }
      }
      return route.abort();
    });
    await context.addInitScript(() => {
      localStorage.setItem('kinaginSyncToken', 'test-key');
      window.__prints = [];
      window.open = () => null;
      window.print = () => {
        window.__prints.push({
          title: (document.querySelector('#reportArea h2') || {}).textContent || '',
          rows: document.querySelectorAll('#reportArea tbody tr').length,
          images: Array.from(document.querySelectorAll('#reportArea img')).map(i => ({ loaded: i.complete && i.naturalWidth > 0, cls: i.className })),
          deferred: document.querySelectorAll('#reportArea [data-image-ref]').length,
          traps: document.querySelectorAll('#reportArea .trap-sheet').length
        });
      };
    });
    const page = await context.newPage();
    page.on('pageerror', e => errors.push(kind + ': ' + e.message));
    await page.goto(base + '/report.html');
    await page.waitForFunction(() => document.getElementById('syncUrl').value !== '');
    return { context, page };
  }
  async function loaded(page, heading) {
    await page.waitForFunction(h => {
      const title = document.querySelector('#reportArea h2');
      return title && (!h || title.textContent === h);
    }, heading, { timeout: 15000 });
  }
  async function imagesDone(page) {
    await page.waitForFunction(() => document.querySelectorAll('#reportArea [data-image-ref]').length === 0 &&
      Array.from(document.querySelectorAll('#reportArea img')).every(i => i.complete), null, { timeout: 15000 });
  }
  async function print(page) {
    const before = await page.evaluate(() => window.__prints.length);
    await page.click('#printBtn');
    await page.waitForFunction(n => window.__prints.length > n || !!document.getElementById('printNowBtn') ||
      (!document.getElementById('printBtn').disabled && !document.getElementById('printStatus').hidden && !/Preparing|Loading/.test(document.getElementById('printStatus').textContent)), before, { timeout: 20000 });
    if (await page.locator('#printNowBtn').count()) {
      await page.locator('#printNowBtn').click();
    }
    await page.waitForFunction(n => window.__prints.length > n, before, { timeout: 5000 });
    return page.evaluate(() => window.__prints[window.__prints.length - 1]);
  }

  try {
    const gen = await browser.newPage();
    const made = await gen.evaluate(() => {
      function make(w, h, noise) {
        const c = document.createElement('canvas'); c.width = w; c.height = h;
        const x = c.getContext('2d');
        x.fillStyle = '#f4d34e'; x.fillRect(0, 0, w, h);
        x.strokeStyle = '#8a6d15'; x.lineWidth = 8; x.strokeRect(20, 20, w - 40, h - 40);
        x.fillStyle = '#333'; x.font = 'bold 64px Arial'; x.fillText('INSECT TRAP', 70, 120);
        for (let i = 0; i < 90; i++) {
          x.fillStyle = i % 3 ? '#332b20' : '#6b4b22';
          x.beginPath(); x.ellipse(80 + (i * 173) % (w - 160), 180 + (i * 251) % (h - 260), 9, 4, i, 0, Math.PI * 2); x.fill();
        }
        if (noise) {
          const d = x.getImageData(0, 0, w, h);
          let seed = 12345;
          for (let i = 0; i < d.data.length; i += 4) {
            seed = (seed * 1664525 + 1013904223) >>> 0;
            const v = (seed >>> 24) % 70;
            d.data[i] = Math.max(0, d.data[i] - v);
            d.data[i + 1] = Math.max(0, d.data[i + 1] - v);
            d.data[i + 2] = Math.max(0, d.data[i + 2] - v);
          }
          x.putImageData(d, 0, 0);
        }
        return c.toDataURL('image/jpeg', noise ? 0.85 : 0.8);
      }
      return { portrait: make(600, 800, false), landscape: make(800, 600, false), large: make(1024, 1365, true) };
    });
    await gen.close();
    ({ portrait, landscape, large } = made);
    console.log('Large test photo characters:', large.length);

    // ---------- backend contract ----------
    seed();
    check('light report requires sync key', gas({ type: 'insect', lite: '1' }).code === 'key');
    check('photo reads require sync key', gas({ action: 'reportImages', type: 'insect', images: '[]' }).code === 'key');
    reads = [];
    const lite = gas({ type: 'insect', lite: '1', token: 'test-key' });
    const photoCol = sheets['Insect Reports'].rows[0].indexOf('Photo') + 1;
    check('light read returns all six records', lite.status === 'ok' && lite.rows.length === 6, lite.rows && lite.rows.length);
    check('light read returns no embedded image data', !JSON.stringify(lite).includes('data:image/'));
    check('light read skips the insect photo column', !reads.some(r => r.col <= photoCol && r.col + r.cols - 1 >= photoCol && !(r.row === 1 && r.rows === 1)), reads);
    check('record without a photo stays without a photo', lite.rows[2].Photo === '', lite.rows[2].Photo);
    const batch = gas({ action: 'reportImages', type: 'insect', token: 'test-key', images: JSON.stringify(lite.rows.slice(0, 4).map(r => r.Photo).filter(Boolean)) });
    check('separate photo read returns original full image', batch.status === 'ok' && batch.images[0].value === large, batch.status);
    check('legacy full reads remain available', gas({ type: 'insect', token: 'test-key' }).rows[1].Photo === landscape);
    const forbidden = gas({ action: 'reportImages', type: 'insect', token: 'test-key', images: JSON.stringify(['kinagin-image:insect:2:3:KF-INSECT-1']) });
    check('photo endpoint cannot read other columns', forbidden.status === 'error', forbidden);
    const moved = sheets['Insect Reports'].rows.splice(1, 1)[0];
    check('changed sheet row is rejected instead of returning another photo',
      gas({ action: 'reportImages', type: 'insect', token: 'test-key', images: JSON.stringify([lite.rows[0].Photo]) }).status === 'error');
    sheets['Insect Reports'].rows.splice(1, 0, moved);
    check('ICA photo reads still require ICA access', gas({ action: 'reportImages', type: 'growerdec', token: 'test-key', images: '[]' }).status === 'error');

    // ---------- desktop ----------
    seed();
    const desktop = await open('desktop');
    const dp = desktop.page;
    await dp.selectOption('#reportType', 'insect');
    await dp.click('#loadBtn');
    await loaded(dp, 'Insect Reports');
    check('insect report shows this month\'s five records', await dp.locator('#reportArea tbody tr').count() === 5);
    check('only the selected report type is requested', control.requests.filter(r => r.type).every(r => r.type === 'insect'), control.requests.map(r => r.type));
    check('summary does not download photos', !control.requests.some(r => r.action === 'reportImages'));

    await dp.click('[data-show-trap-photos]');
    await imagesDone(dp);
    check('four photo pages for the five current records', await dp.locator('.trap-sheet').count() === 4, await dp.locator('.trap-sheet').count());
    check('corrupt photo becomes a readable message', await dp.locator('.image-unavailable').count() === 1);
    check('record without photo remains in summary', (await dp.locator('#reportArea tbody').innerText()).includes('T3'));

    await dp.fill('#searchFilter', 'Thrips');
    await dp.selectOption('#blockFilter', 'Mac 1b');
    check('block filter narrows insect records', await dp.locator('#reportArea tbody tr').count() === 3);
    await dp.selectOption('#blockFilter', '');
    await dp.fill('#searchFilter', '');
    await imagesDone(dp);

    let result = await print(dp);
    check('print waits for and includes loaded insect photos', result.title === 'Insect Reports' && result.deferred === 0 && result.images.length === 3 && result.images.every(i => i.loaded), result);

    await dp.click('[data-preset="all"]');
    await imagesDone(dp);
    check('all dates includes older insect record', await dp.locator('#reportArea tbody tr').count() === 6);
    await dp.fill('#fromDate', oldDay); await dp.dispatchEvent('#fromDate', 'change');
    await dp.fill('#toDate', oldDay); await dp.dispatchEvent('#toDate', 'change');
    await imagesDone(dp);
    check('custom date range selects only the matching day', await dp.locator('#reportArea tbody tr').count() === 1 && (await dp.locator('#reportArea').innerText()).includes('T6'));
    await dp.click('[data-preset="today"]');
    await imagesDone(dp);
    check('today filter works', await dp.locator('#reportArea tbody tr').count() === 5);

    await dp.check('#includePhotos');
    await dp.evaluate(() => { document.querySelector('#reportArea .trap-sheet').setAttribute('data-kept', 'yes'); });
    await print(dp);
    check('printing keeps already loaded report content', await dp.locator('#reportArea [data-kept="yes"]').count() === 1);

    await dp.selectOption('#reportType', 'spray');
    await loaded(dp, 'Spray Records');
    result = await print(dp);
    check('spray report loads and prints', result.title === 'Spray Records' && result.rows === 1, result);
    check('spray report retains landscape printing', (await dp.locator('#printOrientation').textContent()).includes('A4 landscape'));

    await dp.selectOption('#reportType', 'fuel');
    await loaded(dp, 'Diesel & Petrol');
    await imagesDone(dp);
    result = await print(dp);
    check('fuel report prints with its deferred signature', result.title === 'Diesel & Petrol' && result.images.length === 1 && result.images[0].loaded, result);

    await dp.selectOption('#reportType', 'all');
    await loaded(dp, 'All forms');
    await imagesDone(dp);
    result = await print(dp);
    check('all-forms report loads and prints every type', result.title === 'All forms' && result.rows === 7, result);

    await desktop.context.close();

    // ---------- mobile Safari and Chrome ----------
    for (const kind of ['iphone', 'android']) {
      seed();
      control.imageDelay = 500;
      externalPhotoDelay = 800;
      const m = await open(kind);
      const p = m.page;
      await p.selectOption('#reportType', 'insect');
      await p.check('#includePhotos');
      await p.click('#loadBtn');
      await loaded(p, 'Insect Reports');
      check(kind + ': records appear before slow photos', await p.locator('#reportArea tbody tr').count() === 5 && await p.locator('[data-image-ref]').count() > 0);
      result = await print(p);
      check(kind + ': printing waits for delayed photos without popups', result.deferred === 0 && result.images.length === 3 && result.images.every(i => i.loaded), result);
      check(kind + ': page fits mobile width', await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
        await p.evaluate(() => ({ scroll: document.documentElement.scrollWidth, width: window.innerWidth })));

      if (kind === 'iphone') {
        await p.evaluate(() => {
          const h = document.querySelector('#reportArea .report-head');
          window.scrollTo(0, h.getBoundingClientRect().top + window.scrollY - 8);
        });
        await p.screenshot({ path: path.join(OUT, '01-insect-report-mobile.png') });
        await p.locator('.trap-sheet').first().scrollIntoViewIfNeeded();
        // Show a valid portrait photo rather than the corrupt one.
        await p.locator('.trap-sheet').filter({ hasText: 'T1' }).scrollIntoViewIfNeeded();
        await p.screenshot({ path: path.join(OUT, '02-insect-photo-mobile.png') });
        await p.emulateMedia({ media: 'print' });
        check('print layout hides controls', !(await p.locator('.controls').isVisible()) && !(await p.locator('#printBtn').isVisible()));
        await p.pdf({ path: path.join(OUT, 'insect-report.pdf'), preferCSSPageSize: true, printBackground: true });
        try {
          const { execFileSync } = require('child_process');
          const pdf = path.join(OUT, 'insect-report.pdf');
          const pages = Number((execFileSync('pdfinfo', [pdf], { encoding: 'utf8' }).match(/Pages:\s+(\d+)/) || [])[1]);
          let photoPage = 0;
          for (let i = 2; i <= pages; i++) {
            const txt = execFileSync('pdftotext', ['-f', String(i), '-l', String(i), pdf, '-'], { encoding: 'utf8' });
            if (txt.includes('T1')) photoPage = i;
          }
          check('PDF contains summary and four photo pages', pages === 5, pages);
          const prefix = path.join(os.tmpdir(), 'kinagin-print-' + process.pid);
          execFileSync('pdftoppm', ['-png', '-r', '110', '-f', String(photoPage), '-l', String(photoPage), '-singlefile', pdf, prefix]);
          const png = fs.readFileSync(prefix + '.png').toString('base64');
          fs.unlinkSync(prefix + '.png');
          const preview = await m.context.newPage();
          await preview.setContent('<html><body style="margin:0;background:#ddd"><img style="display:block;width:100%;height:auto" src="data:image/png;base64,' + png + '"></body></html>');
          await preview.locator('img').screenshot({ path: path.join(OUT, '03-insect-print-preview-mobile.png') });
          await preview.close();
        } catch (e) {
          if (e.code !== 'ENOENT') throw e;
          console.log('SKIP PDF rendering: poppler-utils is not installed');
          await p.locator('.trap-sheet').filter({ hasText: 'T1' }).screenshot({ path: path.join(OUT, '03-insect-print-preview-mobile.png') });
        }
        await p.emulateMedia({ media: 'screen' });
      }
      await m.context.close();
    }
    externalPhotoDelay = 0;

    // ---------- print before loading, fallback image URL ----------
    seed();
    driveFallback = true;
    const first = await open('desktop');
    await first.page.selectOption('#reportType', 'insect');
    await first.page.check('#includePhotos');
    result = await print(first.page);
    check('print before loading generates the report and uses fallback Drive photo URL',
      result.title === 'Insect Reports' && result.images.length === 3 && result.images.every(i => i.loaded), result);
    check('fallback URL is Google Drive thumbnail', await first.page.locator('img[src*="drive.google.com/thumbnail"]').count() === 1);
    driveFallback = false;
    await first.context.close();

    // ---------- failures ----------
    seed();
    control.mode = 'fail-images';
    const fail = await open('desktop');
    await fail.page.selectOption('#reportType', 'insect');
    await fail.page.check('#includePhotos');
    await fail.page.click('#loadBtn');
    await loaded(fail.page, 'Insect Reports');
    await fail.page.waitForSelector('#retryImagesBtn', { timeout: 10000 });
    check('photo failure leaves records visible', await fail.page.locator('#reportArea tbody tr').count() === 5);
    await fail.page.click('#printBtn');
    await fail.page.waitForSelector('#printNowBtn', { timeout: 10000 });
    check('printing warns about unavailable photos', (await fail.page.locator('#printStatus').innerText()).includes('Some photos could not be loaded') &&
      await fail.page.evaluate(() => window.__prints.length === 0));
    control.mode = '';
    await fail.page.click('#retryImagesBtn');
    await imagesDone(fail.page);
    check('retry loads failed photos', await fail.page.locator('img.trap-photo').count() === 3, await fail.page.locator('img.trap-photo').count());

    control.mode = 'fail-insect';
    await fail.page.evaluate(() => localStorage.setItem('kinaginRecords', JSON.stringify([{
      type: 'insect', id: 99, recordId: 'KF-INSECT-99', date: new Date().getFullYear() + '-' + String(new Date().getMonth() + 1).padStart(2, '0') + '-' + String(new Date().getDate()).padStart(2, '0'),
      block: 'Mac 1b', trapId: 'LOCAL', pest: 'Thrips x 1', syncStatus: 'synced'
    }])));
    // Keep one other type successful so this is a partial failure.
    await fail.page.selectOption('#reportType', 'all');
    await loaded(fail.page, 'All forms');
    await fail.page.click('#loadBtn');
    await sleep(100);
    await loaded(fail.page, 'All forms');
    check('failed insect read gives a clear warning in all forms', (await fail.page.locator('#reportArea').innerText()).includes('Could not load Insect Reports'));
    check('failed insect read keeps this phone\'s saved insect record', (await fail.page.locator('#reportArea').innerText()).includes('LOCAL'));
    await fail.page.evaluate(() => localStorage.removeItem('kinaginRecords'));

    control.mode = 'legacy';
    seed();
    control.mode = 'legacy';
    await fail.page.selectOption('#reportType', 'insect');
    await fail.page.click('#loadBtn');
    await sleep(300);
    await loaded(fail.page, 'Insect Reports');
    await imagesDone(fail.page);
    check('older script still displays insect records and says update is needed',
      await fail.page.locator('#reportArea tbody tr').count() === 5 && (await fail.page.locator('#reportArea').innerText()).includes('version 16'));
    await fail.context.close();

    // ---------- services and faults printing ----------
    seed();
    const extra = await open('desktop');
    const ep = extra.page;
    control.special = true;
    await ep.selectOption('#reportType', 'insect');
    await ep.check('#includePhotos');
    await ep.click('#loadBtn'); await loaded(ep, 'Insect Reports'); await imagesDone(ep);
    await ep.click('#openFaultsBtn'); await loaded(ep, 'Open machinery faults');
    result = await print(ep);
    check('open machinery faults report prints itself', result.title === 'Open machinery faults', result);
    check('faults print does not keep insect photo layout', !(await ep.evaluate(() => document.body.classList.contains('insect-photo-print'))));
    await ep.click('#servicesDueBtn'); await loaded(ep, 'Services due');
    result = await print(ep);
    check('services due report prints itself', result.title === 'Services due', result);
    await extra.context.close();

    // ---------- volume matching the live farm sheet ----------
    const many = Array.from({ length: 149 }, (_, i) => insect(i + 1, large));
    // Include a past month to verify only the chosen date range downloads photos.
    many.slice(119).forEach(r => { r.Date = oldDay; r.Timestamp = oldDay + 'T08:00:00'; });
    seed(many);
    const volume = await open('desktop');
    const vp = volume.page;
    await vp.selectOption('#reportType', 'insect');
    await vp.click('#loadBtn');
    await loaded(vp, 'Insect Reports').catch(async e => {
      console.log('Volume report state:', await vp.locator('#reportArea').innerText(), await vp.locator('#sourceBanner').innerText());
      throw e;
    });
    check('149 large stored photos: current month still shows 119 records', await vp.locator('#reportArea tbody tr').count() === 119);
    console.log('Volume:', (many.length * large.length / 1e6).toFixed(1), 'MB stored;', (control.bytes / 1e6).toFixed(2), 'MB returned for summary');
    check('large summary response stays below 1 MB', control.bytes < 1000000, control.bytes);
    await vp.fill('#searchFilter', '');
    await vp.selectOption('#blockFilter', 'Mac 1b');
    await vp.fill('#searchFilter', 'T117');
    await vp.check('#includePhotos');
    await sleep(100);
    await imagesDone(vp);
    const requestedImages = control.requests.filter(r => r.action === 'reportImages').flatMap(r => JSON.parse(r.images));
    check('only photos matching the current filters are downloaded', requestedImages.length >= 1 && requestedImages.length <= 10, requestedImages.length);
    result = await print(vp);
    check('large-volume filtered report prints with photos', result.images.length > 0 && result.images.every(i => i.loaded), result);

    const parsed = await vp.evaluate(() => ({
      au: KinaginReport.rowDate({ Date: '03/12/2026' }),
      iso: KinaginReport.rowDate({ Date: '2026-12-03' })
    }));
    check('ISO and Australian sheet dates are recognised', parsed.au === '2026-12-03' && parsed.iso === '2026-12-03', parsed);
    await volume.context.close();

    // Run the same basic path in WebKit when it is installed.
    let webkit = null;
    try { webkit = await pw.webkit.launch(); } catch (e) { console.log('SKIP WebKit browser is not installed; iPhone Safari was emulated in Chromium.'); }
    if (webkit) {
      try {
        seed();
        const w = await open('iphone', webkit);
        await w.page.selectOption('#reportType', 'insect');
        await w.page.check('#includePhotos');
        await w.page.click('#loadBtn');
        await loaded(w.page, 'Insect Reports');
        await imagesDone(w.page);
        result = await print(w.page);
        check('WebKit: insect report prints with photos', result.images.length === 3 && result.images.every(i => i.loaded), result);
        await w.context.close();
      } finally { await webkit.close(); }
    }

    check('no browser JavaScript errors', errors.length === 0, errors);
  } finally {
    await browser.close();
    server.closeAllConnections();
    await new Promise(r => server.close(r));
  }
  console.log(failures ? failures + ' FAILURE(S)' : 'ALL PASSED');
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
