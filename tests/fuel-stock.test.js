// Petrol meter + fuel tank stock (Apps Script v11), run in Node with in-memory stand-ins:
//   node tests/fuel-stock.test.js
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
    name, rows: [], rules: [], maxRows: 1000,
    getName() { return name; },
    getLastRow() { return this.rows.length; },
    getLastColumn() { return this.rows.reduce((m, r) => Math.max(m, r.length), 0); },
    getMaxRows() { return this.maxRows; },
    appendRow(r) { this.rows.push(r.slice()); },
    setFrozenRows() {}, setFrozenColumns() {},
    getConditionalFormatRules() { return this.rules.slice(); },
    setConditionalFormatRules(r) { this.rules = r.slice(); },
    getDataRange() { const w = s.getLastColumn(); return { getValues: () => s.rows.map((r) => Array.from({ length: w }, (_, j) => (r[j] === undefined ? '' : r[j]))) }; },
    getRange(a, b, c, d) {
      if (typeof a === 'string') return { setNumberFormat() { return this; }, setFontWeight() { return this; } };
      const r0 = a - 1, c0 = b - 1, nr = c || 1, nc = d || 1;
      const range = {
        getRow: () => a, getColumn: () => b, getLastRow: () => a + nr - 1, getLastColumn: () => b + nc - 1, getNumRows: () => nr, getNumColumns: () => nc,
        getSheet: () => s,
        getValues() { return Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => { const v = (s.rows[r0 + i] || [])[c0 + j]; return v === undefined ? '' : v; })); },
        getValue() { const v = (s.rows[r0] || [])[c0]; return v === undefined ? '' : v; },
        setValues(vals) { vals.forEach((row, i) => row.forEach((v, j) => { s.rows[r0 + i] = s.rows[r0 + i] || []; s.rows[r0 + i][c0 + j] = v; })); return this; },
        setValue(v) { s.rows[r0] = s.rows[r0] || []; s.rows[r0][c0] = v; return this; },
        setFontWeight() { return this; }, setBackground() { return this; }, setNote() { return this; }, setNumberFormat() { return this; },
        clearContent() { for (let i = 0; i < nr; i++) for (let j = 0; j < nc; j++) { if (s.rows[r0 + i]) s.rows[r0 + i][c0 + j] = ''; } return this; },
        createTextFinder() { const f = { matchCase: () => f, matchEntireCell: () => f, findNext: () => null }; return f; },
        _range: { col: b }
      };
      return range;
    }
  };
  return s;
}

