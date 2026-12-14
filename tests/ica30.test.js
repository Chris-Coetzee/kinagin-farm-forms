'use strict';
// ICA-30 forms, Users 'ICA-30 Access' and the visitor changes in GoogleAppsScript.js (Node, no packages, never online).
// Run: node tests/ica30.test.js
const vm = require('vm');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
// Reuse the in-memory Google stand-ins from apps-script.test.js (makeSheet + load).
const harness = fs.readFileSync(path.join(__dirname, 'apps-script.test.js'), 'utf8');
const { load } = eval('(function () {' + harness.slice(harness.indexOf('function makeSheet'), harness.indexOf('// ---- sync key is required')) + '; return { makeSheet, load }; })()');

let failures = 0;
function check(name, ok, extra) { console.log((ok ? 'PASS ' : 'FAIL ') + name + (ok ? '' : '  <-- ' + String(JSON.stringify(extra)).slice(0, 500))); if (!ok) failures++; }

const t = load();
t.props.KINAGIN_TOKEN = 'secret-1';
const ss = t.sandbox.SpreadsheetApp.getActiveSpreadsheet();
const users = t.sandbox.ensureUsersSheet(ss);
users.rows.push(['Chris Coetzee', '1111', 'admin', 'Y']);
users.rows.push(['Wayne Taylor', '2222', 'worker', '']);
users.rows.push(['Ken Liang', '3333', 'worker', '']);
users.rows.push(['Admin NoIca', '4444', 'admin', '']);
check('version 12', t.sandbox.SCRIPT_VERSION === 12);
check('ping says ica30 + visitorSignature', t.get({ ping: '1' }).ica30 === true && t.get({ ping: '1' }).visitorSignature === true);

// Access column
const col = t.sandbox.ensureIca30AccessColumn(ss);
check('ICA-30 Access heading added after Active (col 5)', col === 5 && users.rows[0][4] === 'ICA-30 Access', users.rows[0]);
users.rows[2][4] = 'Y';            // Wayne (worker) granted
users.rows[4][4] = 'N';            // Admin NoIca refused
const u = t.get({ action: 'users', token: 'secret-1' });
const byName = Object.fromEntries(u.users.map((x) => [x.name, x]));
check('users list carries ica flags (Y worker yes, blank worker no, N admin no)', byName['Chris Coetzee'].ica === true && byName['Wayne Taylor'].ica === true && byName['Ken Liang'].ica === false && byName['Admin NoIca'].ica === false, u.users);
check('users list never has PINs', !JSON.stringify(u).includes('2222'));
const salt = u.salt;
const h = (name, pin) => t.sandbox.hashPin(salt, name, pin);
check('blank access: admin yes, worker no', t.sandbox.ica30AccessFrom('', 'admin') === true && t.sandbox.ica30AccessFrom('', 'worker') === false);

// Harvest register
const base = { token: 'secret-1', business: 'Seth', formVersion: 'x', savedOnPhone: 'now' };
let r = t.post(Object.assign({}, base, { type: 'ica30harvest', id: 101, lotRef: 'H-1', blockRef: '11', cultivar: 'Hass', harvestDate: '2026-12-10', harvestTime: '15:00',
  containerIds: '2321-2348', containerCount: '28', containerType: 'Bins', supervisor: 'Wayne Taylor', inspectionDone: 'Yes', inspectedBy: 'Wayne Taylor',
  inspectionResult: 'All fruit hard – conforming', storageDate: '2026-12-10', storageTime: '17:30', storageDescription: 'Cold room', completedBy: 'Wayne Taylor' }));
check('harvest register: no PIN -> refused', r.status === 'error' && r.code === 'auth', r);
r = t.post(Object.assign({}, base, { type: 'ica30harvest', id: 102, authName: 'Ken Liang', authHash: h('Ken Liang', '3333'), lotRef: 'H-1' }));
check('harvest register: worker without access refused', r.status === 'error' && r.code === 'auth' && /ICA-30 access/.test(r.message), r);
r = t.post(Object.assign({}, base, { type: 'ica30harvest', id: 103, authName: 'Admin NoIca', authHash: h('Admin NoIca', '4444'), lotRef: 'H-1' }));
check('harvest register: admin with N refused', r.status === 'error' && r.code === 'auth', r);
const good = { type: 'ica30harvest', id: 104, authName: 'Wayne Taylor', authHash: h('Wayne Taylor', '2222'), lotRef: 'H-1', blockRef: '11', cultivar: 'Hass', harvestDate: '2026-12-10', harvestTime: '15:00',
  containerIds: '2321-2348', containerCount: '28', containerType: 'Bins', supervisor: 'Wayne Taylor', inspectionDone: 'Yes', inspectedBy: 'Wayne Taylor',
  inspectionResult: 'All fruit hard – conforming', storageDate: '2026-12-10', storageTime: '17:30', storageDescription: 'Cold room', completedBy: 'Wayne Taylor' };
