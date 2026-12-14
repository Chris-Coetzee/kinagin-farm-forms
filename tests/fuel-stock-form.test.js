'use strict';
/**
 * Petrol meter, fuel deliveries / tank dips and tank levels on the Diesel & Petrol form (index.html), in a real browser.
 * Serves the local app and a FAKE Apps Script only. NEVER talks to the live Apps Script URL.
 *
 * Run: node tests/fuel-stock-form.test.js      (screenshots go to $FUEL_STOCK_OUT or /workspace/fuel-stock-preview)
 * Needs Playwright (PLAYWRIGHT_PATH, or the pnpm copy, or /workspace/kff-work/node_modules/playwright) and /usr/bin/google-chrome.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const OUT = process.env.FUEL_STOCK_OUT || '/workspace/fuel-stock-preview';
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

// A fake Apps Script: answers ?action=lastmeter with whatever the test sets, saves POSTed records.

// A fake Apps Script (version 11 answers): lastmeter with diesel, petrol, meterStart and stock. Saves POSTed records.
function fakeScript(state) {
  return http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    const send = (o) => { res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }); res.end(JSON.stringify(o)); };
    if (req.method === 'OPTIONS') { res.writeHead(204, { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' }); return res.end(); }
    if (req.method === 'POST') {
      let body = ''; req.on('data', (c) => (body += c)); req.on('end', () => { let o = {}; try { o = JSON.parse(body); } catch (e) {} state.posts.push(o); send({ status: 'ok', id: o.id, version: 11 }); });
      return;
    }
    const a = u.searchParams.get('action');
    if (a === 'lastmeter') return state.meter === null ? (res.writeHead(500), res.end('down')) : send(Object.assign({ status: 'ok', version: 11 }, state.meter));
    if (a === 'users') return send({ status: 'ok', version: 13, salt: SALT, users: [
      { name: 'Chris Coetzee', role: 'admin', ica: true, hash: hash('Chris Coetzee', '1111') },
      { name: 'Ken Liang', role: 'worker', ica: false, hash: hash('Ken Liang', '3333') }] });
    if (a === 'assets') return send({ status: 'ok', version: 11, assets: state.assets || [] });
    send({ status: 'ok', version: 11 });
  });
}
const crypto = require('crypto');
const SALT = 'test-salt';
const hash = (name, pin) => crypto.createHash('sha256').update(SALT + ':' + name.trim().toLowerCase() + ':' + pin, 'utf8').digest('hex');
const listen = (s) => new Promise((r) => s.listen(0, '127.0.0.1', () => r(s.address().port)));

(async () => {
  const web = staticServer(); const webPort = await listen(web);
  const A = (id, name, group, meter) => ({ id, name, group, meter, selectable: 'Y', usesFuel: 'Y', trackService: 'Y', status: 'Active' });
  const tanks = (dieselCheck) => ({ asOf: '2026-12-14T05:10:00.000Z', tanks: [
    { tank: 'Diesel tank', role: 'diesel', litres: dieselCheck ? 900 : 8000, check: dieselCheck || 'OK', low: 1000, capacity: null },
    { tank: 'Petrol tank', role: 'petrol', litres: 350, check: 'OK', low: 50, capacity: null },
    { tank: 'Diesel trailer (OM30)', role: 'trailer', litres: 0, check: 'OK', low: null, capacity: 2000 }] });
  const state = { assets: [A('T5', 'John Deere 6110M', 'Tractors', 'hours'), A('MW1', 'Ride-on mower', 'Small engines', 'hours')], posts: [],
    meter: { diesel: { closing: 93738, opening: 93713, date: '2026-12-10', timestamp: '2026-12-10T01:00:23.608Z', by: 'Jolly Leonsikuna', suspect: false },
      petrol: { closing: 11, opening: null, date: '2026-12-14', time: '15:20', timestamp: '', by: '', suspect: false, fromStart: true },
      meterStart: { diesel: { date: '', reading: null }, petrol: { date: '2026-12-14', time: '15:20', reading: 11 } }, stock: tanks() } };
  const script = fakeScript(state); const scriptPort = await listen(script);
  const BASE = 'http://127.0.0.1:' + webPort, SYNC = 'http://127.0.0.1:' + scriptPort + '/exec';
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });

  async function newPhone(preload) {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
    await context.route('**/*', (route) => { const u = new URL(route.request().url()); if (u.hostname === '127.0.0.1') return route.continue(); route.abort(); });
    const page = await context.newPage();
    const dialogs = [];
    page.on('dialog', (d) => { dialogs.push(d.message()); d.accept(); });
    page.on('pageerror', (e) => { console.log('PAGEERROR', e.message); failures++; });
    await page.addInitScript(([sync, pre]) => {
      if (!localStorage.getItem('kinaginSyncUrl')) {
        localStorage.setItem('kinaginSyncUrl', sync); localStorage.setItem('kinaginSyncToken', 'test-only-key'); localStorage.setItem('kinaginSyncManual', '1');
        if (pre) localStorage.setItem('kinaginRecords', JSON.stringify(pre));
      }
    }, [SYNC, preload || null]);
    await page.goto(BASE + '/index.html');
    await sleep(600);
    return { context, page, dialogs };
  }
  const openFuel = async (page) => { await page.evaluate(() => { showHome(); openForm('fuel'); }); await sleep(700); };
  const st = (page) => page.evaluate(() => { const i = document.getElementById('openingTotal'); const b = document.getElementById('openingAutoBox'); return { v: i.value, ro: i.readOnly, green: i.classList.contains('auto-filled'), note: b.style.display === 'none' ? '' : b.innerText, label: document.getElementById('openingLabel').textContent, closeLabel: document.getElementById('closingLabel').textContent }; });
  const people = (page) => page.evaluate(() => { const f = document.querySelector('#fuel form'); f.elements['operator'].selectedIndex = 1; f.elements['completedBy'].selectedIndex = 1; });
  const sign = (page) => page.evaluate(() => { document.getElementById('fuelSignature').dataset.signed = '1'; });
  const shot = async (page, sel, name) => { await page.evaluate((s) => { document.activeElement && document.activeElement.blur(); document.querySelector(s).scrollIntoView({ block: 'start' }); window.scrollBy(0, -70); }, sel); await sleep(150); await page.screenshot({ path: OUT + '/' + name }); };
  const vis = (page, id) => page.evaluate((i) => { let n = document.getElementById(i); while (n) { if (n.style && n.style.display === 'none') return false; n = n.parentElement; } return true; }, id);

  // ---- 1. tank levels from the Sheet ----
  let { context, page, dialogs } = await newPhone();
  await openFuel(page);
  const lv = await page.evaluate(() => { const b = document.getElementById('fuelTankLevels'); return { shown: b.style.display !== 'none', text: b.innerText, cls: b.className }; });
  check('tank levels shown at the top of the fuel form', lv.shown && /Diesel tank: 8,000 L/.test(lv.text) && /Petrol tank: 350 L/.test(lv.text) && /Diesel trailer \(OM30\): 0 L/.test(lv.text) && /auto/.test(lv.cls), lv);
  await shot(page, '#fuel form', '01-fuel-form-tank-levels.png');

  // ---- 2. petrol: opening from the starting petrol meter reading (11) ----
  await page.selectOption('#fuel select[name="fuelType"]', 'Petrol'); await sleep(200);
  let s = await st(page);
  check('petrol: opening = 11 (starting petrol meter reading), locked and green', s.v === '11' && s.ro && s.green && /Petrol pump opening reading \(filled in for you\)/.test(s.label) && s.closeLabel === 'Petrol pump closing reading', s);
  check('  note says it is the starting petrol meter reading', /starting petrol meter reading \(11, 14 Dec\)/.test(s.note) && /petrol pump meter/.test(s.note), s.note);
  await page.selectOption('#fuelVehicle', 'asset:MW1'); await sleep(100);
  await page.fill('#closingTotal', '31');
  await page.fill('#fuelHours', '120');
  await people(page); await sign(page);
  await shot(page, '#fuelSource', '02-petrol-opening-from-starting-reading.png');
  await page.click('#fuel button[type="submit"]'); await sleep(900);
  let rec = state.posts[state.posts.length - 1];
  check('petrol saved: opening 11, closing 31, 20 L, "Auto from starting meter reading", no pop-up', rec && rec.type === 'fuel' && rec.fuelType === 'Petrol' && String(rec.openingTotal) === '11' && String(rec.closingTotal) === '31' && String(rec.litres) === '20' && rec.openingCheck === 'Auto from starting meter reading' && dialogs.length === 0, [rec && rec.openingCheck, dialogs]);

  // ---- 3. next petrol starts at 31; diesel keeps its own meter ----
  await openFuel(page);
  await page.selectOption('#fuel select[name="fuelType"]', 'Petrol'); await sleep(200);
  s = await st(page);
  check('next petrol record: opening 31 (petrol closing just saved)', s.v === '31' && s.ro && /last petrol closing reading \(31/.test(s.note), s);
  await page.click('#openingAutoBox button'); await sleep(150);
  await page.fill('#openingTotal', '35');
  await page.selectOption('#fuelVehicle', 'asset:MW1'); await page.fill('#closingTotal', '39'); await page.fill('#fuelHours', '121');
  await people(page); await sign(page);
  await page.click('#fuel button[type="submit"]'); await sleep(900);
  rec = state.posts[state.posts.length - 1];
  check('petrol opening typed differently: flagged "Manually changed (last closing was 31)", meter gap 4, no pop-up', rec.openingCheck === 'Manually changed (last closing was 31)' && String(rec.meterGap) === '4' && dialogs.length === 0, [rec.openingCheck, rec.meterGap, dialogs]);
  await openFuel(page);
  s = await st(page);
  check('diesel still opens at the diesel closing 93738 (independent of petrol)', s.v === '93738' && /Bowser opening reading/.test(s.label) && s.closeLabel === 'Bowser closing reading', s);

  // ---- 4. workers only see fill-ups on the Diesel & Petrol form (Dec 2026) ----
  await openFuel(page);
  check('Diesel & Petrol form: no "What are you recording?" choice and no delivery / dip fields', !(await page.$('#fuelEntry')) && !(await page.$('#fuel select[name="stockKind"]')) && !(await page.$('#fuel #fuelStockLitres')) && !/What are you recording/.test(await page.textContent('#fuel form')));
  check('  fill-up fields still there (vehicle, litres, signature)', (await vis(page, 'fuelVehicle')) && (await vis(page, 'fuelLitres')) && (await vis(page, 'fuelSignature')));
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: OUT + '/06-worker-fuel-form-without-options.png', fullPage: true });

  // ---- 5. Fuel Delivery / Tank Dip is a locked form in the Manager / Locked forms hub ----
  await page.evaluate(() => { showHome(); openForm('fuelstock'); }); await sleep(300);
  check('opening Fuel Delivery / Tank Dip directly asks for a PIN', await page.evaluate(() => document.getElementById('pinOverlay').classList.contains('open')));
  await page.evaluate(() => closePinPrompt());
  const unlock = async (name, pin) => {
    await page.selectOption('#pinName', name);
    for (const d of pin) await page.click('#pinPad button[data-key="' + d + '"]');
    await page.click('#pinSubmit'); await sleep(300);
  };
  await page.evaluate(() => showHome());
  await page.click('#managerCard'); await sleep(200);
  await unlock('Ken Liang', '3333');
  check('worker PIN cannot open the Manager hub', /not authorised/.test(await page.textContent('#pinMsg')));
  await unlock('Chris Coetzee', '1111');
  check('admin: hub shows the Fuel Delivery / Tank Dip tile', await page.evaluate(() => { const c = document.querySelector('#hubFuel .form-card'); return !!c && c.checkVisibility(); }));
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: OUT + '/07-manager-hub-fuel-tile.png', fullPage: true });
  await page.click('#hubFuel .form-card'); await sleep(500);
  check('locked form opens from the hub without a second PIN', await page.evaluate(() => document.getElementById('fuelstock').classList.contains('active')));
  const people2 = (pg) => pg.evaluate(() => { const f = document.querySelector('#fuelstock form'); f.elements['operator'].selectedIndex = 1; });
  check('delivery: litres, supplier and docket shown; tank choice and dip method hidden; "Received by"', (await vis(page, 'fuelStockLitres')) && (await vis(page, 'fuelSupplier')) && !(await vis(page, 'fuelStockTank')) && !(await vis(page, 'fuelDipMethod')) && (await page.textContent('#fuelStockLitresLabel')) === 'Litres delivered (from the docket)' && (await page.textContent('#stockOperatorLabel')) === 'Received by');
  check('  tank levels also shown on the locked form', /Diesel tank: 8,000 L/.test(await page.textContent('#stockTankLevels')));
  const n0 = state.posts.length;
  await people2(page);
  await page.click('#fuelstock button[type="submit"]'); await sleep(400);
  check('delivery with no litres: blocked (litres box is required), nothing saved', state.posts.length === n0 && (await page.evaluate(() => document.getElementById('fuelStockLitres').validity.valueMissing)), dialogs);
  dialogs.length = 0;
  await page.type('#fuelStockLitres', '2000L');
  await page.fill('#fuelSupplier', 'Puma Energy'); await page.fill('#fuelDocket', 'D-12345');
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: OUT + '/08-locked-fuel-delivery-form.png', fullPage: true });
  await page.click('#fuelstock button[type="submit"]'); await sleep(900);
  rec = state.posts[state.posts.length - 1];
  check('delivery saved as its own record type: Delivery, Diesel tank, 2000 L, supplier + docket', rec.type === 'fuelstock' && rec.entryType === 'Delivery' && rec.fuelType === 'Diesel' && rec.tank === 'Diesel tank' && rec.litres === 2000 && rec.supplier === 'Puma Energy' && rec.docket === 'D-12345' && /^KF-FUELSTOCK-/.test(rec.recordId), rec);
  check('  sent with the admin name + PIN hash; no choice field travels; no pop-up', rec.authName === 'Chris Coetzee' && !!rec.authHash && rec.stockKind === undefined && rec.completedBy === 'Chris Coetzee' && dialogs.length === 0, Object.keys(rec));

  // dip / stock-take of the diesel trailer
  const openStock = async () => { await page.evaluate(() => { showHome(); openManager(); }); await sleep(200); if (!(await page.evaluate(() => document.getElementById('lockedHub').classList.contains('active')))) await unlock('Chris Coetzee', '1111'); await page.click('#hubFuel .form-card'); await sleep(400); };
  await openStock();
  await page.selectOption('#stockEntry', 'dip'); await sleep(200);
  check('dip: tank choice shown for diesel, "Litres in the tank now", "Checked by"', (await vis(page, 'fuelStockTank')) && (await vis(page, 'fuelDipMethod')) && !(await vis(page, 'fuelSupplier')) && (await page.textContent('#fuelStockLitresLabel')) === 'Litres in the tank now' && (await page.textContent('#stockOperatorLabel')) === 'Checked by');
  await page.selectOption('#fuelStockTank', 'trailer');
  await page.fill('#fuelStockLitres', '150');
  await people2(page);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: OUT + '/09-locked-tank-dip-form.png', fullPage: true });
  await page.click('#fuelstock button[type="submit"]'); await sleep(900);
  rec = state.posts[state.posts.length - 1];
  check('trailer dip saved: Stock-take, Diesel trailer (OM30), 150 L, Dip stick', rec.type === 'fuelstock' && rec.entryType === 'Stock-take' && rec.tank === 'Diesel trailer (OM30)' && rec.litres === 150 && rec.dipMethod === 'Dip stick' && rec.supplier === '' && rec.authName === 'Chris Coetzee', rec);

  // petrol dip: no tank choice, goes to the petrol tank
  await openStock();
  await page.selectOption('#stockEntry', 'dip'); await page.selectOption('#stockFuelType', 'Petrol'); await sleep(200);
  check('petrol dip: tank choice hidden', !(await vis(page, 'fuelStockTank')));
  await page.fill('#fuelStockLitres', '0'); await people2(page);
  await page.click('#fuelstock button[type="submit"]'); await sleep(900);
  rec = state.posts[state.posts.length - 1];
  check('petrol dip of 0 L saved to the Petrol tank', rec.type === 'fuelstock' && rec.tank === 'Petrol tank' && rec.litres === 0 && rec.fuelType === 'Petrol', rec);
  await context.close();

  // ---- 6. low tank and offline defaults ----
  state.meter.stock = tanks('LOW - 900 L left (warning at 1,000 L)');
  ({ context, page, dialogs } = await newPhone());
  await openFuel(page);
  const lv2 = await page.evaluate(() => { const b = document.getElementById('fuelTankLevels'); return { text: b.innerText, cls: b.className }; });
  check('low diesel tank: amber box, "(LOW)"', /warn/.test(lv2.cls) && /Diesel tank: 900 L \(LOW\)/.test(lv2.text), lv2);
  await shot(page, '#fuel form', '05-tank-level-low.png');
  await context.close();

  state.meter = null; // the Sheet cannot be reached; an old petrol record from before the meter is on the phone
  ({ context, page, dialogs } = await newPhone([{ type: 'fuel', id: 1, fuelType: 'Petrol', fillSource: 'Farm bowser', date: '2026-12-01', timestamp: '2026-12-01T01:00:00.000Z', openingTotal: '70', closingTotal: '75', litres: '5', syncStatus: 'synced' }]));
  await openFuel(page);
  await page.selectOption('#fuel select[name="fuelType"]', 'Petrol'); await sleep(200);
  s = await st(page);
  check('no Sheet answer: petrol still opens at the built-in starting reading 11 (the 1 Dec record before the meter is ignored)', s.v === '11' && s.ro, s);
  check('  no tank levels box when the Sheet has never answered', (await page.evaluate(() => document.getElementById('fuelTankLevels').style.display)) === 'none');
  await context.close();

  await browser.close(); web.close(); script.close();
  console.log(failures ? failures + ' FAILURE(S)' : 'ALL PASS');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.log('FAIL crash', e); process.exit(1); });
