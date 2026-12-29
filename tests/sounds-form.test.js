'use strict';
/**
 * Error buzzer and save "ting" in a real browser. The audio layer is stubbed: a fake AudioContext
 * records every oscillator the app starts, and navigator.vibrate is recorded.
 * Serves the local app and a FAKE Apps Script. NEVER talks to the live Apps Script URL.
 *
 * Run: PLAYWRIGHT_PATH=<playwright folder> node tests/sounds-form.test.js
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');
const OUT = process.env.SOUNDS_OUT || '/workspace/sounds-preview';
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
const SALT = 'test-salt';
const hash = (name, pin) => crypto.createHash('sha256').update(SALT + ':' + name.trim().toLowerCase() + ':' + pin, 'utf8').digest('hex');
const state = { posts: [], offlinePosts: false };
function fakeScript() {
  return http.createServer((req, res) => {
    const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' };
    const send = (o) => { res.writeHead(200, Object.assign({ 'Content-Type': 'application/json' }, cors)); res.end(JSON.stringify(o)); };
    if (req.method === 'OPTIONS') { res.writeHead(204, cors); return res.end(); }
    if (req.method === 'POST') {
      let body = ''; req.on('data', (c) => (body += c)); req.on('end', () => {
        if (state.offlinePosts) { res.writeHead(503, cors); return res.end('offline'); }
        let o = {}; try { o = JSON.parse(body); } catch (e) {}
        state.posts.push(o); send({ status: 'ok', id: o.id, version: 15 });
      });
      return;
    }
    const u = new URL(req.url, 'http://x');
    if (u.searchParams.get('action') === 'users') return send({ status: 'ok', version: 15, salt: SALT, users: [{ name: 'Chris Coetzee', role: 'admin', ica: true, hash: hash('Chris Coetzee', '1111') }] });
    send({ status: 'ok', version: 15 });
  });
}
const listen = (s) => new Promise((r) => s.listen(0, '127.0.0.1', () => r(s.address().port)));

(async () => {
  const web = staticServer(); const webPort = await listen(web);
  const script = fakeScript(); const scriptPort = await listen(script);
  const BASE = 'http://127.0.0.1:' + webPort, SYNC = 'http://127.0.0.1:' + scriptPort + '/exec';
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  await context.route('**/*', (route) => { const u = new URL(route.request().url()); if (u.hostname === '127.0.0.1' || u.protocol === 'about:') return route.continue(); route.abort(); });
  await context.addInitScript((sync) => {
    if (!localStorage.getItem('kinaginSyncUrl')) { localStorage.setItem('kinaginSyncUrl', sync); localStorage.setItem('kinaginSyncToken', 'test-only-key'); localStorage.setItem('kinaginSyncManual', '1'); }
    // Stub audio: record oscillators instead of making sound.
    window.__osc = [];
    window.__vib = [];
    class P { setValueAtTime() {} exponentialRampToValueAtTime() {} }
    class N { connect() {} }
    class FakeCtx {
      constructor() { this.state = 'running'; this.currentTime = 0; this.destination = new N(); window.__ctxCount = (window.__ctxCount || 0) + 1; }
      resume() { return Promise.resolve(); }
      createOscillator() { const o = new N(); o.frequency = new P(); const rec = { type: '', freqs: [] }; o.start = () => { rec.type = o.type; rec.freqs = o.frequency.__f || []; window.__osc.push(rec); }; o.stop = () => {}; const f = o.frequency; f.__f = rec.freqs; f.setValueAtTime = (v) => rec.freqs.push(v); return o; }
      createGain() { const g = new N(); g.gain = new P(); return g; }
    }
    window.AudioContext = FakeCtx; window.webkitAudioContext = FakeCtx;
    navigator.vibrate = (p) => { window.__vib.push(p); return true; };
  }, SYNC);
  const page = await context.newPage();
  const dialogs = [];
  page.on('dialog', (d) => { dialogs.push(d.message()); d.accept(); });
  page.on('pageerror', (e) => { console.log('PAGEERROR', e.message); failures++; });
  await page.goto(BASE + '/index.html');
  await sleep(1200);

  const reset = () => page.evaluate(() => { window.__osc = []; window.__vib = []; window.__snd = []; });
  await page.evaluate(() => KinaginSounds.onSound((kind, played, preset) => { (window.__snd = window.__snd || []).push({ kind, played, preset }); }));
  const snd = () => page.evaluate(() => window.__snd || []);
  const osc = () => page.evaluate(() => window.__osc);
  const vib = () => page.evaluate(() => window.__vib);
  const records = () => page.evaluate(() => JSON.parse(localStorage.getItem('kinaginRecords') || '[]'));
  const gap = () => sleep(750); // longer than the buzz debounce
  const kinds = (list) => list.map((e) => e.kind + (e.played ? '' : '(muted)')).join(',');
  async function openCard(id) {
    await page.evaluate(() => showHome());
    await page.evaluate((id) => { const card = document.querySelector('.form-card[onclick="openForm(\'' + id + '\')"]'); const d = card && card.closest('details'); if (d) d.open = true; }, id);
    await page.click('.form-card[onclick="openForm(\'' + id + '\')"]'); await sleep(400);
  }
  const submit = async (id) => { await page.click('#' + id + ' form button[type="submit"]'); await sleep(500); };

  // ---- Toggle on the home page footer ----
  const toggleVisible = await page.evaluate(() => { const b = document.getElementById('soundToggle'); return !!(b && b.checkVisibility()); });
  check('home footer has a Sounds toggle, on by default', toggleVisible && /Sounds: On/.test(await page.textContent('#soundToggle')) && (await page.getAttribute('#soundToggle', 'aria-pressed')) === 'true');
  await page.screenshot({ path: OUT + '/home-sound-toggle.png', fullPage: true });

  // ---- Browser required-field check blocks the save: buzzer ----
  await openCard('bait');
  await page.fill('#bait input[name="station"]', '');
  await gap(); await reset();
  const before = (await records()).length;
  await submit('bait');
  let s = await snd();
  check('empty required fields: buzzer once', s.filter((e) => e.kind === 'buzz').length === 1 && !s.some((e) => e.kind === 'ting'), s);
  check('empty required fields: buzzer-1 sound made (2 square oscillators) and phone vibrates', (await osc()).length === 2 && (await vib()).length === 1, { osc: await osc(), vib: await vib() });
  check('empty required fields: nothing saved', (await records()).length === before, dialogs);

  // ---- Valid save: ting ----
  await page.fill('#bait input[name="station"]', '4');
  await page.selectOption('#bait select[name="result"]', { index: 1 });
  const names = await page.$$eval('#bait select[name="checkedBy"] option', (o) => o.map((x) => x.value).filter(Boolean));
  await page.selectOption('#bait select[name="checkedBy"]', names[0]);
  await page.selectOption('#bait select[name="completedBy"]', names[0]);
  await gap(); await reset();
  await submit('bait');
  s = await snd();
  check('valid save: ting once, no buzz', s.filter((e) => e.kind === 'ting' && e.played).length === 1 && !s.some((e) => e.kind === 'buzz'), { s, dialogs });
  check('valid save: ting-1 sound made (3 oscillators)', (await osc()).length === 3, await osc());
  check('valid save: record saved', (await records()).length === before + 1);

  // ---- Offline (queued) save still tings ----
  state.offlinePosts = true;
  await context.setOffline(true);
  await openCard('bait');
  await page.fill('#bait input[name="station"]', '5');
  await page.selectOption('#bait select[name="result"]', { index: 1 });
  await page.selectOption('#bait select[name="checkedBy"]', names[0]);
  await page.selectOption('#bait select[name="completedBy"]', names[0]);
  await gap(); await reset();
  await submit('bait');
  s = await snd();
  check('offline save (kept on the phone to send later): ting', s.some((e) => e.kind === 'ting' && e.played) && (await records()).length === before + 2, s);
  await context.setOffline(false);
  state.offlinePosts = false;

  // ---- Custom check: pre-start with unmarked items ----
  await openCard('prestart');
  await gap(); await reset(); dialogs.length = 0;
  await submit('prestart');
  s = await snd();
  check('pre-start with missing details: buzzer once', s.filter((e) => e.kind === 'buzz').length === 1, { s, dialogs });

  // ---- Numbers-only box refuses a letter ----
  await openCard('fuel');
  await gap(); await reset();
  const km = page.locator('#fuelKm');
  if (await km.isVisible()) {
    await km.click();
    await page.keyboard.type('a');
    await sleep(200);
    s = await snd();
    check('letter typed into the odometer (numbers only): buzzer', s.some((e) => e.kind === 'buzz'), s);
  } else {
    check('letter typed into the odometer (numbers only): buzzer', false, 'fuel km box not visible');
  }

  // ---- Wrong PIN ----
  await page.evaluate(() => showHome());
  await page.click('#managerCard'); await sleep(400);
  await page.selectOption('#pinName', 'Chris Coetzee');
  for (const d of '9999') await page.click('#pinPad button[data-key="' + d + '"]');
  await gap(); await reset();
  await page.click('#pinSubmit'); await sleep(300);
  s = await snd();
  check('wrong PIN: buzzer', s.some((e) => e.kind === 'buzz') && /Wrong PIN/.test(await page.textContent('#pinMsg')), { s, msg: await page.textContent('#pinMsg') });
  await gap(); await reset();
  for (const d of '1111') await page.click('#pinPad button[data-key="' + d + '"]');
  await page.click('#pinSubmit'); await sleep(400);
  s = await snd();
  check('correct PIN: no buzzer', !s.some((e) => e.kind === 'buzz'), s);

  // ---- Multi-person Training Register: blocked save buzzes, saved session tings ----
  await page.evaluate(() => { const c = document.querySelector('#hubFresh .form-card[onclick="openForm(\'training\')"]'); });
  await page.click('#hubFresh .form-card[onclick="openForm(\'training\')"]'); await sleep(500);
  await gap(); await reset(); dialogs.length = 0;
  await submit('training');
  s = await snd();
  check('training session missing details: buzzer', s.some((e) => e.kind === 'buzz') && !s.some((e) => e.kind === 'ting'), { s, dialogs });

  // ---- Spray calculator: copy before filling in ----
  await openCard('spraycalc');
  await gap(); await reset();
  await openCard('spray');
  const toggle = page.locator('#sprayCalcToggle');
  if (await toggle.count()) { await toggle.click(); await sleep(300); }
  await gap(); await reset();
  await page.click('#scfCopy'); await sleep(300);
  s = await snd();
  check('spray calculator "Copy to spray record" before it is filled in: buzzer', s.some((e) => e.kind === 'buzz'), { s, note: await page.textContent('#scfCopyNote') });

  // ---- Toggle off mutes both sounds and is remembered ----
  await page.evaluate(() => showHome());
  await page.click('#soundToggle'); await sleep(200);
  check('toggle shows Sounds: Off and stores off', /Sounds: Off/.test(await page.textContent('#soundToggle')) && (await page.evaluate(() => localStorage.getItem('kinaginSounds'))) === 'off');
  await page.reload(); await sleep(1000);
  await page.evaluate(() => KinaginSounds.onSound((kind, played, preset) => { (window.__snd = window.__snd || []).push({ kind, played, preset }); }));
  check('sounds stay off after reopening the app', /Sounds: Off/.test(await page.textContent('#soundToggle')));
  await openCard('bait');
  await page.fill('#bait input[name="station"]', '');
  await gap(); await reset();
  await submit('bait');
  s = await snd();
  check('muted: invalid submit asks for a buzz but nothing plays or vibrates', s.some((e) => e.kind === 'buzz' && !e.played) && (await osc()).length === 0 && (await vib()).length === 0, { s, osc: await osc() });
  await page.fill('#bait input[name="station"]', '6');
  await page.selectOption('#bait select[name="result"]', { index: 1 });
  await page.selectOption('#bait select[name="checkedBy"]', names[0]);
  await page.selectOption('#bait select[name="completedBy"]', names[0]);
  await gap(); await reset();
  const n0 = (await records()).length;
  await submit('bait');
  s = await snd();
  check('muted: valid save asks for a ting but nothing plays', s.some((e) => e.kind === 'ting' && !e.played) && (await osc()).length === 0 && (await records()).length === n0 + 1, s);

  // ---- Toggle back on ----
  await page.evaluate(() => showHome());
  await reset();
  await page.click('#soundToggle'); await sleep(200);
  s = await snd();
  check('toggle back on: stored on and plays the ting so you can hear it', /Sounds: On/.test(await page.textContent('#soundToggle')) && (await page.evaluate(() => localStorage.getItem('kinaginSounds'))) === 'on' && s.some((e) => e.kind === 'ting' && e.played), s);

  await browser.close(); web.close(); script.close();
  console.log(failures ? failures + ' FAILED' : 'ALL PASSED');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
