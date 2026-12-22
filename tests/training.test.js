'use strict';
// Multi-person training sessions in GoogleAppsScript.js (Node, no packages, never online).
// Run: node tests/training.test.js
const vm = require('vm');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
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
const salt = t.get({ action: 'users', token: 'secret-1' }).salt;
const h = (name, pin) => t.sandbox.hashPin(salt, name, pin);
const base = { token: 'secret-1', business: 'Seth', formVersion: 'x', savedOnPhone: 'now' };
const admin = { authName: 'Chris Coetzee', authHash: h('Chris Coetzee', '1111') };

check('script version 15', t.sandbox.SCRIPT_VERSION === 15);
check('ping says trainingSessions:true (version 15)', t.get({ ping: '1' }).trainingSessions === true && t.get({ ping: '1' }).version === 15);

// An old single-trainee record from an older phone app is written exactly as before
let r = t.post(Object.assign({}, base, admin, { type: 'training', id: 1, date: '2026-12-01', trainee: 'Wayne', topic: 'Biosecurity', trainer: 'Chris', expiry: '', certificateNo: '', competencyChecked: 'Yes', signOff: 'Wayne – confirmed on phone 2026-12-01 08:00' }));
const ts = t.sheets['Training Register'];
check('old single-trainee record still saves as one row', r.status === 'ok' && ts.rows.length === 2, r);
const th = () => ts.rows[0];
const tv = (row, name) => row[th().indexOf(name)];
check('old record: trainee, topic, sign-off kept', tv(ts.rows[1], 'Trainee') === 'Wayne' && tv(ts.rows[1], 'Topic') === 'Biosecurity' && /Wayne – confirmed/.test(tv(ts.rows[1], 'Trainee Sign-off')), ts.rows[1]);

// A multi-person session: one row per person, each with their own signature
const session = Object.assign({}, base, admin, { type: 'training', id: 2, sessionId: 'TR-20261216-ABC12', date: '2026-12-16', trainer: 'Chris Coetzee',
  topic: 'Basic food safety induction (before starting work); Farm chemical users course (AHCCHM307 and AHCCHM304, or equivalent); ICA-30 harvest: hard condition avocados; Other: Quad bike safety',
  topicList: 'Basic food safety induction (before starting work); Farm chemical users course (AHCCHM307 and AHCCHM304, or equivalent); ICA-30 harvest: hard condition avocados; Other: Quad bike safety',
  topicSources: 'Freshcare; ICA-30', topicOther: 'Quad bike safety', expiry: '2029-12-16', competencyChecked: 'Yes', notes: 'Shed',
  trainee: 'Jason Halo; Ken Liang; Sam Contractor',
  attendees: [
    { name: 'Jason Halo', signature: 'data:image/jpeg;base64,AAAA', signOff: 'Jason Halo – signed on phone 2026-12-16 07:30', certNo: 'CERT-1', onList: 'Yes' },
    { name: 'Ken Liang', signature: 'data:image/jpeg;base64,BBBB', signOff: 'Ken Liang – signed on phone 2026-12-16 07:30', certNo: '', onList: 'Yes' },
    { name: 'Sam Contractor', signature: 'data:image/jpeg;base64,CCCC', signOff: 'Sam Contractor – signed on phone 2026-12-16 07:31', certNo: 'X9', onList: 'No' }] });
r = t.post(session);
check('session saves', r.status === 'ok' && r.sheet === 'Training Register', r);
check('one row per person (3 new rows)', ts.rows.length === 5, ts.rows.length);
const rows = ts.rows.slice(2);
check('same Session ID, topics, sources, trainer, date on every row', rows.every((x) => tv(x, 'Session ID') === 'TR-20261216-ABC12' && /Basic food safety induction/.test(tv(x, 'Topic')) && /ICA-30 harvest/.test(tv(x, 'Topic')) && tv(x, 'Topic Source') === 'Freshcare; ICA-30' && tv(x, 'Other Topic') === 'Quad bike safety' && tv(x, 'Trainer / Provider') === 'Chris Coetzee' && tv(x, 'Date') === '2026-12-16'), rows[0]);
check('each row: own trainee, number, signature and sign-off', rows.map((x) => tv(x, 'Trainee')).join('|') === 'Jason Halo|Ken Liang|Sam Contractor' && rows.map((x) => tv(x, 'Attendee No')).join('|') === '1|2|3' &&
  String(tv(rows[1], 'Trainee Signature')).includes('BBBB') && !String(tv(rows[1], 'Trainee Signature')).includes('AAAA') && /Ken Liang – signed on phone/.test(tv(rows[1], 'Trainee Sign-off')) && tv(rows[2], 'Attendees In Session') === 3, rows[1]);