r = t.post(Object.assign({}, base, good));
check('harvest register: worker with Y saves', r.status === 'ok' && r.sheet === 'ICA-30 Harvest & Storage Register', r);
const hs = t.sheets['ICA-30 Harvest & Storage Register'];
const hh = hs.rows[0];
const hv = (row, name) => row[hh.indexOf(name)];
check('register columns in order', hh.slice(0, 4).join('|') === 'Timestamp|Business Name|Business IP No|Lot Reference' && hh.indexOf('Register Check') > 0 && hh.indexOf('Authorised By') > 0, hh);
check('within 24 h -> OK, 2.5 h', hv(hs.rows[1], 'Hours Harvest to Storage') === 2.5 && /^OK/.test(hv(hs.rows[1], 'Register Check')), hs.rows[1]);
r = t.post(Object.assign({}, base, good, { id: 105, lotRef: 'H-2', storageDate: '2026-12-11', storageTime: '18:00', inspectionResult: 'Non-conforming fruit found and removed', disposal: '' }));
check('over 24 h + missing disposal flagged', /OVER 24 h: 27 h/.test(hv(hs.rows[2], 'Register Check')) && /disposal not recorded/.test(hv(hs.rows[2], 'Register Check')), hv(hs.rows[2], 'Register Check'));
r = t.post(Object.assign({}, base, good, { id: 106, lotRef: 'H-3', inspectionDone: 'No', storageTime: '' }));
check('no inspection + missing time flagged', /inspection not recorded/.test(hv(hs.rows[3], 'Register Check')) && /not checked/.test(hv(hs.rows[3], 'Register Check')), hv(hs.rows[3], 'Register Check'));

// Lots read-back needs PIN access
check('ica30lots: no auth refused', t.get({ action: 'ica30lots', token: 'secret-1' }).code === 'auth');
check('ica30lots: no key refused', t.get({ action: 'ica30lots', authName: 'Wayne Taylor', authHash: h('Wayne Taylor', '2222') }).status === 'error');
const lots = t.get({ action: 'ica30lots', token: 'secret-1', authName: 'Wayne Taylor', authHash: h('Wayne Taylor', '2222') });
check('ica30lots: 3 lots with block/cultivar/storage', lots.status === 'ok' && lots.lots.length === 3 && lots.lots.some((l) => l.lotRef === 'H-1' && l.blockRef === '11' && l.cultivar === 'Hass' && l.storage === 'Cold room' && l.harvestDate === '2026-12-10'), lots);
check('?type=ica30harvest read refused without PIN', t.get({ type: 'ica30harvest', token: 'secret-1' }).code === 'auth');
check('?type=growerdec read works with PIN access', t.get({ type: 'ica30harvest', token: 'secret-1', authName: 'Chris Coetzee', authHash: h('Chris Coetzee', '1111') }).rows.length === 3);

// Grower declaration
const decl = { type: 'growerdec', id: 201, authName: 'Chris Coetzee', authHash: h('Chris Coetzee', '1111'), docketNo: 'GD-20261214-ABCDE', signatoryName: 'Chris Coetzee',
  growerBusiness: 'SETH INVESTMENT PTY LTD TRADING AS KINAGIN FARM', growerIp: 'Q9797', packerName: 'Dorian Consultancy', packerIp: 'Q4121', deliveryDate: '2026-12-12',
  stmtAccredited: 'Yes', stmtInspected: 'Yes', stmtAuthorised: 'Yes', signDate: '2026-12-12', signature: 'data:image/jpeg;base64,AAAA', comments: '',
  lines: [{ lotRef: 'H-1', harvestDate: '2026-12-10', cultivar: 'Hass', blockRef: '11', containerIds: '2321-2348', containerCount: '28 Bins', storage: 'Cold room' }] };
r = t.post(Object.assign({}, base, decl, { authName: 'Ken Liang', authHash: h('Ken Liang', '3333') }));
check('declaration: no access refused', r.code === 'auth', r);
r = t.post(Object.assign({}, base, decl));
check('declaration saved to Grower Declarations', r.status === 'ok' && r.sheet === 'Grower Declarations', r);
const gs = t.sheets['Grower Declarations'];
const gh = gs.rows[0];
const gv = (row, name) => row[gh.indexOf(name)];
check('declaration row: docket, IPs, line columns', gv(gs.rows[1], 'Docket Number') === 'GD-20261214-ABCDE' && gv(gs.rows[1], 'Grower IP No') === 'Q9797' && gv(gs.rows[1], 'Packer IP No') === 'Q4121' &&
  gv(gs.rows[1], 'Block Reference Code or Number') === '11' && gv(gs.rows[1], 'Harvest Register Lots') === 'H-1', gs.rows[1]);
