'use strict';
// Machinery Pre-start and machinery faults in GoogleAppsScript.js (Node, no packages, never online).
// Run: node tests/prestart.test.js
const vm = require('vm');
const fs = require('fs');
const path = require('path');
const src = fs.readFileSync(path.join(__dirname, 'fuel-stock.test.js'), 'utf8');
const { load } = eval('(function () {' + src.slice(src.indexOf('function makeSheet'), src.indexOf('// ---------------- Fuel Stock')) + '; return { load }; })()');

let failures = 0;
function check(name, ok, extra) { console.log((ok ? 'PASS ' : 'FAIL ') + name + (ok ? '' : '  <-- ' + String(JSON.stringify(extra)).slice(0, 600))); if (!ok) failures++; }

const t = load();
t.props.KINAGIN_TOKEN = 'secret-1';
const TOK = 'secret-1';
const base = { token: TOK, business: 'Seth', formVersion: 'x', savedOnPhone: 'now' };
t.get({ action: 'assets', token: TOK });
t.sheets['Assets'].rows = [['Asset ID', 'Name', 'Type', 'Group', 'Rego', 'Register Status', 'Selectable', 'Uses Fuel', 'Meter', 'Track Service'],
  ['T22', 'John Deere 6110', 'Tractor', 'Tractors', '', 'Active', 'Y', 'Y', 'hours', 'Y'],
  ['v3', '2018 TOYOTA HILUX', 'Ute', 'Utes & cars', '505 ZQM', 'Active', 'Y', 'Y', 'km', 'Y']];
const sched = t.sheets['Service Schedule'];
sched.rows = [sched.rows[0]];
sched.rows.push(sched.rows[0].map((h) => ({ 'Asset ID': 'T22', 'Asset Name': 'John Deere 6110', 'Service Type': 'Engine oil', 'Interval Hours': 250, 'Last Service Date': '2026-10-01', 'Last Service Hours': 1000 }[h] !== undefined ? { 'Asset ID': 'T22', 'Asset Name': 'John Deere 6110', 'Service Type': 'Engine oil', 'Interval Hours': 250, 'Last Service Date': '2026-10-01', 'Last Service Hours': 1000 }[h] : '')));

const ping = t.get({ ping: '1' });
check('script version 15', t.sandbox.SCRIPT_VERSION === 15);
check('ping: version 15, prestart:true, faults:true', ping.version === 15 && ping.prestart === true && ping.faults === true, ping);

// GET faults before anything: creates the tab, empty list, needs the key
check('faults GET needs the sync key', t.get({ action: 'faults' }).code === 'key');
let f = t.get({ action: 'faults', token: TOK });
check('faults GET creates the Machinery Faults tab and returns an empty list', f.status === 'ok' && Array.isArray(f.faults) && f.faults.length === 0 && !!t.sheets['Machinery Faults'], f);
const FH = t.sheets['Machinery Faults'].rows[0];
check('Machinery Faults headings', JSON.stringify(FH) === JSON.stringify(['Fault ID', 'Status', 'Severity', 'Reported Date', 'Asset ID', 'Machine', 'Reported By', 'Fault Items', 'Fault Description', 'Photo', 'Fixed Date', 'Fixed By', 'Repair Notes', 'Service Record ID', 'Pre-start Record ID']), FH);
check('Machinery Faults: orange rule for Open rows', (t.sheets['Machinery Faults'].rules || []).some((r) => /kinaginfaultopen/.test(r.getBooleanCondition().getCriteriaValues()[0]) && /="Open"/.test(r.getBooleanCondition().getCriteriaValues()[0])), t.sheets['Machinery Faults'].rules);

const allOk = { oil: 'OK', leaks: 'OK', tyres: 'OK', brakes: 'OK', lights: 'OK', guards: 'OK', attachments: 'N/A', extinguisher: 'OK' };
// Clean pass
let r = t.post(Object.assign({}, base, { type: 'prestart', id: 101, recordId: 'KF-PRESTART-101', date: '2026-12-20', assetId: 'T22', assetName: 'John Deere 6110',
  operator: 'Wayne Taylor', engineHours: '1200.5', checks: allOk, operatingStatus: 'Safe to use', completedBy: 'Wayne Taylor' }));
