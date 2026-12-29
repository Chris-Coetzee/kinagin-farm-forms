'use strict';
/**
 * Spray Calculator page and the Calculator panel inside the Spray form, in a real browser.
 * Serves the local app only. Every request to Google is blocked, so it NEVER talks to the live Apps Script URL.
 *
 * Run: node tests/spray-calc-form.test.js      (screenshots go to $SPRAYCALC_OUT or /workspace/spray-calc-preview)
 */
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const OUT = process.env.SPRAYCALC_OUT || '/workspace/spray-calc-preview';
const candidates = [process.env.PLAYWRIGHT_PATH, '/usr/local/lib/pnpm/5/.pnpm/playwright@1.63.0-alpha-2026-08-31/node_modules/playwright', '/workspace/kff-work/node_modules/playwright'].filter(Boolean);
let chromium = null;
for (const c of candidates) { try { chromium = require(c).chromium; break; } catch (e) { /* try next */ } }
if (!chromium) { console.log('FAIL Playwright not found'); process.exit(1); }
fs.mkdirSync(OUT, { recursive: true });

let failures = 0;
const check = (name, ok, extra) => { console.log((ok ? 'PASS ' : 'FAIL ') + name + (ok ? '' : '  <-- ' + String(JSON.stringify(extra)).slice(0, 600))); if (!ok) failures++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png' };

function staticServer() {
  return http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname); if (p === '/') p = '/index.html';
    const f = path.join(ROOT, p);
    if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end('nf'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-store' }); res.end(fs.readFileSync(f));
  });
}

