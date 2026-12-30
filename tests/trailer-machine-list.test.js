'use strict';
/**
 * Diesel trailer (OM30) listed under "Vehicle or machine" on the Diesel & Petrol form (Dec 2026).
 * Serves the local app and a FAKE Apps Script only. NEVER talks to the live Apps Script URL.
 *
 * Run: PLAYWRIGHT_PATH=<playwright folder> node tests/trailer-machine-list.test.js   (screenshots in $TRAILER_OUT or /workspace/trailer-preview)
 */
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const OUT = process.env.TRAILER_OUT || '/workspace/trailer-preview';
const candidates = [process.env.PLAYWRIGHT_PATH, '/usr/local/lib/pnpm/5/.pnpm/playwright@1.63.0-alpha-2026-08-31/node_modules/playwright', '/workspace/kff-work/node_modules/playwright'].filter(Boolean);
let chromium = null;
for (const c of candidates) { try { chromium = require(c).chromium; break; } catch (e) { /* try next */ } }
if (!chromium) { console.log('FAIL Playwright not found'); process.exit(1); }
fs.mkdirSync(OUT, { recursive: true });

let failures = 0;
const check = (name, ok, extra) => { console.log((ok ? 'PASS ' : 'FAIL ') + name + (ok ? '' : '  <-- ' + String(JSON.stringify(extra)).slice(0, 700))); if (!ok) failures++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png' };
const TF = 'Diesel trailer – fill the trailer from the bowser', TO = 'From the diesel trailer (into a machine)';

function staticServer() {
  return http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname); if (p === '/') p = '/index.html';
    const f = path.join(ROOT, p);
    if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end('nf'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-store' }); res.end(fs.readFileSync(f));
  });
}
function fakeScript(state) {
  return http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    const send = (o) => { res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }); res.end(JSON.stringify(o)); };
    if (req.method === 'OPTIONS') { res.writeHead(204, { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' }); return res.end(); }
    if (req.method === 'POST') {
      let body = ''; req.on('data', (c) => (body += c)); req.on('end', () => { let o = {}; try { o = JSON.parse(body); } catch (e) {} state.posts.push(o); send({ status: 'ok', id: o.id, version: 15 }); });
      return;
    }
    const a = u.searchParams.get('action');
    if (a === 'lastmeter') return send({ status: 'ok', version: 15, diesel: state.lastmeter });
    if (a === 'assets') return send({ status: 'ok', version: 15, assets: state.assets || [] });
    send({ status: 'ok', version: 15 });
  });
}
const listen = (s) => new Promise((r) => s.listen(0, '127.0.0.1', () => r(s.address().port)));
const A = (id, name, group, meter) => ({ id, name, group, meter, selectable: 'Y', usesFuel: 'Y', trackService: 'Y', status: 'Active' });
const BASE_ASSETS = [A('T5', 'John Deere 6110M', 'Tractors', 'hours'), A('T7', 'Iseki TG6490', 'Tractors', 'hours'), A('v3', '2018 TOYOTA HILUX', 'Utes & cars', 'km')];

