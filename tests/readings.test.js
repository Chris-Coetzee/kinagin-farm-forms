// Current Readings tab (Apps Script v8), run in Node with in-memory stand-ins. No packages needed:
//   node tests/readings.test.js
const vm = require('vm');
const fs = require('fs');
const path = require('path');

let failures = 0;
function check(name, ok, extra) {
  console.log((ok ? 'PASS ' : 'FAIL ') + name + (ok ? '' : '  <-- ' + (extra === undefined ? '' : JSON.stringify(extra))));
  if (!ok) failures++;
}

function makeSheet(name) {
  const s = {
    name, rows: [], notes: 0,
    getName() { return name; },
    getLastRow() { return this.rows.length; },
    getLastColumn() { return this.rows.reduce((m, r) => Math.max(m, r.length), 0); },
    appendRow(r) { this.rows.push(r.slice()); },
    setFrozenRows() {}, setFrozenColumns() {},
    getDataRange() { const w = s.getLastColumn(); return { getValues: () => s.rows.map((r) => Array.from({ length: w }, (_, j) => (r[j] === undefined ? '' : r[j]))) }; },
    getRange(a, b, c, d) {
      if (typeof a === 'string') return { setNumberFormat() { return this; }, setFontWeight() { return this; } };
      const r0 = a - 1, c0 = b - 1, nr = c || 1, nc = d || 1;
      return {
        getRow: () => a, getColumn: () => b, getLastRow: () => a + nr - 1, getLastColumn: () => b + nc - 1, getNumRows: () => nr, getNumColumns: () => nc,
        getSheet: () => s,
        getValues() { return Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => { const v = (s.rows[r0 + i] || [])[c0 + j]; return v === undefined ? '' : v; })); },
        getValue() { const v = (s.rows[r0] || [])[c0]; return v === undefined ? '' : v; },
        setValues(vals) { vals.forEach((row, i) => row.forEach((v, j) => { s.rows[r0 + i] = s.rows[r0 + i] || []; s.rows[r0 + i][c0 + j] = v; })); return this; },
        setValue(v) { s.rows[r0] = s.rows[r0] || []; s.rows[r0][c0] = v; return this; },
        setFontWeight() { return this; }, setBackground() { return this; }, setNote() { s.notes++; return this; },
        createTextFinder() { const f = { matchCase: () => f, matchEntireCell: () => f, findNext: () => null }; return f; }
      };
    }
  };
  return s;
}

function load() {
  const sheets = {}; const props = {};
  const ss = { getSheetByName: (n) => sheets[n] || null, insertSheet: (n) => (sheets[n] = makeSheet(n)) };
  const sandbox = {
    SpreadsheetApp: { getActiveSpreadsheet: () => ss },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => (k in props ? props[k] : null), setProperty: (k, v) => { props[k] = v; } }) },
    ContentService: { MimeType: { JSON: 'json', JAVASCRIPT: 'js' }, createTextOutput: (t) => ({ text: t, setMimeType() { return this; } }) },
    Utilities: {
      DigestAlgorithm: { SHA_256: 1 }, Charset: { UTF_8: 1 },
      computeDigest: (a, s) => Array.from(require('crypto').createHash('sha256').update(s, 'utf8').digest()).map((b) => (b > 127 ? b - 256 : b)),
      getUuid: () => require('crypto').randomUUID(),
      formatDate: (d, tz, fmt) => {
        const p = Object.fromEntries(new Intl.DateTimeFormat('en-AU', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hourCycle: 'h23' }).formatToParts(d).map((x) => [x.type, x.value]));
        return fmt.replace('yyyy', p.year).replace('MM', p.month).replace('dd', p.day);
      }
    },
    Session: { getScriptTimeZone: () => 'Australia/Brisbane' }
  };
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'GoogleAppsScript.js'), 'utf8'), sandbox);
  const post = (o) => JSON.parse(sandbox.doPost({ postData: { contents: JSON.stringify(o) } }).text);
  const get = (p) => JSON.parse(sandbox.doGet({ parameter: p }).text);
  return { sandbox, sheets, props, ss, post, get };
}

const t = load();
t.props.KINAGIN_TOKEN = 'k';
const TOK = 'k';
const today = t.sandbox.todayYmd();
const S = require(path.join(__dirname, '..', 'service-due.js'));
const daysAgo = (n) => S.addDays(today, -n);

