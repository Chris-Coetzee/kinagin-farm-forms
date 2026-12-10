// Runs GoogleAppsScript.js in Node with in-memory stand-ins for the Google services.
// No packages needed:  node tests/apps-script.test.js
const vm = require('vm');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

let failures = 0;
function check(name, ok, extra) {
  console.log((ok ? 'PASS ' : 'FAIL ') + name + (ok ? '' : '  <-- ' + (extra === undefined ? '' : JSON.stringify(extra))));
  if (!ok) failures++;
}

function makeSheet() {
  return {
    rows: [],
    getLastRow() { return this.rows.length; },
    getLastColumn() { return this.rows.reduce((m, r) => Math.max(m, r.length), 0); },
    appendRow(r) { this.rows.push(r.slice()); },
    setFrozenRows() {},
    getDataRange() { const s = this; const w = s.getLastColumn(); return { getValues: () => s.rows.map((r) => Array.from({ length: w }, (_, j) => (r[j] === undefined ? '' : r[j]))) }; },
    getRange(a, b, c, d) {
      const s = this;
      if (typeof a === 'string') return { setNumberFormat() { return this; }, setFontWeight() { return this; } };
      const r0 = a - 1, c0 = b - 1, nr = c || 1, nc = d || 1;
      return {
        getValues() { return Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => { const v = (s.rows[r0 + i] || [])[c0 + j]; return v === undefined ? '' : v; })); },
        setValues(vals) { vals.forEach((row, i) => row.forEach((v, j) => { s.rows[r0 + i] = s.rows[r0 + i] || []; s.rows[r0 + i][c0 + j] = v; })); return this; },
        setFontWeight() { return this; },
        createTextFinder(needle) {
          const f = { matchCase: () => f, matchEntireCell: () => f, findNext() {
            for (let i = 0; i < nr; i++) for (let j = 0; j < nc; j++) if (String((s.rows[r0 + i] || [])[c0 + j] || '').indexOf(needle) !== -1) return {};
            return null;
          } };
          return f;
        }
      };
    }
  };
}

function load() {
  const sheets = {};
  const props = {};
  const ss = { getSheetByName: (n) => sheets[n] || null, insertSheet: (n) => (sheets[n] = makeSheet()) };
  const sandbox = {
    SpreadsheetApp: { getActiveSpreadsheet: () => ss },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => (k in props ? props[k] : null), setProperty: (k, v) => { props[k] = v; } }) },
    ContentService: { MimeType: { JSON: 'json', JAVASCRIPT: 'js' }, createTextOutput: (t) => ({ text: t, setMimeType() { return this; } }) },
    Utilities: {
      DigestAlgorithm: { SHA_256: 1 }, Charset: { UTF_8: 1 },
      computeDigest: (a, s) => Array.from(crypto.createHash('sha256').update(s, 'utf8').digest()).map((b) => (b > 127 ? b - 256 : b)),
      getUuid: () => crypto.randomUUID(),
      formatDate: (d, tz, fmt) => {
        const parts = Object.fromEntries(new Intl.DateTimeFormat('en-AU', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(d).map((p) => [p.type, p.value]));
        return fmt.replace('yyyy', parts.year).replace('MM', parts.month).replace('dd', parts.day).replace('HH', parts.hour).replace('mm', parts.minute).replace('ss', parts.second).replace(/'/g, '');
      }
    },
    Session: { getScriptTimeZone: () => 'Australia/Brisbane' }
  };
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'GoogleAppsScript.js'), 'utf8'), sandbox);
  const post = (o) => JSON.parse(sandbox.doPost({ postData: { contents: JSON.stringify(o) } }).text);
  const get = (p) => JSON.parse(sandbox.doGet({ parameter: p }).text);
  return { sandbox, sheets, props, post, get };
}

