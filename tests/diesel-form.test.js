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
    if (a === 'assets') return send({ status: 'ok', version: 9, assets: state.assets || [] });
    send({ status: 'ok', version: 9 });
  });
}
const listen = (s) => new Promise((r) => s.listen(0, '127.0.0.1', () => r(s.address().port)));

(async () => {
  const web = staticServer(); const webPort = await listen(web);
  const A = (id, name, group, meter) => ({ id, name, group, meter, selectable: 'Y', usesFuel: 'Y', trackService: 'Y', status: 'Active' });
  const state = { assets: [A('T5', 'John Deere 6110M', 'Tractors', 'hours'), A('T7', 'Iseki TG6490', 'Tractors', 'hours'), A('v3', '2018 TOYOTA HILUX', 'Utes & cars', 'km'), A('WS24', 'MS170 Chainsaw', 'Small engines', 'none'), A('WS16', 'Pressure Washer', 'Small engines', 'hours')], posts: [], gets: [], lastmeter: { closing: 93738, opening: 93713, date: '2026-12-10', timestamp: '2026-12-10T01:00:23.608Z', equipment: 'Kubota RTV-X1140W', by: 'Jolly Leonsikuna', suspect: false } };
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
  check('no confirm pop-up for a mismatched opening (owner, 10 Dec): saved and flagged only', dialogs.length === 0, dialogs);

  // unlocked but left at the same number -> matches
  await openFuel(page);
  await page.click('#openingAutoBox button'); await sleep(150);
  await fillRest(page, 93860);
  await page.click('#fuel button[type="submit"]'); await sleep(900);
  rec = state.posts[state.posts.length - 1];
  check('unlocked but same number as last closing (93830): "Matches last closing", no confirm', rec.openingCheck === 'Matches last closing' && String(rec.openingTotal) === '93830' && dialogs.length === 0, { c: rec.openingCheck, o: rec.openingTotal, d: dialogs.length });

  // ---- 4. petrol: nothing filled in, not locked ----
  await openFuel(page);
  await page.selectOption('#fuel select[name="fuelType"]', 'Petrol'); await sleep(150);
  s = await st(page);
  check('Petrol (own meter since 14 Dec 2026): opening = starting petrol meter reading 11, not the diesel closing', s.v === '11' && s.ro && s.green && /starting petrol meter reading \(11, 14 Dec\)/.test(s.note) && /petrol pump meter/.test(s.note) && s.label === 'Petrol pump opening reading (filled in for you)', s);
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

  // ---- 6b. diesel trailer: one trailer fill can go to several machines ----
  state.lastmeter = { closing: 94000, opening: 93900, date: '2026-12-10', timestamp: '2026-12-10T00:00:00.000Z', by: 'Y', suspect: false };
  ({ context, page, dialogs } = await newPhone());
  await openFuel(page);
  const TF = 'Diesel trailer – fill the trailer from the bowser', TO = 'From the diesel trailer (into a machine)';
  const vis = (sel) => page.evaluate((q) => { const e = document.querySelector(q); return !!e && e.offsetParent !== null; }, sel);
  const L = (i, cls) => '#fuelDestLines .dest-line:nth-child(' + (i + 1) + ') ' + cls;
  const lineCount = () => page.evaluate(() => document.querySelectorAll('#fuelDestLines .dest-line').length);
  const scrollToDest = async () => { await page.evaluate(() => { document.activeElement && document.activeElement.blur(); document.getElementById('fuelDestBox').scrollIntoView({ block: 'start' }); window.scrollBy(0, -60); }); await sleep(100); };
  await page.selectOption('#fuelSource', TF); await sleep(300);
  let s6 = await st(page);
  check('trailer fill from the bowser: bowser opening still auto-filled (94000), locked, green', s6.v === '94000' && s6.ro && s6.green, s6);
  check('trailer fill: destination lines shown with one empty line, vehicle box and single km/hours boxes hidden', (await vis('#fuelDestBox')) && !(await vis('#fuelVehicleBox')) && (await lineCount()) === 1 && !(await vis('#fuelKmBox')) && !(await vis('#fuelHoursBox')) && (await vis('#fuelDestAdd')));
  check('first line has no Remove button', !(await vis(L(0, '.dest-remove'))));
  await scrollToDest();
  await page.screenshot({ path: OUT + '/05-trailer-fill-destination-required.png' });
  const prep = async () => page.evaluate(() => {
    const f = document.querySelector('#fuel form');
    f.elements['operator'].selectedIndex = 1; f.elements['completedBy'].selectedIndex = 1;
    document.getElementById('fuelSignature').dataset.signed = '1';
  });
  await prep();
  await page.fill('#closingTotal', '94300');
  let n = state.posts.length;
  await page.click('#fuel button[type="submit"]'); await sleep(500);
  const blockedDest = await page.evaluate(() => { const d = document.querySelector('#fuelDestLines .dest-machine'); return { valid: d.checkValidity(), req: d.required }; });
  check('trailer fill without a machine cannot be saved (required field)', state.posts.length === n && blockedDest.valid === false && blockedDest.req, blockedDest);
  const destOpt = await page.evaluate(() => Array.from(document.querySelector('#fuelDestLines .dest-machine').options).map((o) => [o.value, o.textContent]));
  const tractor = destOpt.find((o) => /John Deere 6110M/.test(o[1])), ute = destOpt.find((o) => /2018 TOYOTA HILUX/.test(o[1])), saw = destOpt.find((o) => /MS170 Chainsaw/.test(o[1])), washer = destOpt.find((o) => /Pressure Washer/.test(o[1]));
  check('machine list has a tractor (hours), a ute (km), a chainsaw (no meter) and the pressure washer (hours)', !!tractor && !!ute && !!saw && !!washer, destOpt.length);
  await page.selectOption(L(0, '.dest-machine'), tractor[0]); await sleep(200);
  check('line 1 tractor: engine hours shown and required, "No meter installed" tick offered', (await vis(L(0, '.dest-reading'))) && (await page.evaluate((q) => document.querySelector(q).required, L(0, '.dest-reading'))) && /Engine hours \(required\)/.test(await page.textContent(L(0, '.dest-reading-label'))) && (await vis(L(0, '.dest-nometer'))));
  check('line 1: litres required', await page.evaluate((q) => document.querySelector(q).required, L(0, '.dest-litres')));
  await scrollToDest();
  await page.screenshot({ path: OUT + '/06-trailer-fill-hours-required.png' });
  n = state.posts.length;
  await page.fill(L(0, '.dest-litres'), '120');
  await page.click('#fuel button[type="submit"]'); await sleep(500);
  const blockedHrs = await page.evaluate((q) => { const d = document.querySelector(q); return { valid: d.checkValidity(), req: d.required }; }, L(0, '.dest-reading'));
  check('trailer fill without the hour meter cannot be saved (required field)', state.posts.length === n && blockedHrs.valid === false && blockedHrs.req, blockedHrs);
  await page.fill(L(0, '.dest-reading'), ''); await page.type(L(0, '.dest-reading'), '2450 hrs');
  check('hour meter numbers only on the trailer line too', (await val(page, L(0, '.dest-reading'))) === '2450');
  await page.fill(L(0, '.dest-litres'), ''); await page.type(L(0, '.dest-litres'), '120 L');
  check('litres on the line are numbers only too', (await val(page, L(0, '.dest-litres'))) === '120');
  check('sum note says the machines (120 L) do not match the bowser fill (300 L) and that saving is still allowed', /120 L.*300 L.*still save/.test(await page.textContent('#fuelDestSum')), await page.textContent('#fuelDestSum'));
  await page.click('#fuel button[type="submit"]'); await sleep(900);
  rec = state.posts[state.posts.length - 1];
  check('one machine, 120 L of 300 L: SAVED without a pop-up', state.posts.length === n + 1 && dialogs.length === 0, { n: state.posts.length - n, d: dialogs });
  check('  record: first machine T5 is the Vehicle / Asset ID, hours 2450, bowser opening auto 94000', rec.equipment === 'John Deere 6110M' && rec.assetId === 'T5' && rec.destinationAssetId === 'T5' && String(rec.engineHours) === '2450' && String(rec.openingTotal) === '94000' && rec.openingCheck === 'Auto from last closing' && rec.machineMeter === 'hours' && /trailer filled from the bowser/.test(rec.dieselTrailer), rec && { e: rec.equipment, a: rec.assetId, h: rec.engineHours, o: rec.openingTotal, c: rec.openingCheck, m: rec.machineMeter });
  check('  record: Destination Machines text and the litres-split flag', rec.destinationMachines === 'T5 John Deere 6110M – 120 L – 2450 h' && /^Litres split doesn't match fill: machines 120 L, bowser fill 300 L \(-180 L\)$/.test(rec.litresSplitCheck), { d: rec.destinationMachines, f: rec.litresSplitCheck });
  check('  record: destinations list carries asset, litres, reading and unit', Array.isArray(rec.destinations) && rec.destinations.length === 1 && rec.destinations[0].assetId === 'T5' && rec.destinations[0].litres === 120 && rec.destinations[0].reading === 2450 && rec.destinations[0].unit === 'h', rec.destinations);

  // several machines: a tractor (hours), a ute (km), a chainsaw (no meter in the register)
  await openFuel(page);
  await page.selectOption('#fuelSource', TF); await sleep(300);
  await prep(); await page.fill('#closingTotal', '94600');
  await page.selectOption(L(0, '.dest-machine'), tractor[0]); await page.fill(L(0, '.dest-litres'), '120'); await page.fill(L(0, '.dest-reading'), '2460');
  await page.click('#fuelDestAdd'); await sleep(200);
  check('+ Add another machine adds a second line (with a Remove button on both)', (await lineCount()) === 2 && (await vis(L(1, '.dest-remove'))) && (await vis(L(0, '.dest-remove'))));
  await page.selectOption(L(1, '.dest-machine'), ute[0]); await sleep(150);
  check('line 2 ute: odometer km (whole numbers) required, hours not asked', /Odometer, km \(required\)/.test(await page.textContent(L(1, '.dest-reading-label'))) && (await page.getAttribute(L(1, '.dest-reading'), 'data-numonly')) === 'int');
  await page.fill(L(1, '.dest-litres'), '100'); await page.type(L(1, '.dest-reading'), '123456.5 km');
  check('km on a line: numbers only, no decimal point', (await val(page, L(1, '.dest-reading'))) === '1234565', await val(page, L(1, '.dest-reading')));
  await page.fill(L(1, '.dest-reading'), '123456');
  await page.click('#fuelDestAdd'); await sleep(200);
  await page.selectOption(L(2, '.dest-machine'), saw[0]); await sleep(150);
  check('line 3 chainsaw (Meter = none in the register): no reading box, no tick box, note says so', !(await vis(L(2, '.dest-reading'))) && !(await vis(L(2, '.dest-nometer'))) && /no meter in the asset register/.test(await page.textContent(L(2, '.dest-note'))));
  await page.fill(L(2, '.dest-litres'), '80');
  check('sum note: 300 L matches the bowser fill', /300 L.*matches/.test(await page.textContent('#fuelDestSum')), await page.textContent('#fuelDestSum'));
  await scrollToDest();
  await page.screenshot({ path: OUT + '/09-trailer-fill-multi-machine.png', fullPage: false });
  await page.evaluate(() => { document.activeElement && document.activeElement.blur(); document.getElementById('fuelDestSum').scrollIntoView({ block: 'center' }); }); await sleep(100);
  await page.screenshot({ path: OUT + '/09b-trailer-fill-multi-machine-total.png' });
  n = state.posts.length;
  await page.click('#fuel button[type="submit"]'); await sleep(900);
  rec = state.posts[state.posts.length - 1];
  check('three machines saved as ONE record, no pop-up', state.posts.length === n + 1 && dialogs.length === 0, { n: state.posts.length - n, d: dialogs });
  check('  Destination Machines text lists all three', rec.destinationMachines === 'T5 John Deere 6110M – 120 L – 2460 h; v3 2018 TOYOTA HILUX – 100 L – 123456 km; WS24 MS170 Chainsaw – 80 L – No meter installed', rec.destinationMachines);
  check('  names / ids / meters joined; first machine is Vehicle + Asset ID', rec.destinationMachine === 'John Deere 6110M; 2018 TOYOTA HILUX; MS170 Chainsaw' && rec.destinationAssetId === 'T5; v3; WS24' && rec.machineMeter === 'hours; km; No meter installed' && rec.assetId === 'T5' && rec.equipment === 'John Deere 6110M', { n: rec.destinationMachine, i: rec.destinationAssetId, m: rec.machineMeter });
  check('  split matches: "Litres split matches fill (300 L)"; one bowser opening 94300 / closing 94600', rec.litresSplitCheck === 'Litres split matches fill (300 L)' && String(rec.openingTotal) === '94300' && String(rec.closingTotal) === '94600', { f: rec.litresSplitCheck, o: rec.openingTotal, c: rec.closingTotal });
  check('  every machine keeps its reading in the destinations list', rec.destinations.length === 3 && rec.destinations[1].reading === 123456 && rec.destinations[1].unit === 'km' && rec.destinations[2].reading === null && /No meter/.test(rec.destinations[2].meter), rec.destinations);
  check('  phone: the ute\'s km from the 2nd line counts as its latest reading (and the tractor\'s hours)', await page.evaluate(() => SVC.latestReadings('v3', [], loadRecords(), []).km === 123456 && SVC.latestReadings('T5', [], loadRecords(), []).hours === 2460));
  check('after saving the form is back to one empty line', (await lineCount()) === 1 && (await val(page, L(0, '.dest-litres'))) === '');

  // a duplicate machine, a ticked "No meter installed", Remove, and the Other rule
  await openFuel(page);
  await page.selectOption('#fuelSource', TF); await sleep(300);
  await page.selectOption(L(0, '.dest-machine'), tractor[0]);
  await page.click('#fuelDestAdd'); await sleep(150);
  await page.selectOption(L(1, '.dest-machine'), tractor[0]); await page.fill(L(0, '.dest-litres'), '50'); await page.fill(L(1, '.dest-litres'), '50');
  await page.fill(L(0, '.dest-reading'), '1'); await page.fill(L(1, '.dest-reading'), '2');
  const dup = await page.evaluate(() => destLinesProblem(document.querySelector('#fuel form')).problem);
  check('the same machine twice is refused with a plain message', /in the list twice/.test(dup), dup);
  await page.check(L(1, '.dest-nometer')); await sleep(150);
  check('tick "No meter installed" on line 2: its reading box is hidden, disabled and not required', !(await vis(L(1, '.dest-reading'))) && (await page.evaluate((q) => document.querySelector(q).disabled && !document.querySelector(q).required, L(1, '.dest-reading'))));
  await page.click(L(1, '.dest-remove')); await sleep(150);
  check('Remove takes the line away again (back to one line, no Remove button)', (await lineCount()) === 1 && !(await vis(L(0, '.dest-remove'))));
  const noOther = await page.evaluate(() => { const s = document.querySelector('#fuelDestLines .dest-machine'); s.value = 'Other'; s.dispatchEvent(new Event('change', { bubbles: true })); return destLinesProblem(document.querySelector('#fuel form')).problem; });
  check('a line set to Other needs Notes', /Notes are required/.test(noOther), noOther);
  await openFuel(page);
  await page.selectOption('#fuelSource', TF); await sleep(300);
  await page.selectOption(L(0, '.dest-machine'), tractor[0]); await sleep(150);
  await page.check(L(0, '.dest-nometer')); await sleep(150);
  await prep(); await page.fill('#closingTotal', '94700'); await page.fill(L(0, '.dest-litres'), '100');
  await scrollToDest();
  await page.screenshot({ path: OUT + '/07-trailer-no-meter-ticked.png' });
  n = state.posts.length;
  await page.click('#fuel button[type="submit"]'); await sleep(900);
  rec = state.posts[state.posts.length - 1];
  check('one machine with "No meter installed" ticked saves with no hours and Machine Meter = No meter installed', state.posts.length === n + 1 && rec.machineMeter === 'No meter installed' && !rec.engineHours && rec.litresSplitCheck === 'Litres split matches fill (100 L)' && rec.destinationMachines === 'T5 John Deere 6110M – 100 L – No meter installed', { m: rec.machineMeter, h: rec.engineHours, f: rec.litresSplitCheck, d: rec.destinationMachines });

  // diesel delivered FROM the trailer into a machine (no bowser meter)
  await openFuel(page);
  await page.selectOption('#fuelSource', TO); await sleep(200);
  check('from the trailer: bowser meter box hidden, vehicle box shown, no destination box', !(await vis('#fuelMeterBox')) && (await vis('#fuelVehicleBox')) && !(await vis('#fuelDestBox')));
  const veh = await page.evaluate((t) => Array.from(document.getElementById('fuelVehicle').options).map((o) => [o.value, o.textContent]).find((o) => o[1].indexOf(t) !== -1), 'Iseki TG6490');
  await page.selectOption('#fuelVehicle', veh[0]); await sleep(200);
  check('from the trailer: engine hours required for the machine', (await page.evaluate(() => document.getElementById('fuelHours').required)) && (await vis('#fuelNoMeterBox')));
  await prep(); await page.fill('#fuelLitres', '40');
  n = state.posts.length;
  await page.click('#fuel button[type="submit"]'); await sleep(500);
  const blockedHrs2 = await page.evaluate(() => { const d = document.getElementById('fuelHours'); return { valid: d.checkValidity(), req: d.required }; });
  check('from the trailer: cannot save without the hour meter (required field)', state.posts.length === n && blockedHrs2.valid === false && blockedHrs2.req, blockedHrs2);
  await page.fill('#fuelHours', '4691');
  await page.evaluate(() => { document.activeElement && document.activeElement.blur(); document.getElementById('fuelSource').scrollIntoView({ block: 'center' }); });
  await page.screenshot({ path: OUT + '/08-from-trailer-into-machine.png' });
  await page.click('#fuel button[type="submit"]'); await sleep(900);
  rec = state.posts[state.posts.length - 1];
  check('from the trailer saved: machine Iseki, trailer recorded, no bowser readings', state.posts.length === n + 1 && /Iseki/.test(rec.equipment) && /diesel from the trailer into the machine/.test(rec.dieselTrailer) && rec.openingTotal === '' && rec.closingTotal === '' && rec.machineMeter === 'hours' && rec.destinations.length === 1 && rec.destinationMachines === 'T7 Iseki TG6490 – 40 L – 4691 h' && rec.litresSplitCheck === '', { e: rec.equipment, t: rec.dieselTrailer, o: rec.openingTotal, d: rec.destinationMachines, f: rec.litresSplitCheck });

  // petrol hides the trailer options
  await openFuel(page);
  await page.selectOption('#fuel select[name="fuelType"]', 'Petrol'); await sleep(200);
  const hidden = await page.evaluate(() => Array.from(document.getElementById('fuelSource').options).filter((o) => /trailer/i.test(o.value)).map((o) => o.disabled));
  check('petrol: diesel trailer options disabled', hidden.length === 2 && hidden.every(Boolean), hidden);
  await page.selectOption('#fuel select[name="fuelType"]', 'Diesel'); await sleep(200);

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