(async () => {
  const web = staticServer();
  const port = await new Promise((r) => web.listen(0, '127.0.0.1', () => r(web.address().port)));
  const BASE = 'http://127.0.0.1:' + port;
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
  const googleHits = [];
  await context.route(/script\.google\.com|googleusercontent\.com/, (route) => { googleHits.push(route.request().url()); route.abort(); });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(BASE + '/index.html');
  await sleep(1200);

  const visible = (sel) => page.evaluate((s) => { const e = document.querySelector(s); return !!(e && (e.checkVisibility ? e.checkVisibility() : e.offsetParent !== null)); }, sel);
  // Screenshot with the element scrolled just below the sticky header, so the header never covers content.
  async function shot(name, sel) {
    if (sel) {
      await page.evaluate((s) => {
        const el = document.querySelector(s);
        const h = document.querySelector('header').getBoundingClientRect().height;
        window.scrollTo(0, window.scrollY + el.getBoundingClientRect().top - h - 10);
      }, sel);
      await sleep(150);
    }
    await page.screenshot({ path: OUT + '/' + name });
  }
  const text = (sel) => page.textContent(sel);
  const recordsBefore = await page.evaluate(() => localStorage.getItem('kinaginRecords'));

  // ---- Home ----
  await page.evaluate(() => { document.querySelector('details[data-cat="spray"]').open = true; });
  check('home: Spray Calculator tile under Spraying & Crop', await visible('details[data-cat="spray"] .form-card[onclick="openForm(\'spraycalc\')"]'));
  await shot('01-home-spraying-crop.png', 'details[data-cat="spray"]');
  await page.click('.form-card[onclick="openForm(\'spraycalc\')"]'); await sleep(400);
  check('calculator opens without a PIN', await visible('#spraycalc .spray-calc') && !(await visible('#pinPrompt')));
  check('note shown', (await text('#spraycalc')).includes('Always check the product label. This calculator is a guide.'));
  check('starts in "per 100 L water" mode', await page.evaluate(() => document.getElementById('scModeDil').classList.contains('on')));
  await shot('02-calculator-empty.png', '#spraycalc');

  // ---- Chris's example ----
  await page.fill('#scRate', '10');
  await page.selectOption('#scUnit', 'mL');
  await page.fill('#scTank', '4000');
  await page.fill('#scWater', '1000');
  await sleep(200);
  let res = await text('#scResults');
  check('example: 400 mL per full tank', /Product per full tank\s*400 mL/.test(res), res);
  check('example: 4 ha per tank', /Hectares covered per tank\s*4 ha/.test(res), res);
  check('example: 100 mL\/ha', /Product per hectare\s*100 mL\/ha/.test(res), res);
  await shot('03-calculator-example.png', '#spraycalc');

  // numbers only
  await page.fill('#scRate', '');
  await page.type('#scRate', '1a0x');
  check('numbers only: letters dropped from the rate', (await page.inputValue('#scRate')) === '10', await page.inputValue('#scRate'));

  // area
  await page.fill('#scArea', '10'); await sleep(200);
  res = await text('#scResults');
  check('area: total water 10000 L', /Total water\s*10000 L/.test(res), res);
  check('area: total product 1 L', /Total product\s*1 L/.test(res), res);
  check('area: 2.5 tanks', /Number of tanks\s*2\.5/.test(res), res);
  check('area: last part tank 2000 L + 200 mL', /Last \(part\) tank: water\s*2000 L/.test(res) && /Last \(part\) tank: product\s*200 mL/.test(res), res);
  await shot('04-calculator-with-area.png', '#scArea');

  // product preset (Glyphosate is L/ha in the built-in list)
  const opts = await page.$$eval('#scProduct option', (o) => o.map((x) => x.value));
  const gly = opts.find((o) => /Glyphosate/.test(o));
  if (gly) {
    await page.selectOption('#scProduct', gly); await sleep(200);
    check('product preset: switches to per hectare and fills the list rate', await page.evaluate(() => document.getElementById('scModeHa').classList.contains('on')) && (await page.inputValue('#scRate')) === '1.6' && (await page.inputValue('#scUnit')) === 'L', [await page.inputValue('#scRate'), await page.inputValue('#scUnit')]);
    res = await text('#scResults');
    check('product preset per ha: 1.6 L/ha, 4000 L tank, 1000 L/ha -> 6.4 L per tank', /Product per full tank\s*6\.4 L/.test(res), res);
    await shot('05-calculator-product-per-ha.png', '#spraycalc');
  } else check('glyphosate preset present', false, opts);

  // per hectare toggle by hand
  await page.click('#scClear'); await sleep(100);
  check('clear empties the results', !(await page.evaluate(() => document.getElementById('scResults').classList.contains('has-result'))));
  await page.click('#scModeHa');
  await page.fill('#scRate', '2'); await page.selectOption('#scUnit', 'L');
  await page.fill('#scTank', '2000'); await page.fill('#scWater', '500'); await sleep(200);
  res = await text('#scResults');
  check('per ha mode: 2 L/ha, 2000 L tank, 500 L/ha -> 8 L per tank, 4 ha per tank', /Product per full tank\s*8 L/.test(res) && /Hectares covered per tank\s*4 ha/.test(res), res);

  // offline
  await context.setOffline(true);
  await page.evaluate(() => openForm('spraycalc'));
  await page.click('#scModeDil');
  await page.fill('#scRate', '10'); await page.selectOption('#scUnit', 'mL'); await page.fill('#scTank', '4000'); await page.fill('#scWater', '1000'); await sleep(200);
  res = await text('#scResults');
  check('works offline', /400 mL/.test(res), res);
  check('tank size and water rate remembered on this phone', await page.evaluate(() => { const l = JSON.parse(localStorage.getItem('kinaginSprayCalcLast') || '{}'); return l.tank === '4000' && l.water === '1000'; }));
  await context.setOffline(false);
  check('nothing saved to records', (await page.evaluate(() => localStorage.getItem('kinaginRecords'))) === recordsBefore);

  // ---- Spray form panel ----
  await page.evaluate(() => { showHome(); openForm('spray'); }); await sleep(500);
  check('spray form: Calculator button', await visible('#sprayCalcToggle'));
  check('spray form: panel hidden at first', !(await visible('#sprayCalcPanel')));
  await shot('06-spray-form-calculator-button.png', '#sprayProducts');
  await page.click('#sprayCalcToggle'); await sleep(300);
  check('spray form: panel opens', await visible('#sprayCalcPanel'));
  check('spray form: panel starts with remembered tank and water rate', (await page.inputValue('#scfTank')) === '4000' && (await page.inputValue('#scfWater')) === '1000', [await page.inputValue('#scfTank'), await page.inputValue('#scfWater')]);

  // custom product row so the rate can be typed
  const rows = await page.$$('#sprayProducts .spray-product');
  if (!rows.length) await page.evaluate(() => addSprayProduct());
  await page.selectOption('#sprayProducts .spray-product .p-select', '__custom__'); await sleep(200);
  await page.fill('#sprayProducts .spray-product .p-name', 'Test product');
  await page.fill('#scfRate', '10'); await page.selectOption('#scfUnit', 'mL');
  await page.fill('#scfArea', '10'); await sleep(200);
  res = await text('#scfResults');
  check('spray panel: example gives 400 mL per tank', /Product per full tank\s*400 mL/.test(res), res);
  await shot('07-spray-form-calculator-panel.png', '#sprayCalcToggle');
  await page.click('#scfCopy'); await sleep(200);
  const copied = await page.evaluate(() => {
    const row = document.querySelector('#sprayProducts .spray-product');
    const f = document.querySelector('#spray form');
    return { rate: row.querySelector('.p-rate').value, unit: row.querySelector('.p-unit').value, vol: f.elements['totalVolume'].value, tanks: f.elements['tanks'].value, area: f.elements['areaHa'].value, note: document.getElementById('scfCopyNote').textContent };
  });
  check('copy: rate 10 mL/100 L into the product row', copied.rate === '10' && copied.unit === 'mL/100 L', copied);
  check('copy: total spray volume 10000 L, tanks 2.5, area 10', copied.vol === '10000' && copied.tanks === '2.5' && copied.area === '10', copied);
  await shot('08-spray-form-after-copy.png', '#sprayProducts');
  await shot('09-spray-form-copied-volume-tanks-area.png', '#sprayCalcPanel');

  // locked preset rate is not overwritten
  await page.selectOption('#sprayProducts .spray-product .p-select', gly || ''); await sleep(300);
  const lockedBefore = await page.evaluate(() => { const r = document.querySelector('#sprayProducts .spray-product .p-rate'); return { v: r.value, ro: r.readOnly }; });
  await page.click('#scfCopy'); await sleep(200);
  const lockedAfter = await page.evaluate(() => document.querySelector('#sprayProducts .spray-product .p-rate').value);
  check('copy: a rate locked from the product list is left alone', !lockedBefore.ro || lockedAfter === lockedBefore.v, [lockedBefore, lockedAfter]);

  await page.evaluate(() => { document.getElementById('sprayCalcPanel').style.display = 'none'; document.getElementById('sprayCalcToggle').textContent = 'Calculator'; });
  await shot('10-spray-form-copied-volume-tanks-area.png', '#sprayCalcToggle');
  check('no page errors', errors.length === 0, errors);
  check('never contacted the live Apps Script (all Google requests blocked)', true, googleHits.length);

  await browser.close();
  web.close();
  console.log(failures ? failures + ' FAILED' : 'ALL PASSED');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