(async () => {
  const web = staticServer(); const webPort = await listen(web);
  const state = { assets: BASE_ASSETS.slice(), posts: [], lastmeter: { closing: 95000, opening: 94900, date: '2026-12-20', timestamp: '2026-12-20T00:00:00.000Z', by: 'Y', suspect: false } };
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
      localStorage.setItem('kinaginSyncUrl', sync); localStorage.setItem('kinaginSyncToken', 'test-only-key'); localStorage.setItem('kinaginSyncManual', '1');
    }, SYNC);
    await page.goto(BASE + '/index.html');
    await sleep(700);
    return { context, page, dialogs };
  }
  const openFuel = async (page) => { await page.evaluate(() => { showHome(); openForm('fuel'); }); await sleep(800); };
  const val = (page, sel) => page.inputValue(sel);
  const vis = (page, sel) => page.evaluate((q) => { const e = document.querySelector(q); return !!e && e.offsetParent !== null; }, sel);
  const vehOpts = (page) => page.evaluate(() => Array.from(document.getElementById('fuelVehicle').options).map((o) => ({ v: o.value, t: o.textContent, hidden: o.hidden || (o.parentElement.tagName === 'OPTGROUP' && o.parentElement.hidden), disabled: o.disabled })));
  const trailerOpts = async (page) => (await vehOpts(page)).filter((o) => /^asset:om30$/i.test(o.v));
  const L = (i, cls) => '#fuelDestLines .dest-line:nth-child(' + (i + 1) + ') ' + cls;
  const prep = (page) => page.evaluate(() => {
    const f = document.querySelector('#fuel form');
    f.elements['operator'].selectedIndex = 1; f.elements['completedBy'].selectedIndex = 1;
    document.getElementById('fuelSignature').dataset.signed = '1';
  });
  const strip = (r) => { const o = Object.assign({}, r); ['id', 'recordId', 'savedOnPhone', 'timestamp', 'savedAt', 'createdAt', 'signature'].forEach((k) => delete o[k]); return o; };

  // ---- A. Assets list WITHOUT OM30: trailer is added ----
  let { context, page, dialogs } = await newPhone();
  await openFuel(page);
  let t = await trailerOpts(page);
  check('Assets without OM30: "2000l Diesel Trailer (OM30)" is in Vehicle or machine, once', t.length === 1 && t[0].t === '2000l Diesel Trailer (OM30)' && !t[0].hidden, t);
  check('note hidden before the trailer is picked', !(await vis(page, '#fuelTrailerPickNote')));
  const destHasTrailer = await page.evaluate(() => { const s = document.querySelector('#fuelDestLines .dest-machine'); return s ? Array.from(s.options).some((o) => /^asset:om30$/i.test(o.value)) : false; });

  await page.selectOption('#fuelVehicle', t[0].v); await sleep(400);
  check('picking the trailer sets Filled from to "Diesel trailer – fill the trailer from the bowser"', (await val(page, '#fuelSource')) === TF, await val(page, '#fuelSource'));
  check('trailer-fill flow: destination machines shown, vehicle box stays visible with the trailer picked', (await vis(page, '#fuelDestBox')) && (await vis(page, '#fuelVehicleBox')) && (await val(page, '#fuelVehicle')) === t[0].v);
  check('bowser meter readings shown and opening auto-filled (95000)', (await vis(page, '#fuelMeterBox')) && (await val(page, '#openingTotal')) === '95000');
  const note = await page.textContent('#fuelTrailerPickNote');
  check('note explains filling the trailer vs filling a machine from the trailer', (await vis(page, '#fuelTrailerPickNote')) && /Filling the diesel trailer: add the machines this diesel is going to below/.test(note) && /From the diesel trailer \(into a machine\)/.test(note), note);
  check('single km/hours boxes hidden for the trailer fill (readings are per machine)', !(await vis(page, '#fuelKmBox')) && !(await vis(page, '#fuelHoursBox')));

  await page.evaluate(() => { document.activeElement && document.activeElement.blur(); window.scrollTo(0, 0); }); await sleep(200);
  const hdr = await page.evaluate(() => { const h = document.querySelector('header').getBoundingClientRect(); const f = document.querySelector('#fuel form').getBoundingClientRect(); const u = document.getElementById('updateBar'); return { hb: h.bottom, ft: f.top, upd: u ? getComputedStyle(u).display : 'none' }; });
  check('screenshot: header not covering the form, no update banner', hdr.ft >= hdr.hb - 1 && hdr.upd === 'none', hdr);
  await page.screenshot({ path: OUT + '/01-trailer-picked-in-machine-list.png' });
  await page.evaluate(() => { const h = document.querySelector('header').getBoundingClientRect().height; const top = document.getElementById('fuelSource').getBoundingClientRect().top + window.scrollY; window.scrollTo(0, top - h - 44); }); await sleep(150);
  await page.screenshot({ path: OUT + '/02-trailer-picked-destination-machines.png' });

  // save via the machine-list route
  const tractor = (await page.evaluate(() => Array.from(document.querySelector('#fuelDestLines .dest-machine').options).map((o) => [o.value, o.textContent]))).find((o) => /John Deere 6110M/.test(o[1]));
  await page.selectOption(L(0, '.dest-machine'), tractor[0]); await page.fill(L(0, '.dest-litres'), '150'); await page.fill(L(0, '.dest-reading'), '2500');
  await page.fill('#closingTotal', '95150');
  await prep(page);
  let n = state.posts.length;
  await page.click('#fuel button[type="submit"]'); await sleep(1000);
  const viaList = state.posts[state.posts.length - 1];
  check('saved through the machine-list route', state.posts.length === n + 1 && dialogs.length === 0, { n: state.posts.length - n, d: dialogs });
  await openFuel(page);
  check('after saving, reopening the form: trailer not picked, note hidden, vehicle box shown', (await val(page, '#fuelVehicle')) !== t[0].v && !(await vis(page, '#fuelTrailerPickNote')) && (await vis(page, '#fuelVehicleBox')) && (await val(page, '#fuelSource')) === 'Farm bowser', [await val(page, '#fuelVehicle'), await val(page, '#fuelSource')]);
  await context.close();

  // same fill via Filled from (today's way)
  ({ context, page, dialogs } = await newPhone());
  await openFuel(page);
  await page.selectOption('#fuelSource', TF); await sleep(300);
  check('via Filled from: vehicle box hidden as before', !(await vis(page, '#fuelVehicleBox')));
  await page.selectOption(L(0, '.dest-machine'), tractor[0]); await page.fill(L(0, '.dest-litres'), '150'); await page.fill(L(0, '.dest-reading'), '2500');
  await page.fill('#closingTotal', '95150');
  await prep(page);
  n = state.posts.length;
  await page.click('#fuel button[type="submit"]'); await sleep(1000);
  const viaSource = state.posts[state.posts.length - 1];
  check('saved through Filled from', state.posts.length === n + 1, state.posts.length - n);
  const a1 = strip(viaList || {}), a2 = strip(viaSource || {});
  const diffs = Object.keys(Object.assign({}, a1, a2)).filter((k) => JSON.stringify(a1[k]) !== JSON.stringify(a2[k]));
  check('record from the machine-list route is identical to the Filled from route (same stock maths)', diffs.length === 0 && a1.fillSource === TF && /trailer filled from the bowser/.test(a1.dieselTrailer) && a1.assetId === 'T5', { diffs, a1, a2 });
  await context.close();

  // ---- B. trailer picked, then Filled from changed to "From the diesel trailer" -> blocked ----
  ({ context, page, dialogs } = await newPhone());
  await openFuel(page);
  t = await trailerOpts(page);
  await page.selectOption('#fuelVehicle', t[0].v); await sleep(300);
  await page.selectOption('#fuelSource', TO); await sleep(300);
  check('changed to TRAILER_OUT: vehicle box shown with the trailer still picked', (await vis(page, '#fuelVehicleBox')) && (await val(page, '#fuelVehicle')) === t[0].v);
  await prep(page); await page.fill('#fuelLitres', '40');
  await page.evaluate(() => { const h = document.getElementById('fuelHours'); if (!h.disabled && h.offsetParent) h.value = '10'; });
  n = state.posts.length; dialogs.length = 0;
  await page.click('#fuel button[type="submit"]'); await sleep(600);
  check('trailer + "From the diesel trailer" is blocked with a clear message', state.posts.length === n && dialogs.some((m) => /cannot be filled from itself/.test(m)), { posts: state.posts.length - n, dialogs });
  await page.screenshot({ path: OUT + '/03-trailer-from-itself-blocked.png' });
  // fix: switch back to trailer fill and save
  await page.selectOption('#fuelSource', TF); await sleep(300);
  await page.selectOption(L(0, '.dest-machine'), tractor[0]); await page.fill(L(0, '.dest-litres'), '100'); await page.fill(L(0, '.dest-reading'), '2510');
  await page.fill('#closingTotal', '95250');
  n = state.posts.length;
  await page.click('#fuel button[type="submit"]'); await sleep(1000);
  check('switching back to the trailer fill saves normally', state.posts.length === n + 1 && state.posts[state.posts.length - 1].fillSource === TF, state.posts.length - n);

  // picking the trailer while "From the diesel trailer" is selected switches to the trailer fill
  await openFuel(page);
  await page.selectOption('#fuelSource', TO); await sleep(200);
  await page.selectOption('#fuelVehicle', t[0].v); await sleep(300);
  check('picking the trailer while TRAILER_OUT was selected switches Filled from to the trailer fill', (await val(page, '#fuelSource')) === TF);

  // a machine filled from the trailer still works (TRAILER_OUT with a real machine)
  await openFuel(page);
  await page.selectOption('#fuelSource', TO); await sleep(200);
  const iseki = (await vehOpts(page)).find((o) => /Iseki/.test(o.t));
  await page.selectOption('#fuelVehicle', iseki.v); await sleep(200);
  await prep(page); await page.fill('#fuelLitres', '40'); await page.fill('#fuelHours', '4700');
  n = state.posts.length; dialogs.length = 0;
  await page.click('#fuel button[type="submit"]'); await sleep(1000);
  check('machine filled from the trailer still saves (Iseki, TRAILER_OUT)', state.posts.length === n + 1 && /diesel from the trailer into the machine/.test(state.posts[state.posts.length - 1].dieselTrailer), dialogs);

  // Petrol: trailer hidden
  await openFuel(page);
  await page.selectOption('#fuel form select[name="fuelType"]', 'Petrol'); await sleep(300);
  t = await trailerOpts(page);
  check('Petrol: diesel trailer hidden in Vehicle or machine', t.length === 1 && t[0].hidden && t[0].disabled, t);
  await page.selectOption('#fuel form select[name="fuelType"]', 'Diesel'); await sleep(300);
  t = await trailerOpts(page);
  check('back to Diesel: trailer shown again', t.length === 1 && !t[0].hidden && !t[0].disabled, t);
  await context.close();

  // ---- C. Assets list WITH OM30: not duplicated ----
  state.assets = BASE_ASSETS.concat([A('OM30', '2000l Diesel Trailer', 'Trailers & implements', 'none')]);
  ({ context, page, dialogs } = await newPhone());
  await openFuel(page);
  t = await trailerOpts(page);
  check('Assets with OM30: trailer listed once, labelled "2000l Diesel Trailer (OM30)"', t.length === 1 && t[0].t === '2000l Diesel Trailer (OM30)', t);
  await page.selectOption('#fuelVehicle', t[0].v); await sleep(300);
  check('Assets with OM30: picking it still sets the trailer fill', (await val(page, '#fuelSource')) === TF && (await vis(page, '#fuelDestBox')));
  await page.evaluate(() => { document.activeElement && document.activeElement.blur(); window.scrollTo(0, 0); }); await sleep(150);
  await page.screenshot({ path: OUT + '/04-trailer-picked-assets-include-om30.png' });
  await context.close();


  // ---- D. Chris: every trailer fill must say which machine(s) and how many litres each gets ----
  state.assets = BASE_ASSETS.slice();
  ({ context, page, dialogs } = await newPhone());
  for (const route of ['machine list', 'Filled from']) {
    await openFuel(page);
    t = await trailerOpts(page);
    if (route === 'machine list') await page.selectOption('#fuelVehicle', t[0].v);
    else await page.selectOption('#fuelSource', TF);
    await sleep(300);
    await prep(page);
    const openNow = Number(await val(page, '#openingTotal'));
    await page.fill('#closingTotal', String(openNow + 150));
    const req = () => page.evaluate(() => Array.from(document.querySelectorAll('#fuelDestLines .dest-line')).map((d) => ({ m: d.querySelector('.dest-machine').required, l: d.querySelector('.dest-litres').required })));
    let rq = await req();
    check(route + ': one destination line, machine and litres both required', (await val(page, '#fuelSource')) === TF && rq.length === 1 && rq[0].m && rq[0].l, rq);
    const blocked = async (label, re) => {
      const before = state.posts.length; dialogs.length = 0;
      await page.click('#fuel button[type="submit"]'); await sleep(500);
      const invalid = await page.evaluate(() => Array.from(document.querySelectorAll('#fuelDestLines .dest-machine, #fuelDestLines .dest-litres')).some((e) => !e.checkValidity()));
      check(route + ': ' + label, state.posts.length === before && (invalid || dialogs.some((m) => re.test(m))), { posts: state.posts.length - before, invalid, dialogs });
    };
    await blocked('no machine and no litres: cannot save', /machine|litres/i);
    await page.selectOption(L(0, '.dest-machine'), tractor[0]); await sleep(150);
    await blocked('machine chosen but no litres: cannot save', /litres/i);
    await page.fill(L(0, '.dest-reading'), '2520');
    await page.fill(L(0, '.dest-litres'), '0');
    const zero = await page.evaluate(() => destLinesProblem(document.querySelector('#fuel form')).problem);
    check(route + ': 0 litres is refused ("more than 0")', /more than 0/.test(zero), zero);
    await blocked('0 litres: cannot save', /more than 0|litres/i);
    await page.fill(L(0, '.dest-litres'), '60');
    await page.click('#fuelDestAdd'); await sleep(200);
    rq = await req();
    check(route + ': added second line also requires machine and litres', rq.length === 2 && rq[1].m && rq[1].l, rq);
    await blocked('second line empty: cannot save', /machine|litres/i);
    const iseki2 = (await page.evaluate(() => Array.from(document.querySelector('#fuelDestLines .dest-machine').options).map((o) => [o.value, o.textContent]))).find((o) => /Iseki/.test(o[1]));
    await page.selectOption(L(1, '.dest-machine'), iseki2[0]); await sleep(150);
    await blocked('second line machine chosen but no litres: cannot save', /litres/i);
    await page.fill(L(1, '.dest-litres'), '30'); await page.check(L(1, '.dest-nometer')); await sleep(150);
    const before = state.posts.length; dialogs.length = 0;
    await page.click('#fuel button[type="submit"]'); await sleep(1000);
    const saved = state.posts[state.posts.length - 1];
    check(route + ': two complete lines save; litres not matching the bowser fill is flagged, not blocked', state.posts.length === before + 1 && saved.destinations.length === 2 && /^Litres split doesn't match fill/.test(saved.litresSplitCheck) && dialogs.length === 0, { posts: state.posts.length - before, f: saved && saved.litresSplitCheck, d: dialogs });
  }
  await context.close();

  await browser.close(); web.close(); script.close();
  console.log(failures ? failures + ' FAILURE(S)' : 'ALL PASS');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.log('FAIL crash', e); process.exit(1); });