const PS = t.sheets['Machinery Pre-starts'];
const ph = () => PS.rows[0];
const pv = (row, name) => row[ph().indexOf(name)];
check('clean pre-start saved', r.status === 'ok' && r.sheet === 'Machinery Pre-starts' && PS.rows.length === 2, r);
check('pre-start headings', JSON.stringify(ph().slice(0, 12)) === JSON.stringify(['Timestamp', 'Date', 'Asset ID', 'Machine', 'Operator', 'Odometer (km)', 'Engine Hours', 'Status', 'Fault Items', 'Fault Description', 'Photo', 'Pre-start Check']), ph());
check('clean pre-start: Status Safe to use, Pre-start Check OK, no fault id', pv(PS.rows[1], 'Status') === 'Safe to use' && pv(PS.rows[1], 'Pre-start Check') === 'OK' && pv(PS.rows[1], 'Machine') === 'John Deere 6110' && pv(PS.rows[1], 'Operator') === 'Wayne Taylor' && !r.faultId, PS.rows[1]);
check('clean pre-start opens no fault', t.sheets['Machinery Faults'].rows.length === 1);
check('pre-start tab: orange rule on Pre-start Check', (PS.rules || []).some((x) => /kinaginprestartcheck/.test(x.getBooleanCondition().getCriteriaValues()[0])));
const rd = t.sheets['Current Readings'];
const rh = rd.rows[0];
const rrow = rd.rows.find((x, i) => i > 0 && x[0] === 'T22');
check('pre-start engine hours update Current Readings', rrow && Number(rrow[rh.indexOf('Form Hours')]) === 1200.5, rrow);
check('pre-start adds no Service Schedule row', sched.rows.filter((x) => x[0] === 'T22').length === 1, sched.rows);

// Fault + tag-out
r = t.post(Object.assign({}, base, { type: 'prestart', id: 102, recordId: 'KF-PRESTART-102', date: '2026-12-21', assetId: 'T22', assetName: 'John Deere 6110',
  operator: 'Ken Liang', checks: Object.assign({}, allOk, { brakes: 'Fault', leaks: 'Fault' }), faultDescription: 'Brakes soft, hydraulic leak at loader',
  operatingStatus: 'Unsafe — tagged out (do not use)', faultId: 'FLT-20261221-AAAAA', photo: 'https://example.com/p.jpg', completedBy: 'Ken Liang' }));
check('fault pre-start saved with its fault id', r.status === 'ok' && r.faultId === 'FLT-20261221-AAAAA', r);
check('fault pre-start row: Tagged out, fault items, orange check text', pv(PS.rows[2], 'Status') === 'Tagged out' && pv(PS.rows[2], 'Fault Items') === 'Fuel & hydraulic leaks; Brakes & steering' && /^TAGGED OUT: Fuel & hydraulic leaks; Brakes & steering/.test(pv(PS.rows[2], 'Pre-start Check')), PS.rows[2]);
const FT = t.sheets['Machinery Faults'];
const fh = () => FT.rows[0];
const fv = (row, name) => row[fh().indexOf(name)];
check('fault row added: Open, Tagged out, reported by operator', FT.rows.length === 2 && fv(FT.rows[1], 'Fault ID') === 'FLT-20261221-AAAAA' && fv(FT.rows[1], 'Status') === 'Open' && fv(FT.rows[1], 'Severity') === 'Tagged out' && fv(FT.rows[1], 'Reported By') === 'Ken Liang' && fv(FT.rows[1], 'Asset ID') === 'T22' && fv(FT.rows[1], 'Pre-start Record ID') === 'KF-PRESTART-102', FT.rows[1]);

// A second fault on the same machine (minor) and one on another machine
t.post(Object.assign({}, base, { type: 'prestart', id: 103, recordId: 'KF-PRESTART-103', date: '2026-12-21', assetId: 'T22', assetName: 'John Deere 6110',
  operator: 'Jason Halo', checks: Object.assign({}, allOk, { lights: 'Fault' }), faultDescription: 'Beacon not working', operatingStatus: 'Safe to use (minor fault)', completedBy: 'Jason Halo' }));
t.post(Object.assign({}, base, { type: 'prestart', id: 104, recordId: 'KF-PRESTART-104', date: '2026-12-22', assetId: 'v3', assetName: '2018 TOYOTA HILUX',
  operator: 'Jason Halo', checks: Object.assign({}, allOk, { tyres: 'Fault' }), faultDescription: 'Nearside tyre worn', operatingStatus: 'Safe to use (minor fault)', completedBy: 'Jason Halo' }));
const minorId = fv(FT.rows[2], 'Fault ID');
check('minor fault row: Severity Minor fault, Fault ID FLT-yyyymmdd-xxxxx generated when the phone sent none', fv(FT.rows[2], 'Severity') === 'Minor fault' && /^FLT-20261221-[0-9A-Z]{5}$/.test(minorId), FT.rows[2]);
const again = t.post(Object.assign({}, base, { type: 'prestart', id: 102, date: '2026-12-21', assetId: 'T22', checks: { brakes: 'Fault' }, faultId: 'FLT-20261221-AAAAA' }));
// (this test harness does not search FullRecords, so the normal duplicate check cannot fire here; the Fault ID check must still stop a second fault row)
const psBefore = PS.rows.length;
t.sandbox.addFaultFromPrestart(t.ss, { faultId: 'FLT-20261221-AAAAA', assetId: 'T22' });
check('same Fault ID is never added to Machinery Faults twice', FT.rows.length === 4, FT.rows.length);
check('resent pre-start answer ok', again.status === 'ok' || again.status === 'duplicate', again);