// ---- register: 5 assets (one hidden), loaded as a connector would ----
t.get({ action: 'assets', token: TOK }); // creates the servicing tabs
t.sheets['Assets'].rows = [['Asset ID', 'Name', 'Type', 'Group', 'Rego', 'Register Status', 'Selectable', 'Uses Fuel', 'Meter', 'Track Service'],
  ['v3', '2018 TOYOTA HILUX', 'Ute', 'Utes & cars', '505 ZQM', 'Active', 'Y', 'Y', 'km', 'Y'],
  ['T22', 'John Deere 6110', 'Tractor', 'Tractors', '', 'Under Repair', '', 'Y', 'hours', 'Y'],
  ['T11', 'Massey Ferguson 275', 'Tractor', 'Tractors', '', 'Scrap Yard', '', 'Y', 'hours', 'Y'],
  ['v24', 'Yamaha Agbike 2000', 'ATV', 'ATVs, UTVs & bikes', 'ABC1', 'Active', 'Y', 'Y', 'km', 'Y'],
  ['P1', 'Pressure washer', 'Pump', 'Workshop equipment', '', 'Active', 'Y', 'N', 'none', 'N']];

// ---- set up the tab ----
let r = t.sandbox.setupReadingsTab(t.ss);
const rs = t.sheets['Current Readings'];
const H = rs.rows[0];
const c = (h) => H.indexOf(h);
const rowOf = (id) => rs.rows.find((x, i) => i > 0 && x[0] === id);
check('Current Readings tab created with the agreed headings', JSON.stringify(H) === JSON.stringify(t.sandbox.READINGS_HEADERS) && H.length === 22, H);
check('one row per asset in the Assets tab (all 5, including the hidden Scrap Yard one)', rs.rows.length === 6 && r.total === 5 && r.added === 5, r);
check('description columns copied from Assets', rowOf('v3')[c('Name')] === '2018 TOYOTA HILUX' && rowOf('v3')[c('Rego')] === '505 ZQM' && rowOf('T11')[c('Register Status')] === 'Scrap Yard' && rowOf('T22')[c('Reads In')] === 'hours' && rowOf('P1')[c('Reads In')] === '');
check('header notes added', rs.notes > 3);
check('setting up again adds nothing', t.sandbox.setupReadingsTab(t.ss).added === 0 && rs.rows.length === 6);
check('ping says readings:true', t.get({ ping: '1' }).readings === true && t.get({ ping: '1' }).version === 8);

// ---- typing a km reading ----
const sched = t.sheets['Service Schedule'];
const SH = sched.rows[0];
const sc = (h) => SH.indexOf(h);
sched.rows.push(SH.map((h) => ({ 'Asset ID': 'v3', 'Asset Name': '2018 TOYOTA HILUX', 'Service Type': 'General service', 'Interval km': 10000, 'Last Service km': 190000, 'Last Service Date': daysAgo(30) }[h] || '')));
const v3 = rowOf('v3');
v3[c('Enter km')] = 199000;
t.sandbox.onEdit({ source: t.ss, range: rs.getRange(v3 === rs.rows[1] ? 2 : 2, c('Enter km') + 1, 1, 1) });
check('typing a km reading fills in today as its date', v3[c('Date of Reading')] === today, v3);
check('Current km = the typed reading, source Typed in sheet', v3[c('Current km')] === 199000 && v3[c('Current Source')] === 'Typed in sheet' && v3[c('Current Reading Date')] === today, v3);
check('Service Schedule Current km comes from the readings tab', sched.rows[1][sc('Current km')] === 199000 && sched.rows[1][sc('Reading Source')] === 'Typed in sheet');
check('Service Schedule status uses it (1000 km left = OK)', sched.rows[1][sc('Status')] === 'OK' && sched.rows[1][sc('km Left')] === 1000, sched.rows[1]);
let a = t.get({ action: 'assets', token: TOK });
check('phones get readings in the assets reply', Array.isArray(a.readings) && a.readings.find((x) => x.assetId === 'v3').km === 199000, a.readings);
check('schedule served to phones carries the effective reading', a.schedule.find((x) => x.assetId === 'v3').currentKm === 199000);