// ---- sync key is required ----
let t = load();
check('version 10', t.sandbox.SCRIPT_VERSION === 10);
check('ping is open and says a key is required', t.get({ ping: '1' }).tokenRequired === true && t.get({ ping: '1' }).keyConfigured === false);
check('no KINAGIN_TOKEN: POST refused with code nokey', t.post({ type: 'visitor', id: 1, token: 'x' }).code === 'nokey');
check('no KINAGIN_TOKEN: data GET refused', t.get({ type: 'visitor' }).code === 'nokey');
check('no KINAGIN_TOKEN: users GET refused', t.get({ action: 'users' }).code === 'nokey');
check('nothing written while refused', Object.keys(t.sheets).length === 0, Object.keys(t.sheets));
t.props.KINAGIN_TOKEN = 'secret-1';
check('missing key refused (code key)', t.post({ type: 'visitor', id: 2 }).code === 'key');
check('wrong key refused (code key)', t.post({ type: 'visitor', id: 3, token: 'secret-2' }).code === 'key');
check('right key accepted', t.post({ type: 'visitor', id: 4, token: 'secret-1', date: '2026-12-02', visitorName: 'V' }).status === 'ok');
check('key is not stored anywhere in the Sheet', !JSON.stringify(t.sheets).includes('secret-1'));
check('employees GET needs the key', t.get({ action: 'employees' }).code === 'key' && t.get({ action: 'employees', token: 'secret-1' }).status === 'ok');
check('duplicate still detected', t.post({ type: 'visitor', id: 4, token: 'secret-1' }).status === 'duplicate');

// ---- new tabs: FSQ5 column order ----
const H = (type) => t.sandbox.getHeadersForType(type);
const starts = (type, cols) => JSON.stringify(H(type).slice(0, cols.length)) === JSON.stringify(cols);
check('Chemical Authorisation columns (S11)', starts('chemauth', ['Timestamp', 'Authorised Person', 'Storage (Y/N)', 'Handling (Y/N)', 'Application (Y/N)', 'Disposal (Y/N)', "Supervisor's Signature", 'Date']), H('chemauth'));
check('Bait Stations columns (S19)', starts('bait', ['Timestamp', 'Date', 'Area / Bait Station', 'Result', 'Action Taken', 'Checked By']), H('bait'));
check('Pest Sightings columns (S19)', starts('pestsighting', ['Timestamp', 'Date', 'Location of Sighting', 'Pest Sighted / Activity', 'Name of Person Reporting', 'Action Taken', 'Completed By']), H('pestsighting'));
check('Packing Record columns (P27)', starts('packing', ['Timestamp', 'Packing Date', 'Pack Type', 'Packaging Material', 'Supplier Business Name', 'Receival Date', 'Batch ID Code', 'Quantity / Units', 'Customer and/or Destination', 'Dispatch Date', 'Completed By']), H('packing'));
check('Process Monitoring columns (P26)', starts('process', ['Timestamp', 'Date', 'Equipment', 'Line', 'Chemical Name', 'Tank Size', 'Tank Mixing Rate', 'Chemical Batch / DOM', 'WHP', 'Application Method', 'Start Time', 'Finish Time', 'Product Treated', 'Rate of Application', 'Quantity Applied', 'Contact Time (secs)', 'Monitoring Results', 'Process Adjustments', 'Name of Worker']), H('process'));
check('Complaints columns start with M4 section 1', starts('complaint', ['Timestamp', 'Complaint Number', 'Date and Time Received', 'Received By', 'How Received', 'Customer / Complainant']), H('complaint'));
check('Compost Treatment columns (S12 Treatment Record)', starts('compost', ['Timestamp', 'Entry Type', 'Treatment Site / Pile ID', 'Batch ID', 'Estimated Batch Quantity', 'Treatment Start Date', 'Treatment End Date']), H('compost'));
check('every tab ends with the common tail; each heading once', ['chemauth', 'bait', 'pestsighting', 'complaint', 'packing', 'process', 'compost', 'spray', 'harvest'].every((x) => {
  const h = H(x); return new Set(h).size === h.length && h.indexOf('Record ID') !== -1 && h.indexOf('Saved On Phone') !== -1;
}));
check('locked: chemauth + complaint have Authorised By', H('chemauth').slice(-1)[0] === 'Authorised By' && H('complaint').slice(-1)[0] === 'Authorised By');

// ---- existing tabs: new columns are appended at the end ----
t.sheets['Fertigation'] = makeSheet();
t.sheets['Fertigation'].rows.push(['Timestamp', 'Date', 'Block', 'Product', 'Rate', 'Method', 'Wind', 'Operator', 'Notes', 'Crop']);
t.sheets['Fertigation'].rows.push(['old', '2026-11-01', 'Mac 1a', 'P', '1', 'Fertigation', '', 'W', '', 'Macadamia']);
check('fertiliser record accepted', t.post({ type: 'fertigation', id: 10, token: 'secret-1', date: '2026-12-02', block: 'Mac 3', exclusionPeriod: '90', signOff: 'W – confirmed on phone 2026-12-02 07:00' }).status === 'ok');
const fh = t.sheets['Fertigation'].rows[0];
check('old Fertigation headings untouched, new ones appended', JSON.stringify(fh.slice(0, 10)) === JSON.stringify(['Timestamp', 'Date', 'Block', 'Product', 'Rate', 'Method', 'Wind', 'Operator', 'Notes', 'Crop']) && fh.indexOf('Exclusion Period (days)') > 9 && fh.indexOf('Operator Sign-off') > 9, fh);
const fr = t.sheets['Fertigation'].rows[2];
check('new values land under the new headings', fr[fh.indexOf('Exclusion Period (days)')] === '90' && /confirmed on phone/.test(fr[fh.indexOf('Operator Sign-off')]));
check('old row keeps its values', t.sheets['Fertigation'].rows[1][2] === 'Mac 1a');

