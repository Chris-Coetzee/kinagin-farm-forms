'use strict';
/**
 * ICA-30 forms, home-page categories, Manager / Locked forms tile and the visitor form, in a real browser.
 * Serves the local app and a FAKE Apps Script only. NEVER talks to the live Apps Script URL.
 *
 * Run: node tests/ica30-form.test.js      (screenshots go to $ICA30_OUT or /workspace/ica30-preview)
 * Needs Playwright (PLAYWRIGHT_PATH, or the pnpm copy, or /workspace/kff-work/node_modules/playwright) and /usr/bin/google-chrome.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const OUT = process.env.ICA30_OUT || '/workspace/ica30-preview';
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

const crypto = require('crypto');
const SALT = 'test-salt';
const hash = (name, pin) => crypto.createHash('sha256').update(SALT + ':' + name.trim().toLowerCase() + ':' + pin, 'utf8').digest('hex');

function fakeScript(state) {
  return http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    const send = (o) => { res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }); res.end(JSON.stringify(o)); };
    if (req.method === 'OPTIONS') { res.writeHead(204, { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' }); return res.end(); }
    if (req.method === 'POST') {
      let body = ''; req.on('data', (c) => (body += c)); req.on('end', () => { let o = {}; try { o = JSON.parse(body); } catch (e) {} state.posts.push(o); send({ status: 'ok', id: o.id, version: 11 }); });
      return;
    }
    state.gets.push(u.search);
    const a = u.searchParams.get('action');
    if (a === 'users') return send({ status: 'ok', version: 11, salt: SALT, users: [
      { name: 'Chris Coetzee', role: 'admin', ica: true, hash: hash('Chris Coetzee', '1111') },
      { name: 'Wayne Taylor', role: 'worker', ica: true, hash: hash('Wayne Taylor', '2222') },
      { name: 'Ken Liang', role: 'worker', ica: false, hash: hash('Ken Liang', '3333') }] });
    if (a === 'ica30lots') {
      const ok = u.searchParams.get('authHash') === hash('Chris Coetzee', '1111') || u.searchParams.get('authHash') === hash('Wayne Taylor', '2222');
      return send(ok ? { status: 'ok', version: 11, lots: [{ lotRef: 'H-20261210-1500', blockRef: '11', cultivar: 'Hass', harvestDate: '2026-12-10', containerIds: '2321-2348', containerCount: '28', containerType: 'Bins', storage: 'Cold room', registerCheck: 'OK' }] } : { status: 'error', code: 'auth' });
    }
    send({ status: 'ok', version: 11 });
  });
}
const listen = (s) => new Promise((r) => s.listen(0, '127.0.0.1', () => r(s.address().port)));

(async () => {
  const web = staticServer(); const webPort = await listen(web);
  const state = { posts: [], gets: [] };
  const script = fakeScript(state); const scriptPort = await listen(script);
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
  await sleep(900);
  const shot = (name, full) => page.screenshot({ path: OUT + '/' + name, fullPage: !!full });
  const visible = (sel) => page.evaluate((s) => { const e = document.querySelector(s); return !!(e && (e.checkVisibility ? e.checkVisibility() : e.offsetParent !== null)); }, sel);
  async function sign(sel) {
    await page.locator(sel).scrollIntoViewIfNeeded();
    const b = await page.locator(sel).boundingBox();
    await page.mouse.move(b.x + 20, b.y + b.height * 0.6); await page.mouse.down();
    for (let i = 1; i <= 12; i++) await page.mouse.move(b.x + 20 + i * (b.width - 40) / 12, b.y + b.height * (0.3 + 0.4 * Math.abs(Math.sin(i))));
    await page.mouse.up();
  }
  async function enterPin(name, pin) {
    await page.selectOption('#pinName', name);
    for (const d of pin) await page.click('#pinPad button[data-key="' + d + '"]');
  }

  // ---- Home page: categories, no locked tiles ----
  const homeIds = await page.evaluate(() => Array.from(document.querySelectorAll('#home .form-card[onclick^="openForm"]')).map((c) => c.getAttribute('onclick').match(/'([^']+)'/)[1]));
  const lockedIds = await page.evaluate(() => LOCKED_FORMS.slice());
  check('home: no locked form tiles on the home page', lockedIds.length === 10 && !homeIds.some((id) => lockedIds.indexOf(id) !== -1), homeIds);
  check('home: every open form is still reachable (16, ids unchanged plus prestart and spraycalc)', ['spray', 'spraycalc', 'insect', 'irrigation', 'fertigation', 'compost', 'harvest', 'packing', 'process', 'prestart', 'fuel', 'service', 'maintenance', 'visitor', 'bait', 'pestsighting'].every((id) => homeIds.indexOf(id) !== -1) && homeIds.length === 16, homeIds);
  check('home: 4 categories + Manager tile', (await page.locator('#home details.home-cat').count()) === 4 && await visible('#managerCard'));
  check('home: categories start closed', !(await visible('#home .form-card[onclick="openForm(\'fuel\')"]')));
  await shot('home-after.png', true);
  await page.click('details[data-cat="fuel"] > summary'); await sleep(200);
  check('home: tapping Fuel & Machinery shows Diesel & Petrol', await visible('#home .form-card[onclick="openForm(\'fuel\')"]'));
  await shot('home-after-category-open.png', true);
  await page.click('details[data-cat="fuel"] > summary');

  // ---- Locked forms cannot be opened without a PIN ----
  await page.evaluate(() => openForm('growerdec')); await sleep(200);
  check('growerdec opened directly -> PIN prompt, form not shown', await visible('#pinOverlay') && !(await visible('#growerdec form')));
  await page.click('#pinOverlay button.secondary').catch(() => {}); await page.evaluate(() => closePinPrompt());

  // ---- Manager tile: worker without access ----
  await page.click('#managerCard'); await sleep(300);
  check('manager tile asks for a PIN', await visible('#pinOverlay') && /Manager \/ Locked forms/.test(await page.textContent('#pinTitle')));
  await enterPin('Ken Liang', '3333'); await page.click('#pinSubmit'); await sleep(200);
  check('worker without access is refused', /not authorised/.test(await page.textContent('#pinMsg')));
  await enterPin('Ken Liang', '9999'); await page.click('#pinSubmit'); await sleep(200);
  check('wrong PIN refused', /Wrong PIN/.test(await page.textContent('#pinMsg')));
  await shot('pin-refused.png');
  // worker with ICA-30 access: sees only the ICA-30 forms
  await enterPin('Wayne Taylor', '2222');
  await shot('pin-entry.png');
  await page.click('#pinSubmit'); await sleep(300);
  check('ICA worker: hub shows ICA-30 forms only', await visible('#lockedHub') && await visible('#hubIca .form-card[onclick="openForm(\'growerdec\')"]') && !(await visible('#hubFresh')));
  await shot('hub-ica-worker.png', true);
  await page.click('#lockedHub button.secondary'); await sleep(200);
  // admin with ICA access: sees everything
  await page.click('#managerCard'); await sleep(200);
  check('after "Lock and go home" the PIN is asked again', await visible('#pinOverlay'));
  await enterPin('Chris Coetzee', '1111'); await page.click('#pinSubmit'); await sleep(300);
  check('admin: hub shows Freshcare and ICA-30 forms', await visible('#hubFresh .form-card[onclick="openForm(\'complaint\')"]') && await visible('#hubIca .form-card[onclick="openForm(\'ica30training\')"]'));
  await shot('hub-admin.png', true);

  // ---- Harvest & Storage Register (opened from the hub, no second PIN) ----
  await page.click('#hubIca .form-card[onclick="openForm(\'ica30harvest\')"]'); await sleep(400);
  check('harvest register opens without a second PIN', await visible('#ica30harvest form') && !(await visible('#pinOverlay')));
  check('lot reference made automatically', /^H-\d{8}-\d{4}$/.test(await page.inputValue('#ihLot')));
  const hf = '#ica30harvest form ';
  await page.fill('#ihLot', 'H-20261213-1500');
  await page.fill(hf + 'input[name="blockRef"]', '12');
  await page.selectOption(hf + 'select[name="cultivar"]', 'Lamb Hass');
  await page.fill('#ihHarvestDate', '2026-12-13'); await page.fill('#ihHarvestTime', '15:00');
  await page.fill(hf + 'input[name="containerIds"]', '2400-2419'); await page.fill(hf + 'input[name="containerCount"]', '20'); await page.fill(hf + 'input[name="containerType"]', 'Bins');
  await page.evaluate(() => { const f = document.querySelector('#ica30harvest form'); f.elements['supervisor'].value = 'Wayne Taylor'; });
  await page.selectOption('#ihInspDone', 'Yes');
  await page.evaluate(() => { document.getElementById('ihInspBy').value = 'Wayne Taylor'; });
  await page.selectOption('#ihResult', 'Non-conforming fruit found and removed');
  check('disposal box shows for non-conforming fruit', await visible('#ihDisposal'));
  await page.fill('#ihDisposal', 'Soft fruit put in the reject bin');
  await page.fill('#ihStoreDate', '2026-12-14'); await page.fill('#ihStoreTime', '16:30');
  await page.fill(hf + 'input[name="storageDescription"]', 'Cold room');
  check('over 24 h shown on the form as a note (no pop-up)', /OVER 24 h/.test(await page.textContent('#ihCheck')) && dialogs.length === 0, await page.textContent('#ihCheck'));
  await page.locator('#ihCheck').scrollIntoViewIfNeeded();
  await shot('harvest-register-filled.png');
  await page.click(hf + 'button[type="submit"]'); await sleep(900);
  let rec = state.posts.filter((p) => p.type === 'ica30harvest').pop();
  check('harvest lot sent with PIN auth, 25.5 h, no pop-up', rec && rec.authName === 'Chris Coetzee' && rec.authHash === hash('Chris Coetzee', '1111') && rec.hoursToStorage === 25.5 && rec.cultivar === 'Lamb Hass' && dialogs.length === 0, rec);

  // ---- Grower Declaration ----
  await page.evaluate(() => showHome()); await page.click('#managerCard'); await sleep(200);
  check('manager stays unlocked for a while (no PIN)', await visible('#lockedHub') && !(await visible('#pinOverlay')));
  await page.click('#hubIca .form-card[onclick="openForm(\'growerdec\')"]'); await sleep(900);
  check('docket number made (GD-yyyymmdd-xxxxx)', /^GD-\d{8}-[0-9A-Z]{5}$/.test(await page.inputValue('#gdDocket')));
  check('signatory prefilled with the unlocking person', (await page.inputValue('#gdSignatory')) === 'Chris Coetzee');
  check('lots asked for with name + PIN hash', state.gets.some((g) => /action=ica30lots/.test(g) && /authHash=/.test(g) && /token=test-only-key/.test(g)));
  const opts = await page.$$eval('#gdLines select.gd-lot option', (o) => o.map((x) => x.value));
  check('lot list = Sheet lot + the lot saved on this phone', opts.indexOf('H-20261210-1500') !== -1 && opts.indexOf('H-20261213-1500') !== -1, opts);
  await page.selectOption('#gdLines .ica-line:nth-child(1) select.gd-lot', 'H-20261210-1500');
  check('picking a lot fills the line', (await page.inputValue('#gdLines .ica-line:nth-child(1) .gd-blockRef')) === '11' && (await page.inputValue('#gdLines .ica-line:nth-child(1) .gd-storage')) === 'Cold room' && (await page.inputValue('#gdLines .ica-line:nth-child(1) .gd-containerCount')) === '28 Bins');
  await page.click('#gdAddLine');
  await page.selectOption('#gdLines .ica-line:nth-child(2) select.gd-lot', 'H-20261213-1500');
  await page.fill('#growerdec input[name="deliveryDate"]', '2026-12-14');
  await page.check('#growerdec input[name="stmtAccredited"]'); await page.check('#growerdec input[name="stmtInspected"]');
  await page.fill('#growerdec textarea[name="comments"]', 'Nil');
  await page.click('#growerdec button[type="submit"]'); await sleep(300);
  check('cannot save before ticking the authorised statement / signing', state.posts.filter((p) => p.type === 'growerdec').length === 0);
  dialogs.length = 0;
  await page.check('#growerdec input[name="stmtAuthorised"]');
  await sign('#gdSignature');
  await page.evaluate(() => { document.querySelector('#growerdec select.completed-by').value = 'Chris Coetzee'; });
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot('declaration-filled.png', true);
  await page.click('#growerdec button[type="submit"]'); await sleep(900);
  rec = state.posts.filter((p) => p.type === 'growerdec').pop();
  check('declaration sent: docket, 2 lines with lots, signature, IPs', rec && /^GD-/.test(rec.docketNo) && rec.lines.length === 2 && rec.lines[1].lotRef === 'H-20261213-1500' && rec.lines[1].cultivar === 'Lamb Hass' && /^data:image/.test(rec.signature) && rec.growerIp === 'Q9797' && rec.packerIp === 'Q4121', rec && Object.keys(rec));
  check('success message with Print button', await visible('#growerdecSuccess button'));
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot('declaration-success.png');
  const [pop] = await Promise.all([context.waitForEvent('page'), page.click('#growerdecSuccess button')]);
  await pop.waitForLoadState(); await sleep(300);
  const popText = await pop.textContent('body');
  check('printable declaration has the ICA-30 wording, docket and lines', /GROWER DECLARATION/.test(popText) && popText.includes(rec.docketNo) && /Hard Condition of Avocados/.test(popText) && /FM064/.test(popText) && /Lamb Hass/.test(popText));
  await pop.setViewportSize({ width: 900, height: 1100 });
  await pop.screenshot({ path: OUT + '/declaration-print.png', fullPage: true });
  await pop.close();

  // ---- Picker Training Register: one session, several people signing ----
  await page.evaluate(() => showHome()); await page.click('#managerCard'); await sleep(200);
  await page.click('#hubIca .form-card[onclick="openForm(\'ica30training\')"]'); await sleep(400);
  check('session id made', /^TS-\d{8}-/.test(await page.inputValue('#itSession')));
  await page.selectOption('#ica30training select[name="trainingType"]', 'Induction (new picker)');
  await page.fill('#ica30training textarea[name="trainingDetails"]', 'Picking hard fruit, checking at harvest, bins to the cold room within 24 h');
  await sign('#itControllerSig');
  await page.click('#itAdd');
  check('button turns into "Add next person"', /Add next/.test(await page.textContent('#itAdd')));
  await page.fill('#itAttendees .att-line:nth-child(1) .att-name', 'Jason Halo'); await sign('#itAttendees .att-line:nth-child(1) canvas');
  await page.click('#itAdd');
  await page.fill('#itAttendees .att-line:nth-child(2) .att-name', 'Ken Liang');
  await page.click('#ica30training button[type="submit"]'); await sleep(300);
  check('every person must sign (Ken has not)', dialogs.some((d) => /Ken Liang must sign/.test(d)) && !state.posts.some((p) => p.type === 'ica30training'), dialogs);
  await sign('#itAttendees .att-line:nth-child(2) canvas');
  await page.click('#itAdd');
  await page.fill('#itAttendees .att-line:nth-child(3) .att-name', 'Steven Si'); await sign('#itAttendees .att-line:nth-child(3) canvas');
  await page.evaluate(() => { document.querySelector('#ica30training select.completed-by').value = 'Chris Coetzee'; });
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot('training-filled.png', true);
  await page.click('#ica30training button[type="submit"]'); await sleep(900);
  rec = state.posts.filter((p) => p.type === 'ica30training').pop();
  check('training sent: 3 people each with a signature + controller signature', rec && rec.attendees.length === 3 && rec.attendees.every((a) => /^data:image/.test(a.signature)) && /^data:image/.test(rec.controllerSignature) && rec.controllerName === 'Chris Coetzee', rec && rec.attendees);
  const [pop2] = await Promise.all([context.waitForEvent('page'), page.click('#ica30trainingSuccess button')]);
  await pop2.waitForLoadState(); await sleep(300);
  check('printable training register lists everyone with signatures', (await pop2.locator('img.sig').count()) === 4 && /Steven Si/.test(await pop2.textContent('body')));
  await pop2.setViewportSize({ width: 900, height: 1000 });
  await pop2.screenshot({ path: OUT + '/training-print.png', fullPage: true });
  await pop2.close();

  // ---- Visitor form (open, no PIN) ----
  await page.evaluate(() => { showHome(); openForm('visitor'); }); await sleep(300);
  check('visitor form opens without a PIN', await visible('#visitor form') && !(await visible('#pinOverlay')));
  await page.fill('#visitor input[name="visitorName"]', 'Sam Driver');
  await page.type('#visitorPhone', '0412 abc 345-678');
  check('phone keeps digits, spaces and + only', (await page.inputValue('#visitorPhone')) === '0412  345678', await page.inputValue('#visitorPhone'));
  await page.fill('#visitorPhone', '+61 412 345 678');
  await page.fill('#visitor input[name="purpose"]', 'Fertiliser delivery');
  await page.fill('#visitor input[name="timeIn"]', '08:15');
  await page.check('#visitor input[name="healthDeclaration"]'); await page.check('#visitor input[name="hygieneBriefed"]');
  await page.evaluate(() => { const f = document.querySelector('#visitor form'); f.elements['host'].value = 'Chris Coetzee'; f.elements['completedBy'].value = 'Chris Coetzee'; });
  dialogs.length = 0;
  await page.click('#visitor button[type="submit"]'); await sleep(300);
  check('came-from is compulsory (not saved, field invalid)', !state.posts.some((p) => p.type === 'visitor') && await page.evaluate(() => !document.querySelector('#visitor input[name="cameFrom"]').checkValidity()));
  await page.fill('#visitor input[name="cameFrom"]', 'Childers – Smith avocado farm');
  dialogs.length = 0;
  await page.click('#visitor button[type="submit"]'); await sleep(300);
  check('going-to is compulsory (not saved, field invalid)', !state.posts.some((p) => p.type === 'visitor') && await page.evaluate(() => !document.querySelector('#visitor input[name="goingTo"]').checkValidity()));
  await page.fill('#visitor input[name="goingTo"]', 'Packing shed and blocks 3-5');
  dialogs.length = 0;
  await page.click('#visitor button[type="submit"]'); await sleep(300);
  check('signature is compulsory', dialogs.some((d) => /must sign/.test(d)), dialogs);
  await sign('#visitorSignature');
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot('visitor-filled.png', true);
  await page.click('#visitor button[type="submit"]'); await sleep(900);
  rec = state.posts.filter((p) => p.type === 'visitor').pop();
  check('visitor sent: phone, came from, going to, signature, no PIN', rec && rec.phone === '+61 412 345 678' && /Childers/.test(rec.cameFrom) && /Packing shed/.test(rec.goingTo) && /^data:image/.test(rec.visitorSignature) && !rec.authHash, rec && Object.keys(rec));

  // ---- Records list: print button for a declaration ----
  await page.evaluate(() => showRecords()); await sleep(300);
  check('saved records show Docket + Print for the declaration', /Docket: GD-/.test(await page.textContent('#recordsList')) && (await page.locator('#recordsList button:has-text("Print / PDF")').count()) >= 2);

  // Fuel stock start (owner): petrol figures read 14/12/2026 15:20 Brisbane; earlier records that day do not count.
  const startChk = await page.evaluate(() => ({ def: PETROL_METER_START, before: beforeMeterStart({ date: '2026-12-14', timestamp: '2026-12-14T05:10:00.000Z' }, PETROL_METER_START),
    after: beforeMeterStart({ date: '2026-12-14', timestamp: '2026-12-14T05:30:00.000Z' }, PETROL_METER_START), t: meterStartTime('2026-12-14', '15:20') }));
  check('app petrol start = 14/12/2026 15:20: 3:10 pm record before, 3:30 pm after', startChk.def.time === '15:20' && startChk.before === true && startChk.after === false && startChk.t === Date.parse('2026-12-14T05:20:00Z'), startChk);
  check('no unexpected errors / no live URL used', !state.gets.some((g) => /script\.google\.com/.test(g)));
  await browser.close(); web.close(); script.close();
  console.log(failures ? failures + ' FAILURE(S)' : 'ALL PASSED');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.log('FAIL crashed', e); process.exit(1); });