// ---- fuel form reading ----
const fuelRes = t.post({ type: 'fuel', id: 1, token: TOK, date: today, equipment: '2018 TOYOTA HILUX', assetId: 'v3', odometer: '199900', litres: '50', operator: 'Wayne Taylor' });
check('fuel record saved', fuelRes.status === 'ok' && fuelRes.service.reading.applied === true, fuelRes);
check('Form km / date / entered by filled from the fuel record', v3[c('Form km')] === 199900 && v3[c('Form km Date')] === today && v3[c('Form Entered By')] === 'Wayne Taylor', v3);
check('Current = the newer, higher form reading; source App form', v3[c('Current km')] === 199900 && /App form \(Wayne Taylor\)/.test(v3[c('Current Source')]), v3);
check('typed reading kept in its own column', v3[c('Enter km')] === 199000);
check('Schedule now due soon (100 km left)', sched.rows[1][sc('Current km')] === 199900 && sched.rows[1][sc('Status')] === 'Due soon', sched.rows[1]);

// ---- a lower reading never overwrites a higher one, and is flagged ----
t.post({ type: 'fuel', id: 2, token: TOK, date: today, equipment: '2018 TOYOTA HILUX', assetId: 'v3', odometer: '19990', litres: '20', operator: 'John S' });
check('lower reading ignored', v3[c('Form km')] === 199900 && v3[c('Current km')] === 199900, v3);
check('lower reading flagged in Form Check and Reading Check', /Lower reading ignored: 19,990 km/.test(v3[c('Form Check')]) && /Lower reading ignored/.test(v3[c('Reading Check')]) && /John S/.test(v3[c('Form Check')]), v3);
t.post({ type: 'fuel', id: 3, token: TOK, date: today, equipment: '2018 TOYOTA HILUX', assetId: 'v3', odometer: '200100', litres: '20', operator: 'Wayne Taylor' });
check('next good reading accepted and clears the flag', v3[c('Form km')] === 200100 && v3[c('Form Check')] === '', v3);

// ---- typed reading newer than a higher form reading (meter replaced) ----
v3[c('Enter km')] = 50; v3[c('Date of Reading')] = S.addDays(today, 1);
t.sandbox.recalcReadings(t.ss);
check('newer typed reading wins even if lower, with a warning', v3[c('Current km')] === 50 && /Typed 50 km is lower than the form reading 200,100 km/.test(v3[c('Reading Check')]), v3);
t.post({ type: 'fuel', id: 4, token: TOK, date: S.addDays(today, 2), equipment: '2018 TOYOTA HILUX', assetId: 'v3', odometer: '120', litres: '20', operator: 'Wayne Taylor' });
check('a later refuel above the typed reading is accepted', v3[c('Form km')] === 120 && v3[c('Current km')] === 120 && v3[c('Reading Check')] === '', v3);
v3[c('Enter km')] = ''; v3[c('Date of Reading')] = ''; v3[c('Form km')] = 200100; v3[c('Form km Date')] = today;
t.sandbox.recalcReadings(t.ss);

// ---- hours machine; an old phone sends only the name ----
t.post({ type: 'fuel', id: 5, token: TOK, date: today, equipment: 'John Deere 6110', engineHours: '4430.5', litres: '80', operator: 'Jolly L' });
const t22 = rowOf('T22');
check('old fuel name matched to T22, hours stored', t22[c('Form Hours')] === 4430.5 && t22[c('Current Hours')] === 4430.5 && t22[c('Form Hours Date')] === today, t22);
check('typed hours column wins when newer', (() => { t22[c('Enter Hours')] = 4500; t22[c('Date of Reading')] = S.addDays(today, 1); t.sandbox.recalcReadings(t.ss); return t22[c('Current Hours')] === 4500 && /Typed in sheet/.test(t22[c('Current Source')]); })(), t22);
t22[c('Source / Note')] = 'read at workshop'; t.sandbox.recalcReadings(t.ss);
check('Source / Note is shown as the source', t22[c('Current Source')] === 'read at workshop', t22);