// ---- locked new forms still need an admin PIN ----
check('complaint without PIN hash refused (auth)', t.post({ type: 'complaint', id: 20, token: 'secret-1', complaintNo: 'C-1' }).code === 'auth');
check('chemauth without PIN hash refused (auth)', t.post({ type: 'chemauth', id: 21, token: 'secret-1' }).code === 'auth');
check('open new form accepted without PIN', t.post({ type: 'packing', id: 22, token: 'secret-1', date: '2026-12-02', packType: 'Bag' }).status === 'ok');
const pk = t.sheets['Packing Record'];
check('packing row: Packing Date filled', pk.rows[1][pk.rows[0].indexOf('Packing Date')] === '2026-12-02');
const rows = t.get({ type: 'packing', token: 'secret-1' });
check('data GET with key returns the rows', rows.status === 'ok' && rows.rows.length === 1);

// ---- Version 6: servicing ----
const S = require(path.join(__dirname, '..', 'service-due.js'));
const shared = (src) => { const m = /\/\/ ==== SERVICE-DUE SHARED START ====\n([\s\S]*?)\/\/ ==== SERVICE-DUE SHARED END ====/.exec(src); return m ? m[1].split('\n').map((l) => l.trim()).join('\n') : null; };
const gasSrc = fs.readFileSync(path.join(__dirname, '..', 'GoogleAppsScript.js'), 'utf8');
const appSrc = fs.readFileSync(path.join(__dirname, '..', 'service-due.js'), 'utf8');
check('service-due logic is identical in the app and the Apps Script', shared(gasSrc) && shared(gasSrc) === shared(appSrc));

const today = t.sandbox.todayYmd();
const daysAgo = (n) => S.addDays(today, -n);
check('due calc: km due soon', S.compute({ intervalKm: 10000, lastKm: 190000, currentKm: 199880 }, {}, today).status === 'Due soon');
check('due calc: hours overdue', S.compute({ intervalHours: 250, lastHours: 1000, currentHours: 1260 }, {}, today).reason === 'overdue by 10 h');
check('due calc: days, whichever comes first', S.compute({ intervalDays: 180, intervalKm: 10000, lastDate: daysAgo(200), lastKm: 1000, currentKm: 2000 }, {}, today).status === 'Overdue');
check('due calc: blank intervals = No interval', S.compute({ lastKm: 1, currentKm: 2 }, {}, today).status === 'No interval');
check('due calc: interval without last service = Needs reading', S.compute({ intervalKm: 5000 }, {}, today).status === 'Needs reading');
check('due calc: settings change the due-soon window', S.compute({ intervalKm: 10000, lastKm: 0, currentKm: 9600 }, { soonKm: 500 }, today).status === 'Due soon' && S.compute({ intervalKm: 10000, lastKm: 0, currentKm: 9600 }, {}, today).status === 'OK');
check('due calc: same result in the Apps Script copy', JSON.stringify(t.sandbox.svcCompute({ intervalDays: 30, intervalHours: 100, lastDate: daysAgo(25), lastHours: 50, currentHours: 140 }, {}, today)) === JSON.stringify(S.compute({ intervalDays: 30, intervalHours: 100, lastDate: daysAgo(25), lastHours: 50, currentHours: 140 }, {}, today)));
check('message reads like "Hilux (v3): Engine oil & filter due in 120 km"', S.message({ assetId: 'v3', assetName: 'Hilux', serviceType: 'Engine oil & filter' }, S.compute({ intervalKm: 10000, lastKm: 190000, currentKm: 199880 }, {}, today)) === 'Hilux (v3): Engine oil & filter due in 120 km');

