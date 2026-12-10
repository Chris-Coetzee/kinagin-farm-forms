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
check('one row per asset in the Assets tab (all 5, including the hidden Scrap Yard one)', rs.rows.length === 10 && r.total === 9 && r.added === 9, r);
check('description columns copied from Assets', rowOf('v3')[c('Name')] === '2018 TOYOTA HILUX' && rowOf('v3')[c('Rego')] === '505 ZQM' && rowOf('T11')[c('Register Status')] === 'Scrap Yard' && rowOf('T22')[c('Reads In')] === 'hours' && rowOf('P1')[c('Reads In')] === '');
check('header notes added', rs.notes > 3);
check('setting up again adds nothing', t.sandbox.setupReadingsTab(t.ss).added === 0 && rs.rows.length === 10);
check('ping says readings:true', t.get({ ping: '1' }).readings === true && t.get({ ping: '1' }).version === 10);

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
check('editing the Assets tab adds a Current Readings row', !!rowOf('T30') && rs.rows.length === 11, rs.rows.length);
t.sheets['Assets'].rows.push(['T31', 'Another Tractor', 'Tractor', 'Tractors', '', 'Active', 'Y', 'Y', 'hours', 'Y']);
t.post({ type: 'fuel', id: 6, token: TOK, date: today, equipment: 'Another Tractor', assetId: 'T31', engineHours: '10', litres: '5', operator: 'X' });
check('a fuel record for a brand-new asset adds its row and reading', rowOf('T31') && rowOf('T31')[c('Form Hours')] === 10 && rs.rows.length === 12, rs.rows);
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
check('service worker cache bumped (v20 or later)', /const CACHE = 'kinagin-v(2[0-9]|[3-9][0-9])'/.test(sw));
const rep = fs.readFileSync(path.join(__dirname, '..', 'report.html'), 'utf8');
check('report keeps readings when it refreshes the shared cache', /readings: data\.readings \|\| \[\]/.test(rep));

// ---- notes alias: "Other" + Notes "Buggy 2" = Kubota ATV No 2 = A2 (owner, Dec 2026) ----
const G = load();
G.props.KINAGIN_TOKEN = 'k';
G.get({ action: 'assets', token: 'k' });
G.sheets['Assets'].rows = [['Asset ID', 'Name', 'Type', 'Group', 'Register Status', 'Selectable', 'Uses Fuel', 'Meter', 'Track Service'],
  ['A1', 'KUBOTA 900XTW-SP', 'UTV', 'ATVs, UTVs & bikes', 'Active', 'Y', 'Y', 'hours', 'Y'],
  ['A2', 'Kubota RTV-X1140W', 'UTV', 'ATVs, UTVs & bikes', 'Active', 'Y', 'Y', 'hours', 'Y'],
  ['A3', 'Kubota RTV-X1140W', 'UTV', 'ATVs, UTVs & bikes', 'Active', 'Y', 'Y', 'hours', 'Y'],
  ['I25', '75HP Pump #1', 'Diesel irrigation pump', 'Irrigation pumps', '', '', 'Y', 'hours', 'Y']];
G.sandbox.setupReadingsTab(G.ss);
const GR = G.sheets['Current Readings']; const GH = GR.rows[0]; const gc = (h) => GH.indexOf(h);
const grow = (id) => GR.rows.find((x, i) => i > 0 && x[0] === id);
check('extra pumps get Current Readings rows (hours) even though they are not in the Assets tab',
  ['DAM1', 'DAM3', 'DAM6', 'RVP1'].every((id) => grow(id) && grow(id)[gc('Reads In')] === 'hours') && GR.rows.length === 1 + 4 + 4, GR.rows.map((x) => x[0]));
const ga = G.get({ action: 'assets', token: 'k' });
check('phones receive the extra pumps in the assets reply, grouped Irrigation pumps', ['DAM1', 'DAM3', 'DAM6', 'RVP1'].every((id) => ga.assets.some((a) => a.id === id && a.group === 'Irrigation pumps' && a.selectable === 'Y' && a.usesFuel === 'Y' && a.meter === 'hours')));
check('notes alias: Buggy 2 -> A2, Buggy 3 -> A3, Bungy 4 -> A4, Irrigation -> none',
  G.sandbox.assetIdFromNotes('Buggy 2') === 'A2' && G.sandbox.assetIdFromNotes('Buggy 3') === 'A3' && G.sandbox.assetIdFromNotes('Refill Bungy 4') === 'A4' && G.sandbox.assetIdFromNotes('Irrigation ') === '' && G.sandbox.assetIdFromNotes('Kubota 5') === '');