// ---- new assets get a row ----
t.sheets['Assets'].rows.push(['T30', 'New Tractor', 'Tractor', 'Tractors', '', 'Active', 'Y', 'Y', 'hours', 'Y']);
t.sandbox.onEdit({ source: t.ss, range: t.sheets['Assets'].getRange(7, 1, 1, 1) });
check('editing the Assets tab adds a Current Readings row', !!rowOf('T30') && rs.rows.length === 7, rs.rows.length);
t.sheets['Assets'].rows.push(['T31', 'Another Tractor', 'Tractor', 'Tractors', '', 'Active', 'Y', 'Y', 'hours', 'Y']);
t.post({ type: 'fuel', id: 6, token: TOK, date: today, equipment: 'Another Tractor', assetId: 'T31', engineHours: '10', litres: '5', operator: 'X' });
check('a fuel record for a brand-new asset adds its row and reading', rowOf('T31') && rowOf('T31')[c('Form Hours')] === 10 && rs.rows.length === 8, rs.rows);
t.sheets['Assets'].rows.push(['T32', 'Third Tractor', 'Tractor', 'Tractors', '', 'Active', 'Y', 'Y', 'hours', 'Y']);
t.sandbox.onOpen();
check('opening the Sheet adds new assets too', !!rowOf('T32'));
t.sheets['Assets'].rows[1][1] = '2018 TOYOTA HILUX (renamed)';
t.sandbox.syncReadingsAssets(t.ss);
check('renamed asset updates the copied Name and keeps typed/form data', rowOf('v3')[c('Name')] === '2018 TOYOTA HILUX (renamed)' && rowOf('v3')[c('Form km')] === 200100);
t.sheets['Assets'].rows[1][1] = '2018 TOYOTA HILUX';
t.sandbox.syncReadingsAssets(t.ss);

// ---- typed on the Service Schedule moves to Current Readings ----
sched.rows[1][sc('Current km')] = 201000;
t.sandbox.onEdit({ source: t.ss, range: sched.getRange(2, sc('Current km') + 1, 1, 1) });
check('a km typed on the Service Schedule is moved to Current Readings', rowOf('v3')[c('Enter km')] === 201000 && rowOf('v3')[c('Current km')] === 201000 && rowOf('v3')[c('Source / Note')] === 'Typed on Service Schedule', rowOf('v3'));

// ---- rebuild from existing fuel records ----
const live = load();
live.props.KINAGIN_TOKEN = 'k';
live.get({ action: 'assets', token: 'k' });
live.sheets['Assets'].rows = t.sheets['Assets'].rows.map((x) => x.slice());
live.sandbox.setupReadingsTab(live.ss);
const L = live.sheets['Current Readings'];
const LH = L.rows[0]; const lc = (h) => LH.indexOf(h);
const lrow = (id) => L.rows.find((x, i) => i > 0 && x[0] === id);
// manual seeds, the way the backfill will do it
lrow('v3')[lc('Enter km')] = 195702; lrow('v3')[lc('Date of Reading')] = '2025-03-05'; lrow('v3')[lc('Source / Note')] = 'Maintenance Record';
lrow('v24')[lc('Ignore Form Readings Up To')] = '2026-11-30';
const fuel = live.sheets['Diesel & Petrol'] = makeSheet('Diesel & Petrol');
fuel.rows = [['Timestamp', 'Date', 'Fuel Type', 'Equipment', 'Vehicle', 'Hours/Odo', 'Filled By', 'Notes', 'Signature', 'Odometer (km)', 'Engine Hours', 'Asset ID'],
  ['t1', '2026-11-26', 'Diesel', 'Yamaha Agbike 2000', 'Yamaha Agbike 2000', '88888', 'Jialiang Ge', '', 'data:image/jpeg;base64,AAAA', '', '', ''],
  ['t2', '2026-11-26', 'Diesel', 'Yamaha Agbike 2000', 'Yamaha Agbike 2000', '11111', 'Jialiang Ge', '', 'sig', '', '', ''],
  ['t3', '2026-12-01', 'Diesel', '2018 TOYOTA HILUX', '2018 TOYOTA HILUX', '200,500', 'Jason', '', 'sig', '', '', ''],
  ['t4', '2026-12-02', 'Diesel', '2018 TOYOTA HILUX', '2018 TOYOTA HILUX', '', 'Jason', 'Test', 'sig', 999999, '', 'v3'],
  ['t5', '2026-12-03', 'Diesel', 'John Deere 6110', 'John Deere 6110', '258 km / 354 h', 'John S', '', 'sig', '', '', ''],
  ['t6', '2026-12-04', 'Diesel', 'John Deere 6110', 'John Deere 6110', '', 'John S', '', 'sig', '', 360, 'T22'],
  ['t7', '2026-12-05', 'Diesel', 'John Deere 6110', 'John Deere 6110', '', 'John S', '', 'sig', '', 100, 'T22'],
  ['t8', '2026-12-05', 'Diesel', 'Other', 'Other', '16567.7', 'Asinate', 'Buggy 2', 'sig', '', '', ''],
  ['t9', '2026-12-05', 'Diesel', 'Grader 2153', 'Grader 2153', '', 'Wayne', '', 'sig', '', '', ''],
  ['t10', '2026-12-06', 'Diesel', '2018 TOYOTA HILUX', '2018 TOYOTA HILUX', '', 'Wayne', '', 'sig', 201000, '', 'v3']];