check('declaration check OK for a clean lot', /^OK/.test(gv(gs.rows[1], 'Declaration Check')), gv(gs.rows[1], 'Declaration Check'));
r = t.post(Object.assign({}, base, decl, { id: 202, lines: [decl.lines[0], Object.assign({}, decl.lines[0], { lotRef: 'H-2' }), Object.assign({}, decl.lines[0], { lotRef: '' }), Object.assign({}, decl.lines[0], { lotRef: 'NOPE' })] }));
const dc = gv(gs.rows[2], 'Declaration Check');
check('declaration check flags the >24 h lot, the unlinked line and the unknown lot', /Line 2: lot H-2 flagged/.test(dc) && /Line 3: not linked/.test(dc) && /Line 4: lot NOPE not found/.test(dc), dc);
check('identity lines joined with ; per column', gv(gs.rows[2], 'Harvest Register Lots') === 'H-1; H-2; ; NOPE', gv(gs.rows[2], 'Harvest Register Lots'));
check('declaration duplicate send not written twice', t.post(Object.assign({}, base, decl)).status === 'duplicate' && gs.rows.length === 3);

// Picker training: one row per attendee
const tr = { type: 'ica30training', id: 301, authName: 'Chris Coetzee', authHash: h('Chris Coetzee', '1111'), sessionId: 'TS-20261214-XYZ', businessName: 'SETH', businessIp: 'Q9797',
  trainingDate: '2026-12-14', trainingType: 'Induction (new picker)', trainingDetails: 'Hard fruit check', controllerName: 'Chris Coetzee', controllerSignature: 'data:image/jpeg;base64,BBBB',
  attendees: [{ name: 'Jason Halo', signature: 'data:image/jpeg;base64,CCCC' }, { name: 'Ken Liang', signature: 'data:image/jpeg;base64,DDDD' }, { name: 'Steven Si', signature: 'data:image/jpeg;base64,EEEE' }] };
r = t.post(Object.assign({}, base, tr));
const ts = t.sheets['ICA-30 Picker Training Register'];
const th = ts.rows[0];
const tv = (row, name) => row[th.indexOf(name)];
check('training: 3 attendee rows with the same session', r.status === 'ok' && ts.rows.length === 4 && ts.rows.slice(1).every((x) => tv(x, 'Session ID') === 'TS-20261214-XYZ'), ts.rows.length);
check('training rows: names, numbers, own signatures, controller on each', tv(ts.rows[2], 'Employee Name') === 'Ken Liang' && tv(ts.rows[2], 'Attendee No') === 2 && tv(ts.rows[2], 'Employee Signature').includes('DDDD') &&
  tv(ts.rows[3], 'Certification Controller (Trainer)') === 'Chris Coetzee' && tv(ts.rows[3], 'Attendees In Session') === 3, ts.rows[2]);
check('training rows: unique record IDs', new Set(ts.rows.slice(1).map((x) => tv(x, 'Record ID'))).size === 3);
check('training: sent again = duplicate, no extra rows', t.post(Object.assign({}, base, tr)).status === 'duplicate' && ts.rows.length === 4);

// Visitor: new columns, phone cleaned, open form (no PIN)
r = t.post(Object.assign({}, base, { type: 'visitor', id: 401, date: '2026-12-14', visitorName: 'Sam', purpose: 'Delivery', timeIn: '08:00', phone: '0412 345 678x', cameFrom: 'Childers', goingTo: 'Packing shed', visitorSignature: 'data:image/jpeg;base64,FFFF', host: 'Chris Coetzee' }));
const vs = t.sheets['Visitor Log'];
const vh = vs.rows[0];
check('visitor saved without PIN', r.status === 'ok', r);
check('visitor columns: phone (digits only), came from, going to, signature', vs.rows[1][vh.indexOf('Phone')] === '0412 345 678' && vs.rows[1][vh.indexOf('Where Have You Come From (Town / Last Property Visited)')] === 'Childers' &&
  vs.rows[1][vh.indexOf('Where Are You Going On The Farm')] === 'Packing shed' && String(vs.rows[1][vh.indexOf('Visitor Signature')]).includes('FFFF'), vh);

// Existing locked forms still admin-only (ICA access does not open them)
r = t.post(Object.assign({}, base, { type: 'complaint', id: 501, authName: 'Wayne Taylor', authHash: h('Wayne Taylor', '2222'), complaintNo: 'C1' }));
check('ICA access does not unlock Freshcare locked forms', r.code === 'auth' && /worker/.test(r.message), r);
r = t.post(Object.assign({}, base, { type: 'complaint', id: 502, authName: 'Admin NoIca', authHash: h('Admin NoIca', '4444'), complaintNo: 'C1' }));
check('admin without ICA access still opens Freshcare locked forms', r.status === 'ok', r);

// Menu setup creates the three tabs
const t2 = load();
t2.sandbox.showMessage = () => {};
t2.sandbox.setupIca30Tabs();
check('Set up ICA-30 tabs creates all three tabs + Users column', ['Grower Declarations', 'ICA-30 Harvest & Storage Register', 'ICA-30 Picker Training Register'].every((n) => t2.sheets[n] && t2.sheets[n].rows.length === 1) && t2.sheets.Users.rows[0].indexOf('ICA-30 Access') !== -1);

console.log(failures ? failures + ' FAILURE(S)' : 'ALL PASSED');
process.exit(failures ? 1 : 0);
