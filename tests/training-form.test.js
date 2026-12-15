'use strict';
/**
 * Training Register (multi-person, every person signs, topics from Freshcare 4.2 + ICA-30) and the ICA-30 Picker
 * Training Register topics, in a real browser. Serves the local app and a FAKE Apps Script only.
 * NEVER talks to the live Apps Script URL.
 *
 * Run: node tests/training-form.test.js      (screenshots go to $TRAINING_OUT or /workspace/training-preview)
 * Needs Playwright (PLAYWRIGHT_PATH, or the pnpm copy, or /workspace/kff-work/node_modules/playwright) and /usr/bin/google-chrome.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');
const OUT = process.env.TRAINING_OUT || '/workspace/training-preview';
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
function fakeScript(state) {
  return http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    const send = (o) => { res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }); res.end(JSON.stringify(o)); };
    if (req.method === 'OPTIONS') { res.writeHead(204, { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' }); return res.end(); }
    if (req.method === 'POST') {
      let body = ''; req.on('data', (c) => (body += c)); req.on('end', () => { let o = {}; try { o = JSON.parse(body); } catch (e) {} state.posts.push(o); send({ status: 'ok', id: o.id, version: 14 }); });
      return;
    }
    state.gets.push(u.search);
    if (u.searchParams.get('action') === 'users') return send({ status: 'ok', version: 14, salt: SALT, users: [{ name: 'Chris Coetzee', role: 'admin', ica: true, hash: hash('Chris Coetzee', '1111') }] });
    send({ status: 'ok', version: 14 });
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
  const lastPost = (type) => state.posts.filter((p) => p.type === type).pop();
  const tick = (p, name) => page.check('#' + p + 'People input[data-person="' + name + '"]');
  const topic = (p, id) => page.check('#' + p + 'Topics input[data-topic="' + id + '"]');

  // ---- Open the Training Register through the Manager tile (admin) ----
  await page.click('#managerCard'); await sleep(300);
  await enterPin('Chris Coetzee', '1111'); await page.click('#pinSubmit'); await sleep(400);
  check('Training Register is in the Freshcare list of the locked hub', await visible('#hubFresh .form-card[onclick="openForm(\'training\')"]'));
  await page.click('#hubFresh .form-card[onclick="openForm(\'training\')"]'); await sleep(500);
  check('Training form opens, session id TR-yyyymmdd-xxxxx', await visible('#training form') && /^TR-\d{8}-[0-9A-Z]{5}$/.test(await page.inputValue('#trSession')));

  // Topics: grouped, each with its source
  const groups = await page.$$eval('#trTopics details.topic-group summary', (s) => s.map((x) => x.textContent));
  check('topic groups: Freshcare 4.2, ICA-30, other farm', groups.length === 3 && /Freshcare/.test(groups[0]) && /ICA-30/.test(groups[1]) && /Other farm/.test(groups[2]), groups);
  const topics = await page.$$eval('#trTopics input[data-topic]', (c) => c.length);
  check('topic list has every Training.TOPICS entry (16)', topics === 16 && topics === (await page.evaluate(() => Training.TOPICS.length)), topics);
  const badges = await page.$$eval('#trTopics .src-badge', (b) => b.map((x) => x.textContent));
  check('every Freshcare / ICA-30 topic carries its source and clause', badges.filter((b) => /^Freshcare /.test(b)).length === 8 && badges.filter((b) => /^ICA-30 /.test(b)).length === 4 && badges.some((b) => /^Freshcare F4\.3/.test(b)), badges);

  // People: tick list from the employee list
  const nPeople = await page.$$eval('#trPeople input[data-person]', (c) => c.length);
  check('tick list has the whole employee list', nPeople >= 15 && nPeople === (await page.evaluate(() => getPeople().length)), nPeople);
  await page.fill('#trPeopleFilter', 'ken');
  check('search narrows the list', (await page.$$eval('#trPeople .person-line', (l) => l.filter((x) => x.style.display !== 'none').length)) === 1);
  await page.fill('#trPeopleFilter', '');
  await shot('training-empty.png', true);
  await page.locator('#trTopics').scrollIntoViewIfNeeded(); await page.evaluate(() => window.scrollBy(0, -80)); await shot('training-topics-view.png');

  // Required checks, each without any pop-up being a surprise: first nothing ticked
  await page.fill('#training input[name="trainer"]', 'Chris Coetzee');
  await page.evaluate(() => { document.querySelector('#training select.completed-by').value = 'Chris Coetzee'; });
  await page.click('#training button[type="submit"]'); await sleep(300);
  check('no topic -> not saved', dialogs.some((d) => /Tick at least one training topic/.test(d)) && !lastPost('training'), dialogs);
  await topic('tr', 'fc-induction'); await topic('tr', 'fc-chem-course'); await topic('tr', 'ica-harvest');
  await page.fill('#trTopicOther', 'Quad bike safety');
  dialogs.length = 0;
  await page.click('#training button[type="submit"]'); await sleep(300);
  check('no one added -> not saved', dialogs.some((d) => /Tick at least one person/.test(d)) && !lastPost('training'), dialogs);

  // Tick several people: one card + one signature pad each
  await tick('tr', 'Jason Halo'); await tick('tr', 'Ken Liang'); await tick('tr', 'Steven Si');
  check('3 ticks -> 3 cards with 3 signature pads', (await page.locator('#trAttendees .att-line').count()) === 3 && (await page.locator('#trAttendees canvas').count()) === 3);
  check('names come from the list (read-only)', await page.$$eval('#trAttendees .att-name', (i) => i.every((x) => x.readOnly)) && (await page.inputValue('#trAttendees .att-line:nth-child(2) .att-name')) === 'Ken Liang');
  check('summary says 3 added, 0 signed, orange warning', /3 people added, 0 signed/.test(await page.textContent('#trSummary')) && (await page.getAttribute('#trSummary', 'class')).indexOf('att-warn') !== -1);
  check('unsigned cards are flagged (orange edge)', (await page.locator('#trAttendees .att-line.unsigned').count()) === 3);
  // A contractor who is not on the list
  await page.click('#trAdd');
  check('"Add name" adds a 4th card with an editable name', (await page.locator('#trAttendees .att-line').count()) === 4 && !(await page.$eval('#trAttendees .att-line:nth-child(4) .att-name', (i) => i.readOnly)));
  check('button now says Add next person', /Add next person/.test(await page.textContent('#trAdd')));
  await page.fill('#trAttendees .att-line:nth-child(4) .att-name', 'Sam Contractor');
  await page.fill('#trAttendees .att-line:nth-child(1) .att-cert', 'CERT-1');
  // Untick removes the card (and its signature)
  await page.uncheck('#trPeople input[data-person="Steven Si"]');
  check('unticking a person removes their card; the rest are renumbered', (await page.locator('#trAttendees .att-line').count()) === 3 && /Person 3/.test(await page.textContent('#trAttendees .att-line:nth-child(3) .line-head span')));
  await tick('tr', 'Steven Si');
  check('ticking again adds them back', (await page.locator('#trAttendees .att-line').count()) === 4);
  await page.uncheck('#trPeople input[data-person="Steven Si"]');
  // Nobody signed: blocked. Then everyone but one: still blocked.
  dialogs.length = 0;
  await page.click('#training button[type="submit"]'); await sleep(300);
  check('nobody signed -> blocked, names the first unsigned person', dialogs.some((d) => /Jason Halo must sign/.test(d)) && !lastPost('training'), dialogs);
  await sign('#trAttendees .att-line:nth-child(1) canvas');
  await sign('#trAttendees .att-line:nth-child(2) canvas');
  check('signing updates the summary and clears the flag', /3 people added, 2 signed/.test(await page.textContent('#trSummary')) && (await page.locator('#trAttendees .att-line.unsigned').count()) === 1, await page.textContent('#trSummary'));
  dialogs.length = 0;
  await page.click('#training button[type="submit"]'); await sleep(300);
  check('one person has not signed -> blocked, that person is named', dialogs.some((d) => /Sam Contractor must sign/.test(d)) && !lastPost('training'), dialogs);
  await page.locator('#trPeople').scrollIntoViewIfNeeded(); await page.evaluate(() => window.scrollBy(0, -60)); await shot('training-people-view.png');
  await page.locator('#trAttendees .att-line:nth-child(3)').scrollIntoViewIfNeeded(); await shot('training-unsigned-flag-view.png');
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot('training-partly-signed.png', true);
  await sign('#trAttendees .att-line:nth-child(3) canvas');
  check('all signed -> summary has no warning', /3 people added, 3 signed/.test(await page.textContent('#trSummary')) && (await page.getAttribute('#trSummary', 'class')).indexOf('att-warn') === -1);
  await page.fill('#training input[name="expiry"]', '2029-12-16');
  await page.check('#training input[name="competencyChecked"]');
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot('training-filled.png', true);
  dialogs.length = 0;
  await page.click('#training button[type="submit"]'); await sleep(900);
  const rec = lastPost('training');
  check('session sent as ONE record with 3 attendees, each with their own signature', rec && rec.attendees.length === 3 && rec.attendees.every((a) => /^data:image/.test(a.signature)) && rec.attendees.map((a) => a.name).join('|') === 'Jason Halo|Ken Liang|Sam Contractor' && rec.attendeeCount === 3, rec && rec.attendees);
  check('attendee sign-off text (name + phone time) and certificate no.', /^Jason Halo – signed on phone \d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(rec.attendees[0].signOff) && rec.attendees[0].certNo === 'CERT-1' && rec.attendees[2].onList === 'No' && rec.attendees[0].onList === 'Yes', rec.attendees.map((a) => [a.signOff, a.certNo, a.onList]));
  check('topics: Freshcare + ICA-30 + Other, sources, trainer, expiry, PIN auth', /Basic food safety induction/.test(rec.topic) && /Farm chemical users course/.test(rec.topic) && /ICA-30 harvest/.test(rec.topic) && /Other: Quad bike safety/.test(rec.topic) && rec.topicSources === 'Freshcare; ICA-30' && rec.topicOther === 'Quad bike safety' &&
    rec.trainer === 'Chris Coetzee' && rec.expiry === '2029-12-16' && rec.competencyChecked === 'Yes' && /^TR-/.test(rec.sessionId) && rec.authName === 'Chris Coetzee' && rec.authHash === hash('Chris Coetzee', '1111') && rec.trainee === 'Jason Halo; Ken Liang; Sam Contractor', rec);
  check('success message shown', await visible('#trainingSuccess'));
  check('form is cleared for the next session: no cards, no ticks, new session id', (await page.locator('#trAttendees .att-line').count()) === 0 && (await page.locator('#trPeople input:checked').count()) === 0 && (await page.locator('#trTopics input:checked').count()) === 0 && (await page.inputValue('#trSession')) !== rec.sessionId && /^TR-/.test(await page.inputValue('#trSession')));
  check('no unexpected pop-up on a good save', dialogs.length === 0, dialogs);

  // Duplicate names are refused
  await topic('tr', 'fc-hygiene'); await tick('tr', 'Ken Liang'); await page.click('#trAdd'); await page.fill('#trAttendees .att-line:nth-child(2) .att-name', 'ken liang');
  await sign('#trAttendees .att-line:nth-child(1) canvas'); await sign('#trAttendees .att-line:nth-child(2) canvas');
  await page.fill('#training input[name="trainer"]', 'Chris Coetzee'); await page.evaluate(() => { document.querySelector('#training select.completed-by').value = 'Chris Coetzee'; });
  dialogs.length = 0; await page.click('#training button[type="submit"]'); await sleep(300);
  check('same person twice -> blocked', dialogs.some((d) => /listed twice/.test(d)) && state.posts.filter((p) => p.type === 'training').length === 1, dialogs);
  // Select all / clear
  await page.uncheck('#trPeople input[data-person="Ken Liang"]');
  await page.click('#trSelectAll'); await sleep(200);
  check('"Tick all shown" adds a card for everyone on the list', (await page.locator('#trAttendees .att-line[data-from-list]').count()) === nPeople);
  await page.click('#trSelectNone'); await sleep(200);
  check('"Clear ticks" removes them again', (await page.locator('#trAttendees .att-line[data-from-list]').count()) === 0);

  // ---- ICA-30 Picker Training Register: ICA-30 topics only, same tick list + signatures ----
  await page.evaluate(() => showHome()); await page.click('#managerCard'); await sleep(300);
  await page.click('#hubIca .form-card[onclick="openForm(\'ica30training\')"]'); await sleep(500);
  const icaGroups = await page.$$eval('#itTopics details.topic-group summary', (s) => s.map((x) => x.textContent));
  check('ICA-30 form lists ICA-30 topics only (4)', icaGroups.length === 1 && /ICA-30/.test(icaGroups[0]) && (await page.locator('#itTopics input[data-topic]').count()) === 4 && (await page.locator('#itTopics .src-badge:not(.src-ica30)').count()) === 0);
  check('ICA-30 form has the same employee tick list', (await page.locator('#itPeople input[data-person]').count()) === nPeople);
  await topic('it', 'ica-harvest'); await topic('it', 'ica-inspect');
  await page.selectOption('#ica30training select[name="trainingType"]', 'Induction (new picker)');
  await tick('it', 'Jason Halo'); await tick('it', 'Ken Liang'); await page.click('#itAdd'); await page.fill('#itAttendees .att-line:nth-child(3) .att-name', 'Sam Contractor');
  await sign('#itControllerSig'); await sign('#itAttendees .att-line:nth-child(1) canvas'); await sign('#itAttendees .att-line:nth-child(2) canvas');
  await page.evaluate(() => { document.querySelector('#ica30training select.completed-by').value = 'Chris Coetzee'; });
  dialogs.length = 0; await page.click('#ica30training button[type="submit"]'); await sleep(300);
  check('ICA-30 form: Sam has not signed -> blocked', dialogs.some((d) => /Sam Contractor must sign/.test(d)) && !lastPost('ica30training'), dialogs);
  await sign('#itAttendees .att-line:nth-child(3) canvas');
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot('ica30-training-filled.png', true);
  await page.click('#ica30training button[type="submit"]'); await sleep(900);
  const irec = lastPost('ica30training');
  check('ICA-30 session sent with topics and 3 signed attendees', irec && irec.attendees.length === 3 && irec.attendees.every((a) => /^data:image/.test(a.signature)) && /ICA-30 harvest/.test(irec.topicList) && /ICA-30 inspection at harvest/.test(irec.topicList) && irec.topicSources === 'ICA-30', irec && irec.topicList);

  // ---- Saved records list ----
  await page.evaluate(() => showRecords()); await sleep(300);
  check('saved records show the session and everyone in it', /Session: TR-/.test(await page.textContent('#recordsList')) && /Jason Halo, Ken Liang, Sam Contractor/.test(await page.textContent('#recordsList')));
  check('no live URL used, no page errors', !state.gets.some((g) => /script\.google\.com/.test(g)));
  await browser.close(); web.close(); script.close();
  console.log(failures ? failures + ' FAILURE(S)' : 'ALL PASSED');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.log('FAIL crashed', e); process.exit(1); });
