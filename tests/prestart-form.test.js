'use strict';
/**
 * Machinery Pre-start form and open faults on Machinery Service / the Report page, in a real browser.
 * Serves the local app and a FAKE Apps Script that runs the real GoogleAppsScript.js in memory.
 * NEVER talks to the live Apps Script URL.
 *
 * Run: node tests/prestart-form.test.js      (screenshots go to $PRESTART_OUT or /workspace/prestart-preview)
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');
const OUT = process.env.PRESTART_OUT || '/workspace/prestart-preview';
const candidates = [process.env.PLAYWRIGHT_PATH, '/usr/local/lib/pnpm/5/.pnpm/playwright@1.63.0-alpha-2026-08-31/node_modules/playwright', '/workspace/kff-work/node_modules/playwright'].filter(Boolean);
let chromium = null;
for (const c of candidates) { try { chromium = require(c).chromium; break; } catch (e) { /* try next */ } }
if (!chromium) { console.log('FAIL Playwright not found'); process.exit(1); }
fs.mkdirSync(OUT, { recursive: true });

let failures = 0;
const check = (name, ok, extra) => { console.log((ok ? 'PASS ' : 'FAIL ') + name + (ok ? '' : '  <-- ' + String(JSON.stringify(extra)).slice(0, 600))); if (!ok) failures++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png' };

// ---- real Apps Script in memory ----
const src = fs.readFileSync(path.join(__dirname, 'fuel-stock.test.js'), 'utf8');
const { load } = eval('(function () {' + src.slice(src.indexOf('function makeSheet'), src.indexOf('// ---------------- Fuel Stock')) + '; return { load }; })()');
const t = load();
t.props.KINAGIN_TOKEN = 'test-only-key';
t.get({ action: 'assets', token: 'test-only-key' });
t.sheets['Assets'].rows = [['Asset ID', 'Name', 'Type', 'Group', 'Rego', 'Register Status', 'Selectable', 'Uses Fuel', 'Meter', 'Track Service'],
  ['T22', 'John Deere 6110', 'Tractor', 'Tractors', '', 'Active', 'Y', 'Y', 'hours', 'Y'],
  ['v3', '2018 TOYOTA HILUX', 'Ute', 'Utes & cars', '505 ZQM', 'Active', 'Y', 'Y', 'km', 'Y']];

function staticServer() {
  return http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname); if (p === '/') p = '/index.html';
    const f = path.join(ROOT, p);
    if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end('nf'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-store' }); res.end(fs.readFileSync(f));
  });
}
const state = { posts: [], gets: [], offlinePosts: false };
function fakeScript() {
  return http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' };
    if (req.method === 'OPTIONS') { res.writeHead(204, cors); return res.end(); }
    if (req.method === 'POST') {
      let body = ''; req.on('data', (c) => (body += c)); req.on('end', () => {
        if (state.offlinePosts) { res.writeHead(503, cors); return res.end('offline'); }
        let o = {}; try { o = JSON.parse(body); } catch (e) {}
        state.posts.push(o);
        const out = t.sandbox.doPost({ postData: { contents: body } }).text;
        res.writeHead(200, Object.assign({ 'Content-Type': 'application/json' }, cors)); res.end(out);
      });
      return;
    }
    state.gets.push(u.search);
    const params = {}; u.searchParams.forEach((v, k) => { params[k] = v; });
    const cb = params.callback;
    let text = t.sandbox.doGet({ parameter: params }).text;
    if (cb && /^[A-Za-z0-9_]+$/.test(cb)) text = cb + '(' + text + ')';
    res.writeHead(200, Object.assign({ 'Content-Type': cb ? 'application/javascript' : 'application/json' }, cors)); res.end(text);
  });
}
const listen = (s) => new Promise((r) => s.listen(0, '127.0.0.1', () => r(s.address().port)));
const sheetRows = (name) => { const s = t.sheets[name]; if (!s || s.rows.length < 2) return []; const h = s.rows[0]; return s.rows.slice(1).map((r) => Object.fromEntries(h.map((k, i) => [k, r[i] === undefined ? '' : r[i]]))); };