function load() {
  const sheets = {}; const props = {};
  const ss = { getSheetByName: (n) => sheets[n] || null, insertSheet: (n) => (sheets[n] = makeSheet(n)) };
  const ruleBuilder = () => {
    const r = { formula: '', bg: '', ranges: [] };
    const b = {
      whenFormulaSatisfied(f) { r.formula = f; return b; }, setBackground(c) { r.bg = c; return b; }, setFontColor() { return b; }, setBold() { return b; },
      setRanges(x) { r.ranges = x; return b; },
      build() { return { getBooleanCondition: () => ({ getCriteriaValues: () => [r.formula] }), _r: r }; }
    };
    return b;
  };
  const sandbox = {
    SpreadsheetApp: { getActiveSpreadsheet: () => ss, newConditionalFormatRule: ruleBuilder },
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


// ---------------- Fuel Stock (Apps Script v11) ----------------
const t = load();
t.props.KINAGIN_TOKEN = 'k';
const TOK = 'k';
const S = t.sandbox;
const fuel = t.sheets['Diesel & Petrol'] = makeSheet('Diesel & Petrol');
const H = ['Timestamp', 'Date', 'Fuel Type', 'Vehicle', 'Opening Total', 'Closing Total', 'Litres', 'Hours/Odo', 'Filled By', 'Notes', 'Signature', 'Filled From', 'Odometer (km)', 'Engine Hours', 'Meter Gap (L)'];
const mk = (o) => H.map((h) => (o[h] === undefined ? '' : o[h]));
fuel.rows = [H,
  mk({ Timestamp: '2026-12-01T08:04:45.914Z', Date: '2026-12-01', 'Fuel Type': 'Petrol', 'Opening Total': 70, 'Closing Total': 70, Litres: 5, 'Filled From': 'Farm bowser' }),
  mk({ Timestamp: '2026-12-10T01:00:00.000Z', Date: '2026-12-10', 'Fuel Type': 'Diesel', 'Opening Total': 93700, 'Closing Total': 93738, Litres: 38, 'Filled From': 'Farm bowser' })
];

// ---- before the Fuel Stock tab exists ----
let lm = t.get({ action: 'lastmeter', token: TOK });
check('v11 lastmeter: petrol starts at the default meter reading 11 (old 1 Dec petrol row ignored)', lm.version === 13 && lm.petrol.closing === 11 && lm.petrol.fromStart === true && lm.petrol.date === '2026-12-14', lm.petrol);
check('  diesel unchanged (93738), stock null before setup', lm.diesel.closing === 93738 && !lm.diesel.fromStart && lm.stock === null, lm);
check('  meterStart sent to the phone', lm.meterStart.petrol.reading === 11 && lm.meterStart.petrol.date === '2026-12-14' && lm.meterStart.diesel.reading === null, lm.meterStart);
const ping = t.get({ ping: '1' });
check('ping: version 13, petrolMeter + fuelStock', ping.version === 13 && ping.petrolMeter === true && ping.fuelStock === true && ping.lastMeter === true, ping);

// ---- set up ----
const res = S.setupFuelStock(t.ss);
const fs_ = t.sheets['Fuel Stock'];
const fh = fs_.rows[0];
const fc = (n) => fh.indexOf(n);
const tankRow = (name) => fs_.rows.find((r) => r && r[0] === name);
check('Fuel Stock tab created with headings', res.created && fc('Tank') === 0 && fc('Litres Left') > fc('Starting Meter Reading') && fc('Level Check') !== -1, fh);
check('three tank rows seeded at 14/12/2026 15:20: diesel 8000, petrol 350 (meter 11), trailer 0 L (capacity 2000)',
  tankRow('Diesel tank')[fc('Starting Litres')] === 8000 && tankRow('Petrol tank')[fc('Starting Litres')] === 350 && tankRow('Petrol tank')[fc('Starting Meter Reading')] === 11 &&
  tankRow('Diesel trailer (OM30)')[fc('Tank Capacity (L)')] === 2000 && tankRow('Diesel trailer (OM30)')[fc('Starting Litres')] === 0 && fs_.rows.slice(1, 4).every((x) => x[fc('Start Date')] === '2026-12-14 15:20'), fs_.rows.slice(0, 4));
check('litres left right after setup: diesel 8000, petrol 350', tankRow('Diesel tank')[fc('Litres Left')] === 8000 && tankRow('Petrol tank')[fc('Litres Left')] === 350, fs_.rows.slice(1, 4));
check('trailer starts at 0 L (owner): Litres Left 0, OK', tankRow('Diesel trailer (OM30)')[fc('Litres Left')] === 0 && tankRow('Diesel trailer (OM30)')[fc('Level Check')] === 'OK', tankRow('Diesel trailer (OM30)'));
check('Fuel Deliveries & Dips tab created', !!t.sheets['Fuel Deliveries & Dips'] && t.sheets['Fuel Deliveries & Dips'].rows[0].indexOf('Variance (L)') !== -1);
check('orange rules for Level Check and Last Dip', fs_.rules.filter((x) => x._r.formula.indexOf('kinaginfuelstock') !== -1).length === 2, fs_.rules.map((x) => x._r.formula));
check('setting up again adds no rows and keeps typed values', (() => { tankRow('Diesel tank')[fc('Low Level Warning (L)')] = 1500; const r2 = S.setupFuelStock(t.ss); return r2.added === 0 && !r2.created && tankRow('Diesel tank')[fc('Low Level Warning (L)')] === 1500; })());
tankRow('Diesel tank')[fc('Low Level Warning (L)')] = 1000;

// ---- petrol meter: its own opening check ----
const base = { type: 'fuel', token: TOK, equipment: 'Mower', operator: 'Ken', fillSource: 'Farm bowser' };
const P = (o) => t.post(Object.assign({}, base, o));
const last = () => fuel.rows[fuel.rows.length - 1];
const fcol = (n) => fuel.rows[0].indexOf(n);
// Owner: the starting figures were read at 3:20 pm on 14 Dec 2026, after earlier fill-ups that day.
P({ id: 90, fuelType: 'Petrol', date: '2026-12-14', openingTotal: '2', closingTotal: '7', litres: '5', timestamp: '2026-12-14T05:00:00.000Z' });
check('petrol at 3:00 pm 14 Dec (before the 15:20 start): no opening check, not the last closing', last()[fcol('Opening Check')] === '' && t.get({ action: 'lastmeter', token: TOK }).petrol.closing === 11, last()[fcol('Opening Check')]);
check('default meter start is 14/12/2026 15:20', JSON.stringify(t.get({ action: 'lastmeter', token: TOK }).meterStart.petrol) === JSON.stringify({ date: '2026-12-14', time: '15:20', ms: Date.parse('2026-12-14T15:20:00+10:00'), reading: 11 }), t.get({ action: 'lastmeter', token: TOK }).meterStart.petrol);
P({ id: 1, fuelType: 'Petrol', date: '2026-12-14', openingTotal: '11', closingTotal: '31', litres: '20', timestamp: '2026-12-14T05:30:00.000Z' });
check('first petrol record, opening 11, old phone app -> "Checked by Sheet: Matches starting meter reading"', last()[fcol('Opening Check')] === 'Checked by Sheet: Matches starting meter reading', last()[fcol('Opening Check')]);
lm = t.get({ action: 'lastmeter', token: TOK });
check('petrol last closing now 31 (not the starting reading); diesel still 93738', lm.petrol.closing === 31 && !lm.petrol.fromStart && lm.diesel.closing === 93738, [lm.petrol, lm.diesel]);
P({ id: 2, fuelType: 'Petrol', date: '2026-12-14', openingTotal: '35', closingTotal: '39', litres: '4', timestamp: '2026-12-14T06:00:00.000Z' });
check('petrol opening 35 after closing 31 -> Manually changed (last closing was 31)', last()[fcol('Opening Check')] === 'Checked by Sheet: Manually changed (last closing was 31)', last()[fcol('Opening Check')]);
P({ id: 3, fuelType: 'Diesel', date: '2026-12-14', openingTotal: '93738', closingTotal: '93838', litres: '100', timestamp: '2026-12-14T06:30:00.000Z' });
check('diesel checked against diesel only (93738 matches), not the petrol closing', last()[fcol('Opening Check')] === 'Checked by Sheet: Matches last closing', last()[fcol('Opening Check')]);
P({ id: 4, fuelType: 'Petrol', date: '2026-12-13', openingTotal: '5', closingTotal: '9', litres: '4', timestamp: '2026-12-13T06:00:00.000Z' });
check('petrol dated before the meter start date: no opening check', last()[fcol('Opening Check')] === '', last()[fcol('Opening Check')]);
const phoneCheck = P({ id: 5, fuelType: 'Petrol', date: '2026-12-15', openingTotal: '39', closingTotal: '49', litres: '10', openingCheck: 'Auto from last closing', timestamp: '2026-12-15T00:00:00.000Z' });
check('a petrol check sent by the phone is kept', phoneCheck.status === 'ok' && last()[fcol('Opening Check')] === 'Auto from last closing');

// ---- stock: diesel trailer, jerry can, petrol ----
const T = (o) => t.post(Object.assign({ type: 'fuel', token: TOK, operator: 'Ken', fuelType: 'Diesel', date: '2026-12-15' }, o));
T({ id: 10, equipment: 'John Deere 6110M', assetId: 'T5', fillSource: 'Diesel trailer – fill the trailer from the bowser', openingTotal: '93838', closingTotal: '94138', litres: '300', timestamp: '2026-12-15T01:00:00.000Z',
  destinations: [{ assetId: 'T5', name: 'John Deere 6110M', litres: '200', reading: '2460', unit: 'h' }, { assetId: 'EX1', name: 'Sumitomo', litres: 80, reading: null, unit: 'h' }] });
T({ id: 11, equipment: 'Iseki TG6490', assetId: 'T7', fillSource: 'From the diesel trailer (into a machine)', litres: '40', engineHours: '4700', timestamp: '2026-12-15T02:00:00.000Z' });
T({ id: 12, equipment: 'Chainsaw', fillSource: 'Jerry can / drum', litres: '10', timestamp: '2026-12-15T03:00:00.000Z' });
T({ id: 13, equipment: 'Grader', fillSource: 'Farm bowser', openingTotal: '94138', closingTotal: '94188', litres: '50', notes: 'test entry', timestamp: '2026-12-15T04:00:00.000Z' });
const st = S.computeFuelStock(t.ss, '2026-12-15');
const tk = (role) => st.tanks.find((x) => x.role === role);
check('diesel tank = 8000 - 100 (bowser) - 300 (trailer fill, once) = 7600; trailer-out, jerry can and "test" rows not counted', tk('diesel').balance === 7600 && tk('diesel').used === 400, tk('diesel'));
check('petrol tank = 350 - 20 - 4 - 10 = 316 (13 Dec and 14 Dec 3:00 pm records are before the 15:20 start)', tk('petrol').balance === 316 && tk('petrol').used === 34, tk('petrol'));
check('trailer: 0 + 300 in, -280 to the listed machines, -40 trailer-out = -20, flagged below zero', tk('trailer').balance === -20 && tk('trailer').haveStart && /^Below zero/.test(tk('trailer').check), tk('trailer'));
check('Fuel Stock tab recalculated after each record (diesel 7600)', tankRow('Diesel tank')[fc('Litres Left')] === 7600 && tankRow('Petrol tank')[fc('Litres Left')] === 316, [tankRow('Diesel tank'), tankRow('Petrol tank')]);

// ---- deliveries and dips ----
// Version 13: deliveries / dips are a locked admin form, so they carry an admin's name + PIN hash.
const usersFs = t.sandbox.ensureUsersSheet(t.ss);
usersFs.rows.push(['Name', 'PIN', 'Role', 'Active']);
usersFs.rows.push(['Chris Coetzee', '1357', 'admin', 'Y']);
usersFs.rows.push(['Ken Liang', '2468', 'worker', 'Y']);
const saltFs = t.get({ action: 'users', token: TOK }).salt;
const adminAuth = { authName: 'Chris Coetzee', authHash: t.sandbox.hashPin(saltFs, 'Chris Coetzee', '1357') };
const M = (o) => t.post(Object.assign({ type: 'fuelstock', token: TOK, operator: 'Chris Coetzee', date: '2026-12-16' }, adminAuth, o));
const rowsBefore = () => (t.sheets['Fuel Deliveries & Dips'] ? t.sheets['Fuel Deliveries & Dips'].rows.length : 0);
let nBefore = rowsBefore();
let refused = t.post({ type: 'fuelstock', token: TOK, id: 900, entryType: 'Delivery', fuelType: 'Diesel', tank: 'Diesel tank', litres: '1000', date: '2026-12-16' });
check('v13: delivery with no PIN (older app from the Diesel & Petrol form) refused', refused.status === 'error' && refused.code === 'auth' && rowsBefore() === nBefore, refused);
refused = t.post({ type: 'fuelstock', token: TOK, id: 901, entryType: 'Stock-take', fuelType: 'Diesel', tank: 'Diesel tank', litres: '1000', date: '2026-12-16', authName: 'Ken Liang', authHash: t.sandbox.hashPin(saltFs, 'Ken Liang', '2468') });
check('v13: dip from a worker PIN refused', refused.status === 'error' && refused.code === 'auth' && /worker/.test(refused.message) && rowsBefore() === nBefore, refused);
refused = t.post({ type: 'fuelstock', token: TOK, id: 902, entryType: 'Delivery', fuelType: 'Diesel', tank: 'Diesel tank', litres: '1000', date: '2026-12-16', authName: 'Chris Coetzee', authHash: 'wrong' });
check('v13: wrong admin PIN hash refused', refused.status === 'error' && refused.code === 'auth' && rowsBefore() === nBefore, refused);
let r = M({ id: 20, entryType: 'Delivery', fuelType: 'Diesel', tank: 'Diesel tank', litres: '2,000 L', supplier: 'Puma', docket: 'D123', timestamp: '2026-12-16T00:00:00.000Z' });
const mv = t.sheets['Fuel Deliveries & Dips'];
const mc = (n) => mv.rows[0].indexOf(n);
const mlast = () => mv.rows[mv.rows.length - 1];
check('delivery saved on its own tab, litres cleaned to 2000', r.status === 'ok' && r.sheet === 'Fuel Deliveries & Dips' && mlast()[mc('Litres')] === 2000 && mlast()[mc('Supplier')] === 'Puma' && mlast()[mc('Entry Type')] === 'Delivery', [r, mlast()]);
check('  delivery: book before 7600, after 9600, "Delivery added"', mlast()[mc('Book Balance Before (L)')] === 7600 && mlast()[mc('Balance After (L)')] === 9600 && mlast()[mc('Stock Check')] === 'Delivery added', mlast());
check('  Fuel Stock: diesel 9600, last delivery text', tankRow('Diesel tank')[fc('Litres Left')] === 9600 && /2,000 L from Puma \(docket D123\)/.test(tankRow('Diesel tank')[fc('Last Delivery')]), tankRow('Diesel tank'));
check('  a delivery does not show as fuel used in the Diesel & Petrol tab', fuel.rows.every((x) => x[fcol('Litres')] !== 2000));
r = M({ id: 21, entryType: 'Stock-take', fuelType: 'Diesel', tank: 'Diesel tank', litres: '9550', dipMethod: 'Dip stick', timestamp: '2026-12-16T01:00:00.000Z' });
check('dip 9550 vs book 9600: variance -50, "Dip 50 L SHORT of the meters", balance reset to 9550', mlast()[mc('Variance (L)')] === -50 && mlast()[mc('Stock Check')] === 'Dip 50 L SHORT of the meters' && tankRow('Diesel tank')[fc('Litres Left')] === 9550, mlast());
check('  Last Dip column says SHORT (orange rule)', /dip 9,550 L vs meters 9,600 L - Dip 50 L SHORT/.test(tankRow('Diesel tank')[fc('Last Dip / Stock-take')]), tankRow('Diesel tank')[fc('Last Dip / Stock-take')]);
M({ id: 22, entryType: 'Stock-take', fuelType: 'Diesel', tank: 'Diesel trailer (OM30)', litres: '150', timestamp: '2026-12-16T02:00:00.000Z' });
check('trailer dip resets the balance to 150 (OK) and flags the 170 L difference from the meters', tankRow('Diesel trailer (OM30)')[fc('Litres Left')] === 150 && tankRow('Diesel trailer (OM30)')[fc('Level Check')] === 'OK' && mlast()[mc('Variance (L)')] === 170 && /170 L OVER/.test(mlast()[mc('Stock Check')]), [tankRow('Diesel trailer (OM30)'), mlast()]);
M({ id: 23, entryType: 'Stock-take', fuelType: 'Petrol', tank: 'Petrol tank', litres: '310', timestamp: '2026-12-16T03:00:00.000Z' });
check('petrol dip 310 vs 316 within 20 L -> matches', mlast()[mc('Stock Check')] === 'Matches the meters (within 20 L)' && mlast()[mc('Variance (L)')] === -6, mlast());
M({ id: 24, entryType: 'Delivery', fuelType: 'Diesel', tank: 'Diesel tank', litres: '500', date: '2026-12-10', timestamp: '2026-12-10T03:00:00.000Z' });
check('a delivery dated before the start date is listed but not counted', /Before the Fuel Stock start date/.test(mlast()[mc('Stock Check')]) && tankRow('Diesel tank')[fc('Litres Left')] === 9550, mlast());

// ---- level checks ----
tankRow('Diesel tank')[fc('Low Level Warning (L)')] = 10000;
tankRow('Petrol tank')[fc('Tank Capacity (L)')] = 300;
S.onEdit({ range: fs_.getRange(2, fc('Low Level Warning (L)') + 1), source: t.ss });
check('editing the Fuel Stock tab recalculates: diesel LOW', /^LOW - 9,550 L left \(warning at 10,000 L\)/.test(tankRow('Diesel tank')[fc('Level Check')]), tankRow('Diesel tank')[fc('Level Check')]);
check('petrol over capacity flagged', /^More than the tank holds/.test(tankRow('Petrol tank')[fc('Level Check')]), tankRow('Petrol tank')[fc('Level Check')]);
tankRow('Diesel tank')[fc('Low Level Warning (L)')] = 1000;
tankRow('Petrol tank')[fc('Tank Capacity (L)')] = '';
S.recalcFuelStock(t.ss);

// ---- usage windows ----
const st2 = S.computeFuelStock(t.ss, '2026-12-20');
check('used last 7 days / this month (to 20 Dec, all records incl. the 3:00 pm one): diesel 400 / 438, petrol 39 / 48', tk.call(null, 'diesel') && st2.tanks.find((x) => x.role === 'diesel').week === 400 && st2.tanks.find((x) => x.role === 'diesel').month === 438 && st2.tanks.find((x) => x.role === 'petrol').week === 39 && st2.tanks.find((x) => x.role === 'petrol').month === 48, st2.tanks.map((x) => [x.role, x.week, x.month]));

// ---- start date with a time of day ----
tankRow('Diesel tank')[fc('Start Date')] = '2026-12-14 15:00';
S.recalcFuelStock(t.ss);
check('Start Date "2026-12-14 15:00": the 14 Dec 4:30 pm diesel fill (06:30Z) still counts -> 9550 unchanged after the dip', tankRow('Diesel tank')[fc('Litres Left')] === 9550);
const st3 = S.computeFuelStock(t.ss, '2026-12-16');
tankRow('Diesel tank')[fc('Start Date')] = '2026-12-14 17:00';
const st4 = S.computeFuelStock(t.ss, '2026-12-16');
check('  with 5 pm the 4:30 pm fill is before the start and not counted (+100 L used less)', st4.tanks[0].used === st3.tanks[0].used - 100, [st3.tanks[0].used, st4.tanks[0].used]);
check('stockStart parses times', S.stockStart('14/12/2026 3:00 pm').ms === Date.parse('2026-12-14T15:00:00+10:00') && S.stockStart('2026-12-14').ms === null);
tankRow('Diesel tank')[fc('Start Date')] = '2026-12-14';
S.recalcFuelStock(t.ss);

// ---- phone data and report ----
lm = t.get({ action: 'lastmeter', token: TOK });
check('lastmeter returns tank levels', lm.stock && lm.stock.tanks.length === 3 && lm.stock.tanks.find((x) => x.role === 'diesel').litres === 9550 && lm.stock.tanks.find((x) => x.role === 'trailer').litres === 150, lm.stock);
const repStart = fs_.rows.findIndex((x = []) => /^Recent deliveries/.test(String(x[0])));
check('report under the tank table: recent deliveries/dips, newest first', repStart === 5 && fs_.rows[repStart + 2][2] !== '' && fs_.rows.some((x = []) => x[0] === "2026-12"), fs_.rows.slice(4, 14));
check('report lists the dip variance', fs_.rows.slice(repStart).some((x = []) => x[7] === -50), fs_.rows.slice(repStart, repStart + 9));
const mi = fs_.rows.findIndex((x = []) => /^Litres pumped out per month/.test(String(x[0])));
check('monthly usage row for 2026-12 (diesel 438, petrol 48, trailer 320)', mi > 0 && JSON.stringify(fs_.rows.find((x = []) => x[0] === "2026-12").slice(1, 4)) === JSON.stringify([438, 48, 320]), fs_.rows.find((x = []) => x[0] === "2026-12"));
check('a recalc does not grow the sheet', (() => { const n = fs_.rows.filter((x) => x && x.some((c) => c !== '')).length; S.recalcFuelStock(t.ss); return fs_.rows.filter((x) => x && x.some((c) => c !== '')).length === n; })());

// ---- starting meter reading on the tab overrides the default ----
tankRow('Petrol tank')[fc('Starting Meter Reading')] = 100;
tankRow('Petrol tank')[fc('Start Date')] = '2026-12-20';
lm = t.get({ action: 'lastmeter', token: TOK });
check('a new starting meter reading (100 on 20 Dec) is used until a petrol record after it', lm.petrol.closing === 100 && lm.petrol.fromStart && lm.meterStart.petrol.reading === 100, lm.petrol);

// ---- backfill also fills petrol ----
tankRow('Petrol tank')[fc('Starting Meter Reading')] = 11;
tankRow('Petrol tank')[fc('Start Date')] = '2026-12-14 15:20';
fuel.rows.forEach((x, i) => { if (i && x[fcol('Fuel Type')] === 'Petrol') x[fcol('Opening Check')] = ''; });
S.backfillOpeningChecks();
const pc = fuel.rows.filter((x, i) => i && x[fcol('Fuel Type')] === 'Petrol').map((x) => [x[fcol('Date')], x[fcol('Opening Check')]]);
check('backfill: petrol rows from 14 Dec 15:20 checked against 11 then each other; earlier petrol rows (incl. 3:00 pm 14 Dec) left blank', JSON.stringify(pc) === JSON.stringify([['2026-12-01', ''], ['2026-12-14', ''], ['2026-12-14', 'Checked by Sheet: Matches starting meter reading'], ['2026-12-14', 'Checked by Sheet: Manually changed (last closing was 31)'], ['2026-12-13', ''], ['2026-12-15', 'Checked by Sheet: Matches last closing']]), pc);

console.log(failures ? failures + ' FAILED' : 'ALL PASS');
process.exit(failures ? 1 : 0);