// live fuel record saved as Other with note Buggy 2
const gp = G.post({ type: 'fuel', id: 501, token: 'k', date: '2026-12-02', equipment: 'Other', engineHours: '120', litres: '25', notes: 'Buggy 2', operator: 'Asinate Koyamaibole' });
const gfuel = G.sheets['Diesel & Petrol'];
check('new fuel record: Other + Notes Buggy 2 is stored with Asset ID A2', gp.status === 'ok' && gfuel.rows[1][gfuel.rows[0].indexOf('Asset ID')] === 'A2', gfuel.rows);
check('and its hours go to A2 Form Hours', grow('A2')[gc('Form Hours')] === 120 && grow('A2')[gc('Form Entered By')] === 'Asinate Koyamaibole', grow('A2'));
G.post({ type: 'fuel', id: 502, token: 'k', date: '2026-12-02', equipment: 'Other', engineHours: '50', litres: '10', notes: 'Irrigation', operator: 'J' });
check('Irrigation note is left unassigned', gfuel.rows[2][gfuel.rows[0].indexOf('Asset ID')] === '');
// rebuild from old rows: Hours/Odo text only, vehicle Other
const gf = G.sheets['Diesel & Petrol'];
const putRow = (o) => { const h = gf.rows[0]; const r = h.map(() => ''); Object.keys(o).forEach((k) => { r[h.indexOf(k)] = o[k]; }); gf.rows.push(r); };
putRow({ Timestamp: 't', Date: '2026-12-03', 'Fuel Type': 'Diesel', Vehicle: 'Other', Litres: 22, 'Hours/Odo': '14653.4', 'Filled By': 'Joanna J', Notes: 'Buggy 3' });
const gsum = G.sandbox.rebuildCurrentReadings(G.ss);
check('rebuild: old Other + Buggy 3 row counted for A3, in hours (bare number, hours meter)', grow('A3')[gc('Form Hours')] === 14653.4 && grow('A3')[gc('Form km')] === '' && grow('A3')[gc('Form Entered By')] === 'Joanna J', grow('A3'));
check('rebuild: A2 keeps its fuel reading', grow('A2')[gc('Form Hours')] === 120);
check('rebuild: Irrigation still unmatched', gsum.unmatched['Other'] >= 1, gsum);
const again = JSON.stringify(GR.rows); G.sandbox.rebuildCurrentReadings(G.ss);
check('rebuild is stable', JSON.stringify(GR.rows) === again);

// ---- diesel trailer filled into SEVERAL machines: every machine's reading reaches Current Readings ----
const M = load(); M.props.KINAGIN_TOKEN = 'k';
M.get({ action: 'assets', token: 'k' });
M.sheets['Assets'].rows = [['Asset ID', 'Name', 'Type', 'Group', 'Rego', 'Register Status', 'Selectable', 'Uses Fuel', 'Meter', 'Track Service'],
  ['T5', 'John Deere 6110M', 'Tractor', 'Tractors', '', 'Active', 'Y', 'Y', 'hours', 'Y'],
  ['v3', '2018 TOYOTA HILUX', 'Ute', 'Utes & cars', '505 ZQM', 'Active', 'Y', 'Y', 'km', 'Y'],
  ['WS24', 'MS170 Chainsaw', 'Saw', 'Small engines', '', 'Active', 'Y', 'Y', 'none', 'Y'],
  ['WS16', 'Pressure Washer', 'Pressure Washer', 'Small engines', '', 'Active', 'Y', 'Y', 'hours', 'Y']];
M.sandbox.setupReadingsTab(M.ss);
const MR = M.sheets['Current Readings']; const MH = MR.rows[0]; const mc = (h) => MH.indexOf(h);
const mrow = (id) => MR.rows.find((x, i) => i > 0 && x[0] === id);
const multi = { type: 'fuel', id: 900, token: 'k', date: '2026-12-10', fuelType: 'Diesel', fillSource: 'Diesel trailer – fill the trailer from the bowser', openingTotal: '1000', closingTotal: '1400', litres: '400',
  operator: 'Ken Smith', timestamp: '2026-12-10T01:00:00.000Z', equipment: 'John Deere 6110M', assetId: 'T5', engineHours: '2460', odometer: '',
  dieselTrailer: '2000l Diesel Trailer (OM30) – trailer filled from the bowser',
  destinations: [{ assetId: 'T5', name: 'John Deere 6110M', litres: 120, reading: 2460, unit: 'h', meter: 'hours' },
    { assetId: 'v3', name: '2018 TOYOTA HILUX', litres: 100, reading: '123456', unit: 'km', meter: 'km' },
    { assetId: 'WS24', name: 'MS170 Chainsaw', litres: 80, reading: null, unit: 'h', meter: 'No meter installed' },
    { assetId: 'WS16', name: 'Pressure Washer', litres: 100, reading: 88.5, unit: 'h', meter: 'hours' }] };