check('certificate numbers are per person', tv(rows[0], 'Certificate No.') === 'CERT-1' && tv(rows[1], 'Certificate No.') === '' && tv(rows[2], 'Certificate No.') === 'X9');
check('unique record IDs per row', new Set(rows.map((x) => tv(x, 'Record ID'))).size === 3);
check('Training Check: OK for CERT-1 person, flagged (chemical course, no certificate) for Ken', tv(rows[0], 'Training Check') === 'OK' && /certificate number missing/.test(tv(rows[1], 'Training Check')) && tv(rows[2], 'Training Check') === 'OK', rows.map((x) => tv(x, 'Training Check')));
check('Training Check column is the orange-flag column for the Training tab', t.sandbox.ICA30_CHECK.training === 'Training Check');
check('sent again = duplicate, no extra rows', t.post(session).status === 'duplicate' && ts.rows.length === 5);
check('Training Register is still admin only (worker refused)', t.post(Object.assign({}, session, { id: 3, authName: 'Wayne Taylor', authHash: h('Wayne Taylor', '2222') })).code === 'auth');
check('trainingCheck: no signature and expiry before date', /No signature/.test(t.sandbox.trainingCheck({ topic: 'x', date: '2026-12-16', expiry: '2026-01-01' })) && /Expiry date is before/.test(t.sandbox.trainingCheck({ traineeSignature: 'x', date: '2026-12-16', expiry: '2026-01-01' })));

// ICA-30 Picker Training Register saves the topics ticked
const ica = Object.assign({}, base, admin, { type: 'ica30training', id: 9, sessionId: 'TS-20261216-ZZZ', businessName: 'SETH', businessIp: 'Q9797', trainingDate: '2026-12-16',
  trainingType: 'Induction (new picker)', trainingDetails: 'Hard fruit', topicList: 'ICA-30 harvest: hard condition avocados; ICA-30 inspection at harvest: verify hard condition', topicOther: '',
  controllerName: 'Chris Coetzee', controllerSignature: 'data:image/jpeg;base64,DDDD', attendees: [{ name: 'Jason Halo', signature: 'data:image/jpeg;base64,EEEE' }, { name: 'Ken Liang', signature: 'data:image/jpeg;base64,FFFF' }] });
r = t.post(ica);
const is = t.sheets['ICA-30 Picker Training Register'];
const ih = is.rows[0];
check('ICA-30 session: 2 rows, topics on each, signatures kept', r.status === 'ok' && is.rows.length === 3 && is.rows.slice(1).every((x) => /ICA-30 inspection at harvest/.test(x[ih.indexOf('Topics Covered')])) && String(is.rows[2][ih.indexOf('Employee Signature')]).includes('FFFF'), is.rows[1]);

// An older ICA-30 tab (no topic columns) gets them added at the end
const t3 = load();
t3.props.KINAGIN_TOKEN = 'secret-1';
const ss3 = t3.sandbox.SpreadsheetApp.getActiveSpreadsheet();
const u3 = t3.sandbox.ensureUsersSheet(ss3); u3.rows.push(['Chris Coetzee', '1111', 'admin', 'Y']);
const salt3 = t3.get({ action: 'users', token: 'secret-1' }).salt;
const old = ss3.insertSheet('Training Register');
old.rows.push(['Timestamp', 'Date', 'Trainee', 'Topic', 'Trainer / Provider', 'Expiry', 'Certificate No.', 'Competency Checked', 'Notes', 'Trainee Sign-off', 'Record ID', 'Authorised By']);
old.rows.push(['t', '2026-12-01', 'Old Person', 'Old topic', 'Chris', '', '', '', '', 'Old Person – confirmed', 'R0', 'Chris']);
r = t3.post(Object.assign({}, session, { authName: 'Chris Coetzee', authHash: t3.sandbox.hashPin(salt3, 'Chris Coetzee', '1111') }));
check('existing Training Register tab: old columns untouched, new ones at the end, old row kept', r.status === 'ok' && old.rows[0].slice(0, 12).join('|') === 'Timestamp|Date|Trainee|Topic|Trainer / Provider|Expiry|Certificate No.|Competency Checked|Notes|Trainee Sign-off|Record ID|Authorised By' &&
  old.rows[0].indexOf('Session ID') >= 12 && old.rows[0].indexOf('Trainee Signature') >= 12 && old.rows.length === 5 && old.rows[1][2] === 'Old Person', old.rows[0]);

console.log(failures ? failures + ' FAILURE(S)' : 'ALL PASSED');
process.exit(failures ? 1 : 0);