let sum = live.sandbox.rebuildCurrentReadings(live.ss);
check('rebuild: counts', sum.records === 10 && sum.withReading === 8 && sum.noReading === 1 && sum.skippedTest === 1 && sum.unmatchedCount === 1 && sum.ignored === 2 && sum.lower === 1, sum);
check('rebuild: unmatched names reported (Other)', sum.unmatched['Other'] === 1, sum.unmatched);
check('rebuild: v3 latest = 201,000 km from the later record, by Wayne; the Test row was skipped', lrow('v3')[lc('Form km')] === 201000 && lrow('v3')[lc('Form km Date')] === '2026-12-06' && lrow('v3')[lc('Form Entered By')] === 'Wayne', lrow('v3'));
check('rebuild: typed seed untouched, newest wins', lrow('v3')[lc('Enter km')] === 195702 && lrow('v3')[lc('Current km')] === 201000 && lrow('v3')[lc('Current Source')] === 'App form (Wayne)');
check('rebuild: text "258 km / 354 h" and hours parsed; lower 100 h flagged', lrow('T22')[lc('Form Hours')] === 360 && /Lower reading ignored: 100 h/.test(lrow('T22')[lc('Form Check')]), lrow('T22'));
check('rebuild: km 258 from the text also stored for the tractor', lrow('T22')[lc('Form km')] === 258);
check('rebuild: Ignore Form Readings Up To drops the test readings', lrow('v24')[lc('Form km')] === '' && lrow('v24')[lc('Current km')] === '', lrow('v24'));
check('rebuild: assets with a form reading counted', sum.assetsWithFormReading === 2, sum);
const snap = JSON.stringify(L.rows);
sum = live.sandbox.rebuildCurrentReadings(live.ss);
check('rebuild twice gives the same sheet', JSON.stringify(L.rows) === snap);
// the Service Schedule picks the rebuilt readings up
const LS = live.sheets['Service Schedule'];
live.sandbox.recalcServiceSchedule();
check('menu functions exist', typeof live.sandbox.setupReadingsMenu === 'function' && typeof live.sandbox.rebuildReadingsMenu === 'function');
live.sandbox.rebuildReadingsMenu(); // no UI in the mock: must not throw

// ---- the phone's "last known reading" uses the Current Readings tab, even with no schedule row ----
const lr = S.latestReadings('v24', [], [], [{ assetId: 'v24', km: 5200, hours: null, date: '2026-12-08', source: 'Typed in sheet' }]);
check('phone: last known reading from the readings tab', lr.km === 5200 && /Typed in sheet 8 Dec 2026/.test(lr.kmFrom), lr);
check('phone: a newer unsynced refuel on the phone still wins', S.latestReadings('v24', [], [{ type: 'fuel', assetId: 'v24', odometer: 5300, date: '2026-12-09' }], [{ assetId: 'v24', km: 5200 }]).km === 5300);
check('phone: works with no readings argument (older cache)', S.latestReadings('v24', [{ assetId: 'v24', currentKm: 10 }], []).km === 10);
const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
check('service worker cache bumped to v19', /const CACHE = 'kinagin-v19'/.test(sw));
const rep = fs.readFileSync(path.join(__dirname, '..', 'report.html'), 'utf8');
check('report keeps readings when it refreshes the shared cache', /readings: data\.readings \|\| \[\]/.test(rep));

console.log(failures ? failures + ' FAILURE(S)' : 'ALL PASS');
process.exit(failures ? 1 : 0);