const mres = M.post(multi);
check('multi-machine trailer fill saved', mres.status === 'ok' && mres.service && mres.service.extra === 2, mres);
const MF = M.sheets['Diesel & Petrol']; const MFH = MF.rows[0]; const mfr = MF.rows[MF.rows.length - 1];
check('Destination Machines text is written by the Sheet when the phone did not send it', mfr[MFH.indexOf('Destination Machines')] === 'T5 John Deere 6110M – 120 L – 2460 h; v3 2018 TOYOTA HILUX – 100 L – 123456 km; WS24 MS170 Chainsaw – 80 L – No meter installed; WS16 Pressure Washer – 100 L – 88.5 h', mfr[MFH.indexOf('Destination Machines')]);
check('Litres Split Check worked out by the Sheet: 400 = 400 matches', mfr[MFH.indexOf('Litres Split Check')] === 'Litres split matches fill (400 L)', mfr[MFH.indexOf('Litres Split Check')]);
check('first machine T5 is the Asset ID / hours of the record', mfr[MFH.indexOf('Asset ID')] === 'T5' && mfr[MFH.indexOf('Engine Hours')] === 2460);
check('Current Readings: the tractor (first machine) hours 2460', mrow('T5')[mc('Form Hours')] === 2460 && mrow('T5')[mc('Current Hours')] === 2460, mrow('T5'));
check('Current Readings: the ute (second machine) km 123456', mrow('v3')[mc('Form km')] === 123456 && mrow('v3')[mc('Current km')] === 123456, mrow('v3'));
check('Current Readings: the pressure washer (fourth machine) 88.5 h, entered by Ken', mrow('WS16')[mc('Form Hours')] === 88.5 && /Ken/.test(mrow('WS16')[mc('Form Entered By')]), mrow('WS16'));
check('Current Readings: the chainsaw (no meter) has no reading', mrow('WS24')[mc('Form Hours')] === '' && mrow('WS24')[mc('Form km')] === '', mrow('WS24'));
// a litres split that does not add up is saved and flagged
M.post(Object.assign({}, multi, { id: 901, timestamp: '2026-12-10T02:00:00.000Z', openingTotal: '1400', closingTotal: '1500', litres: '100', destinations: [{ assetId: 'T5', name: 'John Deere 6110M', litres: 60, reading: 2470, unit: 'h', meter: 'hours' }], engineHours: '2470' }));
const mfr2 = MF.rows[MF.rows.length - 1];
check('litres split 60 of 100: saved and flagged by the Sheet', /^Litres split doesn't match fill: machines 60 L, bowser fill 100 L \(-40 L\)$/.test(mfr2[MFH.indexOf('Litres Split Check')]), mfr2[MFH.indexOf('Litres Split Check')]);
// rebuild: wipe the Form columns, then read them back from the Diesel & Petrol rows (extra machines come from Destination Machines)
['Form km', 'Form Hours', 'Form km Date', 'Form Hours Date', 'Form Entered By'].forEach((h) => MR.rows.forEach((x, i) => { if (i > 0) x[mc(h)] = ''; }));
const msum = M.sandbox.rebuildCurrentReadings(M.ss);
check('rebuild: ute km, washer hours and the tractor hours come back from the Sheet rows', mrow('v3')[mc('Form km')] === 123456 && mrow('WS16')[mc('Form Hours')] === 88.5 && mrow('T5')[mc('Form Hours')] === 2470 && mrow('WS24')[mc('Form Hours')] === '', { v3: mrow('v3'), ws16: mrow('WS16'), t5: mrow('T5'), msum });
const msnap = JSON.stringify(MR.rows); M.sandbox.rebuildCurrentReadings(M.ss);
check('rebuild with multi-machine rows is stable', JSON.stringify(MR.rows) === msnap);
const parsed = M.sandbox.parseDestinationMachines('T6 Kubota M7040 – 120 L – 3,420 h; EX1 Sumitomo – 80 L – No meter installed; v3 Hilux - 5 L - 100 km');
check('Destination Machines text parses back (also with a comma and a plain hyphen)', parsed.length === 3 && parsed[0].assetId === 'T6' && parsed[0].reading === 3420 && parsed[1].reading === null && parsed[1].name === 'Sumitomo' && parsed[2].unit === 'km', parsed);

console.log(failures ? failures + ' FAILURE(S)' : 'ALL PASS');
process.exit(failures ? 1 : 0);