let a = t.get({ action: 'assets' });
check('assets GET needs the key', a.code === 'key');
a = t.get({ action: 'assets', token: 'secret-1' });
check('assets GET creates Assets, Service Schedule and Service Settings tabs', a.status === 'ok' && !!t.sheets['Assets'] && !!t.sheets['Service Schedule'] && !!t.sheets['Service Settings']);
check('Assets headings', JSON.stringify(t.sheets['Assets'].rows[0]) === JSON.stringify(t.sandbox.ASSETS_HEADERS));
check('Service Schedule headings', t.sheets['Service Schedule'].rows[0][0] === 'Asset ID' && t.sheets['Service Schedule'].rows[0].indexOf('Due Reason') !== -1);
check('default due-soon settings 14 days / 250 km / 25 h', a.settings.soonDays === 14 && a.settings.soonKm === 250 && a.settings.soonHours === 25);
check('ping reports assets + servicing', t.get({ ping: '1' }).assets === true && t.get({ ping: '1' }).servicing === true);

// Load a small register: headings in a different order, as a connector might write them
const as = t.sheets['Assets'];
as.rows = [['Name', 'Asset ID', 'Group', 'Register Status', 'Selectable', 'Uses Fuel', 'Meter', 'Track Service', 'Rego'],
  ['2018 TOYOTA HILUX', 'v3', 'Utes & cars', 'Active', 'Y', 'Y', 'km', 'Y', '505 ZQM'],
  ['John Deere 6110', 'T22', 'Tractors', 'Under Repair', '', 'Y', 'hours', 'Y', ''],
  ['Massey Ferguson 275', 'T11', 'Tractors', 'Scrap Yard', '', 'Y', 'hours', 'Y', ''],
  ['Massey Ferguson 135/188 Tractor', 'T18', 'Tractors', 'Stolen', '', 'Y', 'hours', 'Y', ''],
  ['75HP Pump #1', 'I25', 'Irrigation pumps', '', '', 'Y', 'Hours', 'Y', '']];
const ss2 = t.sheets['Service Schedule'];
const SH = ss2.rows[0];
const srow = (o) => SH.map((h) => (o[h] === undefined ? '' : o[h]));
ss2.rows.push(srow({ 'Asset ID': 'v3', 'Asset Name': '2018 TOYOTA HILUX', 'Service Type': 'Engine oil & filter', 'Interval Days': 365, 'Interval km': 10000, 'Last Service Date': daysAgo(100), 'Last Service km': 190000, 'Current km': 199000 }));
ss2.rows.push(srow({ 'Asset ID': 'T22', 'Asset Name': 'John Deere 6110', 'Service Type': 'General service', 'Interval Hours': 250, 'Last Service Hours': 4200, 'Current Hours': 4418.6 }));
a = t.get({ action: 'assets', token: 'secret-1' });
const byId = Object.fromEntries(a.assets.map((x) => [x.id, x]));
check('status rule: Active + Under Repair selectable; Scrap Yard + Stolen hidden; blank status (pumps) active',
  byId.v3.selectable === 'Y' && byId.T22.selectable === 'Y' && byId.T11.selectable === 'N' && byId.T18.selectable === 'N' && byId.I25.selectable === 'Y', a.assets);
check('meter normalised', byId.I25.meter === 'hours' && byId.v3.meter === 'km');
const v3row = a.schedule.find((r) => r.assetId === 'v3');
check('schedule served with status', v3row.status === 'OK' && v3row.kmLeft === 1000, v3row);