f = t.get({ action: 'faults', token: TOK });
check('faults GET lists the 3 open faults with machine, severity, date, operator, description', f.faults.length === 3 && f.faults.some((x) => x.faultId === 'FLT-20261221-AAAAA' && x.severity === 'Tagged out' && x.machine === 'John Deere 6110' && x.reportedBy === 'Ken Liang' && x.reportedDate === '2026-12-21' && /Brakes soft/.test(x.description)), f);

// Fault repair: tick the tagged-out fault only
const lastCols = () => JSON.stringify(sched.rows.filter((x) => x[0] === 'T22').map((x) => [x[0], x[sched.rows[0].indexOf('Service Type')], x[sched.rows[0].indexOf('Last Service Date')], x[sched.rows[0].indexOf('Last Service Hours')]]));
const before = lastCols();
r = t.post(Object.assign({}, base, { type: 'service', id: 201, recordId: 'KF-SERVICE-201', date: '2026-12-22', assetId: 'T22', assetName: 'John Deere 6110',
  serviceType: 'Fault repair', engineHours: 1210, workDone: 'Replaced brake master cylinder and loader hose', doneBy: 'Chris Coetzee', fixedFaultIds: ['FLT-20261221-AAAAA'], completedBy: 'Chris Coetzee' }));
check('service reply lists the fixed fault', r.status === 'ok' && r.faults && r.faults.fixed === 1, r);
check('ticked fault is Fixed with date, fixed by, repair notes and service record id', fv(FT.rows[1], 'Status') === 'Fixed' && fv(FT.rows[1], 'Fixed Date') === '2026-12-22' && fv(FT.rows[1], 'Fixed By') === 'Chris Coetzee' && /master cylinder/.test(fv(FT.rows[1], 'Repair Notes')) && fv(FT.rows[1], 'Service Record ID') === 'KF-SERVICE-201', FT.rows[1]);
check('unticked fault on the same machine stays Open', fv(FT.rows[2], 'Status') === 'Open', FT.rows[2]);
check('Fault repair does not reset the scheduled service (Last Service unchanged) and adds no schedule row', lastCols() === before && sched.rows.filter((x) => x[0] === 'T22').length === 1 && !sched.rows.some((x) => /fault repair/i.test(String(x[sched.rows[0].indexOf('Service Type')]))), sched.rows);
const SR = t.sheets['Service Records'];
check('Service Records has a Faults Fixed column with the fault id', SR.rows[0].indexOf('Faults Fixed') !== -1 && SR.rows[1][SR.rows[0].indexOf('Faults Fixed')] === 'FLT-20261221-AAAAA', SR.rows);
f = t.get({ action: 'faults', token: TOK });
check('fixed fault drops from the open list and is listed as fixed', f.faults.length === 2 && !f.faults.some((x) => x.faultId === 'FLT-20261221-AAAAA') && f.fixedIds.indexOf('FLT-20261221-AAAAA') !== -1, f);

// A scheduled service that also fixes the minor fault resets that schedule as usual
r = t.post(Object.assign({}, base, { type: 'service', id: 202, recordId: 'KF-SERVICE-202', date: '2026-12-22', assetId: 'T22', assetName: 'John Deere 6110',
  serviceType: 'Engine oil', engineHours: 1211, workDone: 'Oil and filter, beacon replaced', doneBy: 'Chris Coetzee', fixedFaultIds: [minorId, fv(FT.rows[3], 'Fault ID')] }));
const sh = sched.rows[0];
const srow = sched.rows.find((x) => x[0] === 'T22' && x[sh.indexOf('Service Type')] === 'Engine oil');
check('scheduled service still resets its schedule', String(srow[sh.indexOf('Last Service Date')]).slice(0, 10) === '2026-12-22' && Number(srow[sh.indexOf('Last Service Hours')]) === 1211, srow);
check('minor fault fixed by the scheduled service', fv(FT.rows[2], 'Status') === 'Fixed', FT.rows[2]);
check('a fault of another machine cannot be fixed from this machine\'s service', fv(FT.rows[3], 'Status') === 'Open' && r.faults.skipped.length === 1, r.faults);
f = t.get({ action: 'faults', token: TOK });
check('only the Hilux fault is still open', f.faults.length === 1 && f.faults[0].assetId === 'v3', f);

// Older phone app: service without fixedFaultIds changes nothing
r = t.post(Object.assign({}, base, { type: 'service', id: 203, date: '2026-12-22', assetId: 'v3', assetName: '2018 TOYOTA HILUX', serviceType: 'General service', odometer: 150000, workDone: 'x', doneBy: 'Chris Coetzee' }));
check('service from an older app (no fault ticks) leaves faults open', r.status === 'ok' && fv(FT.rows[3], 'Status') === 'Open', r);

console.log(failures ? failures + ' FAILURE(S)' : 'ALL PASSED');
process.exit(failures ? 1 : 0);
