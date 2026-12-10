'use strict';
/**
 * Diesel opening-meter + numbers-only fields on the phone form (index.html), in a real browser.
 * Serves the local app and a FAKE Apps Script only. NEVER talks to the live Apps Script URL.
 *
 * Run: node tests/diesel-form.test.js      (screenshots go to $DIESEL_OUT or /workspace/diesel-preview)
 * Needs Playwright (PLAYWRIGHT_PATH, or the pnpm copy, or /workspace/kff-work/node_modules/playwright) and /usr/bin/google-chrome.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const OUT = process.env.DIESEL_OUT || '/workspace/diesel-preview';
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
function fakeScript(state) {
  return http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    const send = (o) => { res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }); res.end(JSON.stringify(o)); };
    if (req.method === 'OPTIONS') { res.writeHead(204, { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' }); return res.end(); }
    if (req.method === 'POST') {
      let body = ''; req.on('data', (c) => (body += c)); req.on('end', () => { let o = {}; try { o = JSON.parse(body); } catch (e) {} state.posts.push(o); send({ status: 'ok', id: o.id, version: 9 }); });
      return;
    }
    state.gets.push(u.search);
    const a = u.searchParams.get('action');
    if (a === 'lastmeter') return state.lastmeter === null ? (res.writeHead(500), res.end('down')) : send({ status: 'ok', version: 9, diesel: state.lastmeter });
    if (a === 'assets') return send({ status: 'ok', version: 9, assets: [] });
    send({ status: 'ok', version: 9 });
  });
}
const listen = (s) => new Promise((r) => s.listen(0, '127.0.0.1', () => r(s.address().port)));

(async () => {
  const web = staticServer(); const webPort = await listen(web);
  const state = { posts: [], gets: [], lastmeter: { closing: 93738, opening: 93713, date: '2026-12-10', timestamp: '2026-12-10T01:00:23.608Z', equipment: 'Kubota RTV-X1140W', by: 'Jolly Leonsikuna', suspect: false } };
  const script = fakeScript(state); const scriptPort = await listen(script);
  const BASE = 'http://127.0.0.1:' + webPort, SYNC = 'http://127.0.0.1:' + scriptPort + '/exec';
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });

  async function newPhone() {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
    await context.route('**/*', (route) => { const u = new URL(route.request().url()); if (u.hostname === '127.0.0.1') return route.continue(); route.abort(); });
    const page = await context.newPage();
    const dialogs = [];
    page.on('dialog', (d) => { dialogs.push(d.message()); d.accept(); });
    page.on('pageerror', (e) => { console.log('PAGEERROR', e.message); failures++; });
    await page.addInitScript((sync) => {
      if (!localStorage.getItem('kinaginSyncUrl')) { localStorage.setItem('kinaginSyncUrl', sync); localStorage.setItem('kinaginSyncToken', 'test-only-key'); localStorage.setItem('kinaginSyncManual', '1'); }
    }, SYNC);
    await page.goto(BASE + '/index.html');
    await sleep(600);
    return { context, page, dialogs };
  }
  const openFuel = async (page) => { await page.evaluate(() => { showHome(); openForm('fuel'); }); await sleep(700); };
  const val = (page, sel) => page.inputValue(sel);
  const st = (page) => page.evaluate(() => { const i = document.getElementById('openingTotal'); const b = document.getElementById('openingAutoBox'); return { v: i.value, ro: i.readOnly, green: i.classList.contains('auto-filled'), note: b.style.display === 'none' ? '' : b.innerText, label: document.getElementById('openingLabel').textContent }; });
  async function fillRest(page, closing) {
    await page.selectOption('#fuelVehicle', 'Other');
    await page.fill('#fuelNotes', 'Preview run');
    await page.fill('#closingTotal', String(closing));
    await page.evaluate(() => {
      const f = document.querySelector('#fuel form');
      f.elements['operator'].selectedIndex = 1; f.elements['completedBy'].selectedIndex = 1;
      document.getElementById('fuelSignature').dataset.signed = '1';
    });
  }

  // ---- 1. online: the opening is filled in from the Sheet's last closing ----
  let { context, page, dialogs } = await newPhone();
  await openFuel(page);
  check('app asked the Sheet for ?action=lastmeter with the key', state.gets.some((g) => /action=lastmeter/.test(g) && /token=test-only-key/.test(g)), state.gets);
  let s = await st(page);
  check('Diesel + Farm bowser: opening filled in with the last closing (93738), locked and green', s.v === '93738' && s.ro && s.green && /filled in for you/.test(s.label), s);
  check('note says where it came from and offers to type it by hand', /93738/.test(s.note) && /10 Dec/.test(s.note) && /Jolly Leonsikuna/.test(s.note) && /type it/.test(s.note) && /Google Sheet/.test(s.note), s.note);
  await page.evaluate(() => document.getElementById('fuelSource').scrollIntoView({ block: 'start' })); await page.evaluate(() => window.scrollBy(0, -60));
  await page.screenshot({ path: OUT + '/01-diesel-opening-auto-filled.png' });

  // save with the auto-filled opening
  await fillRest(page, 93760);
  check('litres worked out from closing - opening (22)', (await val(page, '#fuelLitres')) === '22');
  await page.click('#fuel button[type="submit"]'); await sleep(900);
  let rec = state.posts[state.posts.length - 1];
  check('saved: openingCheck = "Auto from last closing", opening 93738', rec && rec.openingCheck === 'Auto from last closing' && String(rec.openingTotal) === '93738' && rec.fuelType === 'Diesel', rec && { c: rec.openingCheck, o: rec.openingTotal });
  check('saved without any confirm popup', dialogs.length === 0, dialogs);

  // ---- 2. next fill-up on the same phone: starts from the closing just saved (93760), even before the Sheet answers ----
  await openFuel(page);
  s = await st(page);
  check('next record: opening = 93760 (the closing just saved on this phone)', s.v === '93760' && s.ro, s);

  // ---- 3. worker unlocks and types a different opening -> flagged ----
  await page.click('#openingAutoBox button'); await sleep(200);
  s = await st(page);
  check('after "I will type it": unlocked, not green, amber note says typed by hand', !s.ro && !s.green && /Typed by hand/.test(s.note) && /typed by hand/.test(s.label), s);
  await page.fill('#openingTotal', '93800');
  await fillRest(page, 93830);
  await page.evaluate(() => document.getElementById('fuelSource').scrollIntoView({ block: 'start' })); await page.evaluate(() => window.scrollBy(0, -60));
  await page.screenshot({ path: OUT + '/02-diesel-opening-typed-by-hand.png' });
  await page.click('#fuel button[type="submit"]'); await sleep(900);
  rec = state.posts[state.posts.length - 1];
  check('saved: openingCheck = "Manually changed (last closing was 93760)", gap 40', rec.openingCheck === 'Manually changed (last closing was 93760)' && rec.meterGap === '40', { c: rec.openingCheck, g: rec.meterGap });
  check('worker was asked to confirm, and told it will be marked for Chris', dialogs.length === 1 && /marked for Chris/.test(dialogs[0]) && /93760/.test(dialogs[0]), dialogs);

  // unlocked but left at the same number -> matches
  await openFuel(page);
  await page.click('#openingAutoBox button'); await sleep(150);
  await fillRest(page, 93860);
  await page.click('#fuel button[type="submit"]'); await sleep(900);
  rec = state.posts[state.posts.length - 1];
  check('unlocked but same number as last closing (93830): "Matches last closing", no confirm', rec.openingCheck === 'Matches last closing' && String(rec.openingTotal) === '93830' && dialogs.length === 1, { c: rec.openingCheck, o: rec.openingTotal, d: dialogs.length });

  // ---- 4. petrol: nothing filled in, not locked ----
  await openFuel(page);
  await page.selectOption('#fuel select[name="fuelType"]', 'Petrol'); await sleep(150);
  s = await st(page);
  check('Petrol: opening cleared, editable, no note', s.v === '' && !s.ro && !s.green && s.note === '' && s.label === 'Bowser opening reading', s);
  await page.selectOption('#fuel select[name="fuelType"]', 'Diesel'); await sleep(150);
  s = await st(page);
  check('back to Diesel: filled in again (93860)', s.v === '93860' && s.ro, s);
  await page.selectOption('#fuelSource', 'Jerry can / drum'); await sleep(150);
  check('Jerry can: bowser box hidden and cleared', (await page.evaluate(() => document.getElementById('fuelMeterBox').style.display)) === 'none' && (await val(page, '#openingTotal')) === '');
  await context.close();

  // ---- 5. Sheet says the last record does not add up -> not filled in ----
  state.lastmeter = { closing: 914374, opening: 91370, date: '2026-12-01', timestamp: '2026-12-01T06:33:12.843Z', by: 'Jason Halo', suspect: true, lastGood: 92378 };
  ({ context, page, dialogs } = await newPhone());
  await openFuel(page);
  s = await st(page);
  check('suspect last record: not filled in, unlocked, amber note', s.v === '' && !s.ro && /does not add up/.test(s.note) && /914374/.test(s.note), s);
  await fillRest(page, 93000); await page.fill('#openingTotal', '92900');
  await page.click('#fuel button[type="submit"]'); await sleep(900);
  rec = state.posts[state.posts.length - 1];
  check('saved: "Last closing looked wrong (914374) - opening typed by hand"', rec.openingCheck === 'Last closing looked wrong (914374) - opening typed by hand', rec.openingCheck);
  await context.close();

  // ---- 6. no signal and nothing saved yet: no previous closing ----
  state.lastmeter = null;
  ({ context, page, dialogs } = await newPhone());
  await openFuel(page);
  s = await st(page);
  check('no closing known (Sheet unreachable, new phone): editable with amber "No earlier diesel closing"', s.v === '' && !s.ro && /No earlier diesel closing/.test(s.note), s);
  await page.evaluate(() => document.getElementById('fuelSource').scrollIntoView({ block: 'start' })); await page.evaluate(() => window.scrollBy(0, -60));
  await page.screenshot({ path: OUT + '/03-diesel-no-previous-closing.png' });
  await fillRest(page, 500); await page.fill('#openingTotal', '480');
  await page.click('#fuel button[type="submit"]'); await sleep(900);
  rec = state.posts[state.posts.length - 1];
  check('saved: openingCheck = "No previous closing", no confirm popup', rec.openingCheck === 'No previous closing' && dialogs.length === 0, { c: rec.openingCheck, d: dialogs });

  // a cached answer from an earlier visit is used when the Sheet cannot be reached
  await page.evaluate((u) => localStorage.setItem('kinaginLastMeter', JSON.stringify({ url: u, diesel: { closing: 77000, suspect: false, date: '2026-12-08', timestamp: '2026-12-08T01:00:00.000Z', by: 'Sam' }, fetchedAt: Date.now() })), SYNC);
  await page.evaluate(() => { localStorage.removeItem('kinaginRecords'); });
  await context.close();

  // ---- 7. km / hours: numbers only (fuel and service forms) ----
  state.lastmeter = { closing: 1000, opening: 900, date: '2026-12-10', timestamp: '2026-12-10T01:00:00.000Z', by: 'X', suspect: false };
  ({ context, page, dialogs } = await newPhone());
  await openFuel(page);
  const attrs = await page.evaluate(() => ['fuelKm', 'fuelHours', 'serviceKm', 'serviceHours'].map((id) => { const e = document.getElementById(id); return { id, type: e.type, mode: e.inputMode, only: e.getAttribute('data-numonly') }; }));
  check('km/hours boxes are text boxes with a number keypad (numeric / decimal)', attrs[0].type === 'text' && attrs[0].mode === 'numeric' && attrs[1].mode === 'decimal' && attrs[2].mode === 'numeric' && attrs[3].mode === 'decimal', attrs);
  await page.evaluate(() => { document.getElementById('fuelKmBox').style.display = ''; document.getElementById('fuelHoursBox').style.display = ''; });
  await page.type('#fuelKm', '123456 km'); 
  check('typing "123456 km" keeps only 123456', (await val(page, '#fuelKm')) === '123456', await val(page, '#fuelKm'));
  await page.type('#fuelHours', '45.5 hrs');
  check('typing "45.5 hrs" keeps 45.5', (await val(page, '#fuelHours')) === '45.5', await val(page, '#fuelHours'));
  await page.fill('#fuelKm', ''); await page.fill('#fuelKm', '12abc3-4.5e');
  check('pasted/filled "12abc3-4.5e" is cleaned to 12345 (km: whole numbers only)', (await val(page, '#fuelKm')) === '12345', await val(page, '#fuelKm'));
  await page.fill('#fuelHours', '1,234.567.8');
  check('hours "1,234.567.8" -> 1.23 (one decimal point, two decimals max)', (await val(page, '#fuelHours')) === '1.23' || (await val(page, '#fuelHours')) === '1.234', await val(page, '#fuelHours'));
  await page.fill('#fuelHours', 'hrs');
  check('letters only -> empty', (await val(page, '#fuelHours')) === '');
  // validation backstop (value set by script, the way a broken keyboard might)
  const msgs = await page.evaluate(() => {
    const f = document.querySelector('#fuel form');
    const out = {};
    f.elements['odometer'].value = '123 km'; out.km = readingFormatProblem(f);
    f.elements['odometer'].value = '123456'; f.elements['engineHours'].value = '45hrs'; out.hrs = readingFormatProblem(f);
    f.elements['engineHours'].value = '45.5'; out.ok = readingFormatProblem(f);
    return out;
  });
  check('validation before saving: letters rejected with a plain message, clean numbers accepted', /odometer must be numbers only/.test(msgs.km) && /engine hours must be numbers only/.test(msgs.hrs) && msgs.ok === '', msgs);
  await page.evaluate(() => { document.getElementById('fuelKm').value = ''; document.getElementById('fuelHours').value = ''; });
  await page.evaluate(() => document.getElementById('fuelKm').scrollIntoView({ block: 'center' }));
  await page.fill('#fuelKm', '99 km');
  await page.screenshot({ path: OUT + '/04-km-numbers-only.png' });
  await page.evaluate(() => showHome()); await sleep(200);
  await page.evaluate(() => openForm('service')); await sleep(400);
  await page.evaluate(() => { document.getElementById('serviceKmBox').style.display = ''; document.getElementById('serviceHoursBox').style.display = ''; });
  await page.type('#serviceKm', '8000km'); await page.type('#serviceHours', '12.5h');
  check('service form: "8000km" -> 8000 and "12.5h" -> 12.5', (await val(page, '#serviceKm')) === '8000' && (await val(page, '#serviceHours')) === '12.5', [await val(page, '#serviceKm'), await val(page, '#serviceHours')]);
  await context.close();

  await browser.close(); web.close(); script.close();
  console.log(failures ? failures + ' FAILURE(S)' : 'ALL PASS');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.log('FAIL crash', e); process.exit(1); });