// Refuel with a km reading -> Current km updated and status recalculated in the Sheet
let r = t.post({ type: 'fuel', id: 100, token: 'secret-1', date: today, equipment: '2018 TOYOTA HILUX', assetId: 'v3', odometer: '199880', litres: '60', fuelType: 'Diesel' });
check('fuel record ok and schedule updated', r.status === 'ok' && r.service && r.service.updated === 1, r);
const col = (h) => SH.indexOf(h);
check('Current km now 199880', ss2.rows[1][col('Current km')] === 199880);
check('Reading Source says it came from the app form', /App form/.test(ss2.rows[1][col('Reading Source')]));
check('Status column recalculated to Due soon', ss2.rows[1][col('Status')] === 'Due soon' && ss2.rows[1][col('Due Reason')] === 'due in 120 km', ss2.rows[1]);
const fuelTab = t.sheets['Diesel & Petrol'];
check('fuel tab has Asset ID column with v3', fuelTab.rows[1][fuelTab.rows[0].indexOf('Asset ID')] === 'v3');
// A lower reading never overwrites a higher one
t.post({ type: 'fuel', id: 101, token: 'secret-1', date: today, equipment: '2018 TOYOTA HILUX', assetId: 'v3', odometer: '150000', litres: '20', readingLower: 'Yes' });
check('lower reading does not lower Current km', ss2.rows[1][col('Current km')] === 199880);
check('Reading Lower Than Last stored', fuelTab.rows[2][fuelTab.rows[0].indexOf('Reading Lower Than Last')] === 'Yes');
// An older phone sends only the vehicle name
t.post({ type: 'fuel', id: 102, token: 'secret-1', date: today, equipment: 'John Deere 6110', engineHours: '4430', litres: '80' });
check('old fuel name mapped to Asset ID T22', fuelTab.rows[3][fuelTab.rows[0].indexOf('Asset ID')] === 'T22');
check('T22 Current Hours updated from the old-style record', ss2.rows[2][col('Current Hours')] === 4430);
check('ambiguous MF5711SL name is not guessed', t.sandbox.assetIdForName(t.sandbox.SpreadsheetApp.getActiveSpreadsheet(), 'Massey Ferguson MF5711SL') === '');
// Refuel of a tracked asset with no schedule row adds a General service row
t.post({ type: 'fuel', id: 103, token: 'secret-1', date: today, equipment: '75HP Pump #1', assetId: 'I25', engineHours: '812', litres: '100' });
const pumpRow = ss2.rows.find((x) => x[0] === 'I25');
check('tracked asset without a schedule row gets a General service row', pumpRow && pumpRow[col('Service Type')] === 'General service' && pumpRow[col('Current Hours')] === 812);

// Service record resets Last Service
r = t.post({ type: 'service', id: 200, token: 'secret-1', date: today, assetId: 'v3', assetName: '2018 TOYOTA HILUX', serviceType: 'Engine oil & filter', odometer: '200050', workDone: 'Oil + filter', doneBy: 'Wayne Taylor', cost: '180' });
check('service record ok', r.status === 'ok' && r.sheet === 'Service Records', r);
check('Last Service reset to this service', ss2.rows[1][col('Last Service km')] === 200050 && ss2.rows[1][col('Last Service Date')] === today);
check('status back to OK after service', ss2.rows[1][col('Status')] === 'OK', ss2.rows[1]);
const svcTab = t.sheets['Service Records'];
check('Service Records columns', JSON.stringify(svcTab.rows[0].slice(0, 13)) === JSON.stringify(['Timestamp', 'Date', 'Asset ID', 'Asset', 'Service Type', 'Odometer (km)', 'Engine Hours', 'Work Done', 'Parts Used', 'Done By', 'Cost ($)', 'Photo', 'Notes']));
check('service row values', svcTab.rows[1][svcTab.rows[0].indexOf('Done By')] === 'Wayne Taylor' && svcTab.rows[1][svcTab.rows[0].indexOf('Cost ($)')] === '180');
t.post({ type: 'service', id: 201, token: 'secret-1', date: today, assetId: 'T22', assetName: 'John Deere 6110', serviceType: 'Hydraulic filter', engineHours: '4431', workDone: 'Changed filter', doneBy: 'Wayne Taylor' });
check('new service type adds a schedule row with that Last Service', ss2.rows.some((x) => x[0] === 'T22' && x[col('Service Type')] === 'Hydraulic filter' && x[col('Last Service Hours')] === 4431));
// Older service does not overwrite a newer last service
t.post({ type: 'service', id: 202, token: 'secret-1', date: daysAgo(400), assetId: 'v3', serviceType: 'Engine oil & filter', odometer: '150000', workDone: 'old', doneBy: 'X' });
check('an older service does not replace a newer one', ss2.rows[1][col('Last Service km')] === 200050);
check('service form is open (no PIN)', t.sandbox.LOCKED_TYPES.indexOf('service') === -1);
check('key still not stored anywhere', !JSON.stringify(t.sheets).includes('secret-1'));
// Settings tab changes the window
const st = t.sheets['Service Settings'];
st.rows[2][1] = 1000;
t.sandbox.recalcServiceSchedule();
check('changing Due soon - km in Service Settings is used', t.get({ action: 'schedule', token: 'secret-1' }).settings.soonKm === 1000);
// onEdit recalculates
ss2.rows[1][col('Interval km')] = 100;
t.sandbox.onEdit({ range: { getSheet: () => ({ getName: () => 'Service Schedule' }) } });
check('hand edit triggers a recalculation', ss2.rows[1][col('Status')] === 'Due soon' || ss2.rows[1][col('Status')] === 'Overdue', ss2.rows[1]);

console.log(failures ? failures + ' FAILURE(S)' : 'ALL PASS');
process.exit(failures ? 1 : 0);