(async () => {
  const web = staticServer(); const webPort = await listen(web);
  const script = fakeScript(); const scriptPort = await listen(script);
  const BASE = 'http://127.0.0.1:' + webPort, SYNC = 'http://127.0.0.1:' + scriptPort + '/exec';
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  await context.route('**/*', (route) => { const u = new URL(route.request().url()); if (u.hostname === '127.0.0.1' || u.protocol === 'about:') return route.continue(); route.abort(); });
  const page = await context.newPage();
  const dialogs = [];
  page.on('dialog', (d) => { dialogs.push(d.message()); d.accept(); });
  page.on('pageerror', (e) => { console.log('PAGEERROR', e.message); failures++; });
  await page.addInitScript((sync) => {
    if (!localStorage.getItem('kinaginSyncUrl')) { localStorage.setItem('kinaginSyncUrl', sync); localStorage.setItem('kinaginSyncToken', 'test-only-key'); localStorage.setItem('kinaginSyncManual', '1'); }
  }, SYNC);
  await page.goto(BASE + '/index.html');
  await sleep(1500);
  const shot = (name, full) => page.screenshot({ path: OUT + '/' + name, fullPage: !!full });
  const visible = (sel) => page.evaluate((s) => { const e = document.querySelector(s); return !!(e && (e.checkVisibility ? e.checkVisibility() : e.offsetParent !== null)); }, sel);
  const lastPost = (type) => state.posts.filter((p) => p.type === type).pop();
  const records = () => page.evaluate(() => JSON.parse(localStorage.getItem('kinaginRecords') || '[]'));
  async function openPrestart() {
    await page.evaluate(() => showHome());
    await page.evaluate(() => { const d = document.querySelector('details[data-cat="fuel"]'); if (d) d.open = true; });
    await page.click('.form-card[onclick="openForm(\'prestart\')"]'); await sleep(500);
  }
  const pick = async (sel, id) => { await page.selectOption(sel, 'asset:' + id); await sleep(200); };
  const mark = (item, v) => page.click('#prestartChecklist .ps-btn[data-item="' + item + '"][data-value="' + v + '"]');
  const ITEMS = ['oil', 'leaks', 'tyres', 'brakes', 'lights', 'guards', 'attachments', 'extinguisher'];
  async function markAll(v) { for (const i of ITEMS) await mark(i, v); }
  async function fillPeople(op) {
    await page.selectOption('#prestart select[name="operator"]', op);
    await page.selectOption('#prestart select[name="completedBy"]', op);
  }

  // ---- Home page ----
  await page.evaluate(() => { const d = document.querySelector('details[data-cat="fuel"]'); if (d) d.open = true; });
  check('home: Machinery Pre-start tile under Fuel & Machinery', await visible('.form-card[onclick="openForm(\'prestart\')"]'));
  const order = await page.$$eval('details[data-cat="fuel"] .form-card h2', (h) => h.map((x) => x.textContent));
  check('home: tile is in the Fuel & Machinery category', order.indexOf('Machinery Pre-start') !== -1 && order.indexOf('Machinery Service') !== -1, order);
  await shot('home-fuel-machinery.png');

  // ---- Clean pass ----
  await openPrestart();
  check('pre-start opens without a PIN', await visible('#prestart form') && !(await visible('#pinPrompt')));
  check('8 checklist items, none marked at first', (await page.$$eval('#prestartChecklist .ps-row', (r) => r.length)) === 8 && (await page.$$eval('#prestartChecklist .ps-btn.on', (b) => b.length)) === 0);
  const today = await page.evaluate(() => localDateString());
  check('date defaults to today', (await page.inputValue('#prestart input[name="date"]')) === today);
  await pick('#prestartAsset', 'T22');
  check('no banner when the machine has no open faults', !(await visible('#prestartFaultBanner')));
  await fillPeople('Wayne Taylor');
  await page.fill('#prestartHours', '1200');
  await markAll('OK'); await mark('attachments', 'N/A');
  check('fault box hidden when nothing is Fault', !(await visible('#prestartFaultBox')));
  await page.evaluate(() => window.scrollTo(0, 0)); await shot('prestart-clean.png', true);
  await page.click('#prestart button[type="submit"]'); await sleep(1200);
  let rec = lastPost('prestart');
  check('clean pre-start sent: all OK / N/A, Safe to use, no fault id', rec && rec.assetId === 'T22' && rec.operator === 'Wayne Taylor' && rec.prestartStatus === 'Safe to use' && !rec.faultId && rec.checks.attachments === 'N/A' && rec.engineHours === '1200', rec);
  let ps = sheetRows('Machinery Pre-starts');
  check('Sheet: clean pre-start row Status Safe to use, Pre-start Check OK', ps.length === 1 && ps[0]['Status'] === 'Safe to use' && ps[0]['Pre-start Check'] === 'OK', ps);
  check('form reset after save: checklist cleared', (await page.$$eval('#prestartChecklist .ps-btn.on', (b) => b.length)) === 0);

  // ---- Validation: unmarked items ----
  await pick('#prestartAsset', 'T22'); await fillPeople('Ken Liang');
  await mark('oil', 'OK');
  dialogs.length = 0; await page.click('#prestart button[type="submit"]'); await sleep(300);
  check('unmarked items block saving, and are shown orange', dialogs.some((d) => /Mark every check item/.test(d)) && (await page.$$eval('#prestartChecklist .ps-row.ps-missing', (r) => r.length)) === 7, dialogs);
  await markAll('OK');
  await mark('brakes', 'Fault');
  check('fault box appears when an item is Fault', await visible('#prestartFaultBox'));
  dialogs.length = 0; await page.click('#prestart button[type="submit"]'); await sleep(300);
  check('fault without description is blocked', (dialogs.some((d) => /Describe the fault/.test(d)) || !(await page.$eval('#prestartFaultDesc', (e) => e.checkValidity()))) && state.posts.filter((p) => p.type === 'prestart').length === 1, dialogs);
  await page.fill('#prestartFaultDesc', 'Brakes soft, pedal goes to the floor');
  dialogs.length = 0; await page.click('#prestart button[type="submit"]'); await sleep(300);
  check('fault without safe / unsafe choice is blocked', (dialogs.some((d) => /safe to use or unsafe/.test(d)) || !(await page.$eval('#prestart input[name="operatingStatus"]', (e) => e.checkValidity()))) && state.posts.filter((p) => p.type === 'prestart').length === 1, dialogs);
  await page.check('#prestart input[name="operatingStatus"][value^="Unsafe"]');
  await page.locator('#prestartFaultBox').scrollIntoViewIfNeeded(); await shot('prestart-fault.png', true);
  await page.click('#prestart button[type="submit"]'); await sleep(1500);
  rec = lastPost('prestart');
  check('fault pre-start sent: Tagged out, description, Fault ID FLT-yyyymmdd-xxxxx', rec && rec.prestartStatus === 'Tagged out' && rec.faultItems === 'Brakes & steering' && /^FLT-\d{8}-[0-9A-Z]{5}$/.test(rec.faultId), rec);
  const taggedId = rec.faultId;
  let faults = sheetRows('Machinery Faults');
  check('Sheet: Machinery Faults has the Open, Tagged out fault', faults.length === 1 && faults[0]['Fault ID'] === taggedId && faults[0]['Status'] === 'Open' && faults[0]['Severity'] === 'Tagged out', faults);

  // second fault, minor, same machine
  await openPrestart(); await pick('#prestartAsset', 'T22'); await fillPeople('Jason Halo');
  let banner = await page.textContent('#prestartFaultBanner');
  check('pre-start banner shows the open fault and TAGGED OUT as soon as the machine is picked', await visible('#prestartFaultBanner') && banner.includes(taggedId) && /TAGGED OUT/.test(banner), banner);
  await markAll('OK'); await mark('lights', 'Fault');
  await page.fill('#prestartFaultDesc', 'Beacon not working');
  await page.check('#prestart input[name="operatingStatus"][value^="Safe"]');
  await page.click('#prestart button[type="submit"]'); await sleep(1500);
  rec = lastPost('prestart');
  check('minor fault pre-start sent', rec && rec.prestartStatus === 'Minor fault', rec);
  const minorId = rec.faultId;

  // ---- Offline: queued like other forms ----
  await openPrestart(); await pick('#prestartAsset', 'v3'); await fillPeople('Jason Halo');
  await markAll('OK'); await mark('tyres', 'Fault');
  await page.fill('#prestartFaultDesc', 'Nearside front tyre worn');
  await page.check('#prestart input[name="operatingStatus"][value^="Safe"]');
  state.offlinePosts = true;
  await context.setOffline(true);
  await page.click('#prestart button[type="submit"]'); await sleep(1200);
  let local = (await records()).filter((r) => r.type === 'prestart');
  const hilux = local[local.length - 1];
  check('offline: pre-start saved on the phone and waiting to send', hilux && hilux.assetId === 'v3' && hilux.syncStatus !== 'synced', hilux && hilux.syncStatus);
  await context.setOffline(false); state.offlinePosts = false;
  await page.evaluate(() => syncPending({ force: true })); await sleep(1500);
  faults = sheetRows('Machinery Faults');
  check('back online: queued pre-start reaches the Sheet and opens its fault', faults.length === 3 && faults.some((f) => f['Asset ID'] === 'v3'), faults.map((f) => [f['Fault ID'], f['Asset ID'], f['Status']]));
  const hiluxId = hilux.faultId;

  // ---- Machinery Service: open faults ----
  await page.evaluate(() => { showHome(); openForm('service'); }); await sleep(800);
  await page.evaluate(() => Prestart.refreshFaults()); await sleep(800);
  await pick('#serviceAsset', 'T22'); await sleep(300);
  const svcText = await page.textContent('#serviceFaultsBox');
  check('service: open faults of the machine shown with id, date, operator, items, description', await visible('#serviceFaultsBox') && svcText.includes(taggedId) && svcText.includes(minorId) && /Ken Liang/.test(svcText) && /Beacon not working/.test(svcText) && /Brakes & steering/.test(svcText), svcText);
  check('service: TAGGED OUT badge on the unsafe fault', (await page.$$eval('#serviceFaultsBox .fault-line.tagged .tagged-badge', (b) => b.map((x) => x.textContent))).join() === 'TAGGED OUT');
  check('service: each open fault has a "Fixed in this service" tick', (await page.$$eval('#serviceFaultsBox input.fixed-fault', (b) => b.length)) === 2);
  const types = await page.$$eval('#serviceType option', (o) => o.map((x) => x.textContent));
  check('service: "Fault repair" is a service type', types.indexOf('Fault repair') !== -1, types);
  await page.selectOption('#serviceType', 'Fault repair');
  await page.fill('#service textarea[name="workDone"]', 'Replaced brake master cylinder');
  if (await visible('#serviceHours')) await page.fill('#serviceHours', '1205');
  if (await visible('#serviceKm')) await page.fill('#serviceKm', '1205');
  await page.selectOption('#service select[name="doneBy"]', 'Chris Coetzee');
  await page.selectOption('#service select[name="completedBy"]', 'Chris Coetzee');
  await page.check('#serviceFaultsBox input.fixed-fault[data-fault="' + taggedId + '"]');
  await page.evaluate(() => window.scrollTo(0, 0)); await shot('service-open-faults.png', true);
  const schedBefore = JSON.stringify(sheetRows('Service Schedule').filter((r) => r['Asset ID'] === 'T22').map((r) => [r['Service Type'], r['Last Service Date'], r['Last Service Hours']]));
  await page.click('#service button[type="submit"]'); await sleep(1500);
  rec = lastPost('service');
  check('service sent with the ticked fault id and Fault repair type', rec && rec.serviceType === 'Fault repair' && JSON.stringify(rec.fixedFaultIds) === JSON.stringify([taggedId]), rec && [rec.serviceType, rec.fixedFaultIds]);
  faults = sheetRows('Machinery Faults');
  const byId = (id) => faults.find((f) => f['Fault ID'] === id);
  check('Sheet: ticked fault Fixed (date, fixed by, notes, service record), unticked stays Open', byId(taggedId)['Status'] === 'Fixed' && byId(taggedId)['Fixed By'] === 'Chris Coetzee' && /master cylinder/.test(byId(taggedId)['Repair Notes']) && /^KF-SERVICE-/.test(byId(taggedId)['Service Record ID']) && byId(minorId)['Status'] === 'Open', faults);
  const schedAfter = JSON.stringify(sheetRows('Service Schedule').filter((r) => r['Asset ID'] === 'T22').map((r) => [r['Service Type'], r['Last Service Date'], r['Last Service Hours']]));
  check('Fault repair leaves the scheduled service intervals alone', schedBefore === schedAfter && !sheetRows('Service Schedule').some((r) => /fault repair/i.test(r['Service Type'])), [schedBefore, schedAfter]);

  // cleared fault gone from the lists
  await page.evaluate(() => Prestart.refreshFaults()); await sleep(800);
  await pick('#serviceAsset', 'v3'); await pick('#serviceAsset', 'T22'); await sleep(300);
  const svcText2 = await page.textContent('#serviceFaultsBox');
  check('service: fixed fault cleared from the open list, unticked one still there', !svcText2.includes(taggedId) && svcText2.includes(minorId), svcText2);
  await openPrestart(); await pick('#prestartAsset', 'T22');
  banner = await page.textContent('#prestartFaultBanner');
  check('pre-start banner: fixed fault gone, minor fault still shown, no TAGGED OUT', banner.includes(minorId) && !banner.includes(taggedId) && !/TAGGED OUT/.test(banner), banner);
  await shot('prestart-open-fault-banner.png', true);

  // ---- Report page ----
  const rp = await context.newPage();
  rp.on('pageerror', (e) => { console.log('PAGEERROR report', e.message); failures++; });
  await rp.setViewportSize({ width: 1100, height: 800 });
  await rp.goto(BASE + '/report.html?view=faults'); await sleep(2000);
  const rep = await rp.textContent('#reportArea');
  check('report: Open machinery faults lists every open fault across the farm', /Open machinery faults/.test(rep) && rep.includes(minorId) && rep.includes(hiluxId) && !rep.includes(taggedId) && /John Deere 6110/.test(rep) && /HILUX/.test(rep) && /Nearside front tyre worn/.test(rep), rep.slice(0, 800));
  check('report: open fault rows flagged orange', (await rp.$$eval('#reportArea tr.fault-open', (r) => r.length)) === 2 && (await rp.$eval('#reportArea tr.fault-open', (r) => getComputedStyle(r).backgroundColor)) === 'rgb(252, 213, 165)');
  await rp.screenshot({ path: OUT + '/report-open-faults.png', fullPage: true });
  await rp.click('#openFaultsBtn').catch(() => {});

  check('no live URL used', !state.gets.some((g) => /script\.google\.com/.test(g)));
  await browser.close(); web.close(); script.close();
  console.log(failures ? failures + ' FAILURE(S)' : 'ALL PASSED');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.log('FAIL crashed', e); process.exit(1); });
