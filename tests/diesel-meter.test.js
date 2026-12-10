// Diesel opening meter + number-only readings (Apps Script v9), run in Node with in-memory stand-ins:
//   node tests/diesel-meter.test.js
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
        setFontWeight() { return this; }, setBackground() { return this; }, setNote() { return this; },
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

const t = load();
t.props.KINAGIN_TOKEN = 'k';
const TOK = 'k';

// ---- numbers only (server side) ----
const clean = (v) => t.sandbox.cleanNumberText(v);
check('"123456" stays 123456, unchanged', clean('123456').value === 123456 && clean('123456').changed === false);
check('"123456 km" -> 123456, flagged as cleaned', clean('123456 km').value === 123456 && clean('123456 km').changed === true);
check('"4,521.5 hrs" -> 4521.5', clean('4,521.5 hrs').value === 4521.5 && clean('4,521.5 hrs').changed === true);
check('"hrs" -> blank', clean('hrs').value === '' && clean('hrs').changed === true);
check('blank stays blank, not "cleaned"', clean('').value === '' && clean('').changed === false && clean(null).value === '');
check('a real number passes through', clean(8).value === 8 && clean(8).changed === false);

// ---- Sheet: live-like Diesel & Petrol tab (column order as in the real Sheet, no Opening Check column yet) ----
const fuel = t.sheets['Diesel & Petrol'] = makeSheet('Diesel & Petrol');
const H = ['Timestamp', 'Date', 'Fuel Type', 'Equipment', 'Litres', 'Hours/Odo', 'Filled By', 'Notes', 'Vehicle', 'Opening Total', 'Closing Total', 'Signature', 'Filled From', 'Odometer (km)', 'Engine Hours', 'Meter Gap (L)'];
const H0 = H.length;
const hc = (n) => H.indexOf(n);
const mk = (o) => H.map((h) => (o[h] === undefined ? '' : o[h]));
fuel.rows = [H,
  mk({ Timestamp: '2026-11-26T06:39:00.527Z', Date: '2026-11-26', 'Fuel Type': 'Diesel', Notes: 'test', 'Opening Total': 12345, 'Closing Total': 12567, 'Filled From': 'Farm bowser' }),
  mk({ Timestamp: '2026-12-01T06:33:12.843Z', Date: '2026-12-01', 'Fuel Type': 'Diesel', 'Filled By': 'Jason Halo', 'Opening Total': 91370, 'Closing Total': 914374, 'Filled From': 'Farm bowser' }),
  mk({ Timestamp: '2026-12-01T08:04:45.914Z', Date: '2026-12-01', 'Fuel Type': 'Petrol', 'Opening Total': 70, 'Closing Total': 70, 'Filled From': 'Farm bowser' }),
  mk({ Timestamp: '2026-12-01T19:43:30.905Z', Date: '2026-12-02', 'Fuel Type': 'Diesel', 'Filled By': 'Asinate', 'Opening Total': 91437, 'Closing Total': 91462, 'Filled From': 'Farm bowser' }),
  // saved on the phone BEFORE the row above, but synced later: it sits lower in the Sheet
  mk({ Timestamp: '2026-11-30T03:29:58.303Z', Date: '2026-11-30', 'Fuel Type': 'Diesel', 'Filled By': 'Maurice', 'Opening Total': 90901, 'Closing Total': 90985, 'Filled From': 'Farm bowser' }),
  mk({ Timestamp: '2026-12-02T20:00:00.000Z', Date: '2026-12-03', 'Fuel Type': 'Diesel', 'Filled By': 'James', 'Opening Total': '', 'Closing Total': '', 'Filled From': 'Jerry can / drum' }),
  mk({ Timestamp: '2026-12-02T19:58:10.652Z', Date: '2026-12-03', 'Fuel Type': 'Diesel', 'Filled By': 'James', 'Opening Total': 92347, 'Closing Total': 92378, 'Filled From': 'Farm bowser' })
];

const bad = t.get({ action: 'lastmeter' });
check('lastmeter needs the sync key', bad.status === 'error' && bad.code === 'key', bad);
let lm = t.get({ action: 'lastmeter', token: TOK });
check('lastmeter: newest diesel bowser record by saved time (92378), skipping petrol / jerry can / test', lm.status === 'ok' && lm.version === 10 && lm.diesel.closing === 92378 && lm.diesel.suspect === false && lm.diesel.by === 'James' && lm.diesel.date === '2026-12-03', lm);
check('ping says lastMeter:true, version 10', t.get({ ping: '1' }).lastMeter === true && t.get({ ping: '1' }).version === 10);

// a newest record whose closing does not add up (914374 vs 91370) is flagged suspect, with the last good one
const badRow = fuel.rows[2]; badRow[hc('Timestamp')] = '2026-12-05T00:00:00.000Z';
lm = t.get({ action: 'lastmeter', token: TOK });
check('lastmeter: newest record does not add up -> suspect, lastGood = previous closing', lm.diesel.closing === 914374 && lm.diesel.suspect === true && lm.diesel.lastGood === 92378, lm);
badRow[hc('Timestamp')] = '2026-12-01T06:33:12.843Z';

// no diesel history at all
const empty = load(); empty.props.KINAGIN_TOKEN = 'k';
check('lastmeter with no fuel tab: closing null', empty.get({ action: 'lastmeter', token: 'k' }).diesel.closing === null);

// ---- saving fuel records ----
const base = { type: 'fuel', token: TOK, date: '2026-12-10', fuelType: 'Diesel', equipment: 'John Deere 3038R', fillSource: 'Farm bowser', litres: '20', operator: 'Jolly L', timestamp: '2026-12-10T01:00:00.000Z' };
const P = (o) => Object.assign({}, base, o);
let r = t.post(P({ id: 1, openingTotal: '92378', closingTotal: '92398', openingCheck: 'Auto from last closing' }));
check('phone check saved as sent; new Opening Check column added after the existing columns', r.status === 'ok' && fuel.rows[0].indexOf('Opening Check') >= H0 && fuel.rows[fuel.rows.length - 1][fuel.rows[0].indexOf('Opening Check')] === 'Auto from last closing', fuel.rows[0]);
const ruleFor = (m) => fuel.rules.filter((x) => x._r.formula.indexOf(m) !== -1);
check('orange highlight rule added for the Opening Check column', ruleFor('kinaginopeningcheck').length === 1 && /LEFT\(\$T2,4\)<>"Auto"/.test(ruleFor('kinaginopeningcheck')[0]._r.formula), fuel.rules.map((x) => x._r.formula));
check('orange highlight rule added for the Litres Split Check column (only when it says "doesn\'t match")', ruleFor('kinaginsplitcheck').length === 1 && /doesn't match/.test(ruleFor('kinaginsplitcheck')[0]._r.formula) && fuel.rules.length === 2, fuel.rules.map((x) => x._r.formula));
const checkCol = fuel.rows[0].indexOf('Opening Check');
const lastRow = () => fuel.rows[fuel.rows.length - 1];

// an older phone app sends no check: the Sheet works it out against the record before it
r = t.post(P({ id: 2, openingTotal: '92398', closingTotal: '92420', timestamp: '2026-12-10T02:00:00.000Z' }));
check('old phone app, opening = last closing -> "Checked by Sheet: Matches last closing"', lastRow()[checkCol] === 'Checked by Sheet: Matches last closing', lastRow()[checkCol]);
r = t.post(P({ id: 3, openingTotal: '92500', closingTotal: '92520', timestamp: '2026-12-10T03:00:00.000Z' }));
check('old phone app, opening differs -> "Manually changed (last closing was 92420)"', lastRow()[checkCol] === 'Checked by Sheet: Manually changed (last closing was 92420)', lastRow()[checkCol]);
r = t.post(P({ id: 4, openingTotal: '100', closingTotal: '120', timestamp: '2026-11-01T03:00:00.000Z' }));
check('record older than every diesel row -> No previous closing', lastRow()[checkCol] === 'Checked by Sheet: No previous closing', lastRow()[checkCol]);
r = t.post(P({ id: 5, openingTotal: '92520', closingTotal: '92540', fuelType: 'Petrol', timestamp: '2026-12-10T04:00:00.000Z' }));
check('petrol: no opening check', lastRow()[checkCol] === '', lastRow()[checkCol]);
r = t.post(P({ id: 6, fillSource: 'Jerry can / drum', openingTotal: '', closingTotal: '', timestamp: '2026-12-10T05:00:00.000Z' }));
check('jerry can: no opening check', lastRow()[checkCol] === '', lastRow()[checkCol]);
r = t.post(P({ id: 7, openingTotal: '92420', closingTotal: '92440', openingCheck: 'Manually changed (last closing was 92520)', timestamp: '2026-12-10T06:00:00.000Z' }));
check('a check sent by the phone is kept as it was written', lastRow()[checkCol] === 'Manually changed (last closing was 92520)');
check('highlight rules not duplicated by later records', fuel.rules.length === 2);

// ---- km / hours are numbers server-side ----
r = t.post(P({ id: 8, openingTotal: '92440', closingTotal: '92460', odometer: '123456 km', engineHours: '4,521.5 hrs', timestamp: '2026-12-10T07:00:00.000Z' }));
let row = lastRow();
check('odometer "123456 km" stored as the number 123456', row[hc('Odometer (km)')] === 123456, row[hc('Odometer (km)')]);
check('engine hours "4,521.5 hrs" stored as the number 4521.5', row[hc('Engine Hours')] === 4521.5, row[hc('Engine Hours')]);
check('Hours/Odo text rebuilt from the clean numbers', row[hc('Hours/Odo')] === '123456 km / 4521.5 h', row[hc('Hours/Odo')]);
check('a note says what was cleaned', /\[Reading cleaned: odometer "123456 km" stored as 123456; engineHours "4,521.5 hrs" stored as 4521.5\]/.test(row[hc('Notes')]), row[hc('Notes')]);
r = t.post(P({ id: 9, openingTotal: '92460', closingTotal: '92480', odometer: 'abc', engineHours: '', timestamp: '2026-12-10T08:00:00.000Z' }));
row = lastRow();
check('"abc" in odometer is stored blank', row[hc('Odometer (km)')] === '' && /odometer "abc" stored as blank/.test(row[hc('Notes')]), row);
r = t.post(P({ id: 10, openingTotal: '92480', closingTotal: '92500', odometer: '5000', engineHours: '12.5', notes: 'refuel', timestamp: '2026-12-10T09:00:00.000Z' }));
row = lastRow();
check('already-clean numbers: stored as numbers, Notes untouched', row[hc('Odometer (km)')] === 5000 && row[hc('Engine Hours')] === 12.5 && row[hc('Notes')] === 'refuel', row);

// service records
const svc = t.post({ type: 'service', token: TOK, id: 11, date: '2026-12-10', assetId: 'T1', assetName: 'Tractor 1', serviceType: 'General service', odometer: '', engineHours: '812 hrs', doneBy: 'Workshop' });
const svcSheet = t.sheets['Service Records'];
check('service record: engine hours "812 hrs" stored as 812', svc.status === 'ok' && svcSheet.rows[svcSheet.rows.length - 1][svcSheet.rows[0].indexOf('Engine Hours')] === 812, svcSheet && svcSheet.rows);

// ---- back-fill for older rows (each real diesel row against the one before it, saved-time order) ----
const filled = t.sandbox.backfillOpeningChecks();
const byTs = {};
fuel.rows.slice(1).forEach((x) => { byTs[x[hc('Timestamp')]] = x[checkCol]; });
check('backfill: filled the blank rows, left the earlier ones alone', filled === 4 && byTs['2026-12-10T01:00:00.000Z'] === 'Auto from last closing', [filled, byTs]);
check('backfill: the 26 Nov test row is skipped; 30 Nov is compared with the 1 Nov record (closing 120)', byTs['2026-11-30T03:29:58.303Z'] === 'Checked by Sheet: Manually changed (last closing was 120)', byTs['2026-11-30T03:29:58.303Z']);
check('backfill: the record saved after the 914374 typo is flagged as "looked wrong"', byTs['2026-12-01T19:43:30.905Z'] === 'Checked by Sheet: Last closing looked wrong (914374) - opening typed by hand', byTs['2026-12-01T19:43:30.905Z']);
check('backfill: 91437 -> 92347 gap is flagged as manually changed (91462 was the last closing)', byTs['2026-12-02T19:58:10.652Z'] === 'Checked by Sheet: Manually changed (last closing was 91462)', byTs['2026-12-02T19:58:10.652Z']);
check('backfill twice fills nothing more', t.sandbox.backfillOpeningChecks() === 0);

if (process.env.DBG) console.log(JSON.stringify(t.sandbox.readDieselBowserRows(fuel, 400).rows.slice(0,4)));

// ---- diesel trailer (version 10) ----
check('bowser meter sources: farm bowser and trailer fill', t.sandbox.bowserMeterSource('Farm bowser') && t.sandbox.bowserMeterSource('Diesel trailer – fill the trailer from the bowser') && !t.sandbox.bowserMeterSource('From the diesel trailer (into a machine)') && !t.sandbox.bowserMeterSource('Service station'));
const hdr0 = fuel.rows[0];
r = t.post({ type: 'fuel', id: 20, token: TOK, date: '2026-12-11', fuelType: 'Diesel', equipment: 'John Deere 6110M', assetId: 'T5', fillSource: 'Diesel trailer – fill the trailer from the bowser',
  openingTotal: '92500', closingTotal: '92800', litres: '300', engineHours: '2450', operator: 'Ken', timestamp: '2026-12-11T01:00:00.000Z',
  dieselTrailer: '2000l Diesel Trailer (OM30) – trailer filled from the bowser', destinationMachine: 'John Deere 6110M', destinationAssetId: 'T5', machineMeter: 'hours', openingCheck: 'Auto from last closing' });
let h2 = fuel.rows[0];
const col2 = (n) => h2.indexOf(n);
let lr = fuel.rows[fuel.rows.length - 1];
check('trailer fill saved with Diesel Trailer / Destination Machine / Destination Asset ID / Machine Meter columns at the end', r.status === 'ok' && col2('Diesel Trailer') > col2('Opening Check') && /trailer filled from the bowser/.test(lr[col2('Diesel Trailer')]) && lr[col2('Destination Machine')] === 'John Deere 6110M' && lr[col2('Destination Asset ID')] === 'T5' && lr[col2('Machine Meter')] === 'hours', [h2.slice(-12), lr.slice(-12)]);
lm = t.get({ action: 'lastmeter', token: TOK });
check('a trailer fill from the bowser counts as the last diesel closing (92800)', lm.diesel.closing === 92800, lm.diesel);
r = t.post({ type: 'fuel', id: 21, token: TOK, date: '2026-12-11', fuelType: 'Diesel', equipment: 'Iseki TG6490', assetId: 'T7', fillSource: 'From the diesel trailer (into a machine)',
  litres: '40', engineHours: '4691', operator: 'Ken', timestamp: '2026-12-11T02:00:00.000Z',
  dieselTrailer: '2000l Diesel Trailer (OM30) – diesel from the trailer into the machine', destinationMachine: 'Iseki TG6490', destinationAssetId: 'T7', machineMeter: 'No meter installed' });
lm = t.get({ action: 'lastmeter', token: TOK });
check('diesel delivered FROM the trailer does not change the last bowser closing (still 92800)', lm.diesel.closing === 92800, lm.diesel);
r = t.post({ type: 'fuel', id: 22, token: TOK, date: '2026-12-11', fuelType: 'Diesel', equipment: 'Grader 2153', fillSource: 'Farm bowser', openingTotal: '92800', closingTotal: '92850', litres: '50', timestamp: '2026-12-11T03:00:00.000Z' });
lr = fuel.rows[fuel.rows.length - 1];
check('old phone app after a trailer fill: opening 92800 checked against the trailer fill closing -> Matches', lr[col2('Opening Check')] === 'Checked by Sheet: Matches last closing', lr[col2('Opening Check')]);

// ---- trailer fill into several machines (litres split + Destination Machines) ----
r = t.post({ type: 'fuel', id: 23, token: TOK, date: '2026-12-11', fuelType: 'Diesel', equipment: 'John Deere 6110M', assetId: 'T5', fillSource: 'Diesel trailer – fill the trailer from the bowser',
  openingTotal: '92850', closingTotal: '93150', litres: '300', engineHours: '2460', operator: 'Ken', timestamp: '2026-12-11T04:00:00.000Z', openingCheck: 'Auto from last closing',
  dieselTrailer: '2000l Diesel Trailer (OM30) – trailer filled from the bowser', destinationMachine: 'John Deere 6110M; EX1 Sumitomo', destinationAssetId: 'T5; EX1', machineMeter: 'hours; No meter installed',
  destinations: [{ assetId: 'T5', name: 'John Deere 6110M', litres: '120', reading: '2460', unit: 'h' }, { assetId: 'EX1', name: 'Sumitomo', litres: 80, reading: null, unit: 'h' }] });
h2 = fuel.rows[0]; lr = fuel.rows[fuel.rows.length - 1];
check('two machines, 200 L of 300 L: saved (status ok)', r.status === 'ok', r);
check('  Destination Machines written by the Sheet: "T5 John Deere 6110M – 120 L – 2460 h; EX1 Sumitomo – 80 L – No meter installed"', lr[col2('Destination Machines')] === 'T5 John Deere 6110M \u2013 120 L \u2013 2460 h; EX1 Sumitomo \u2013 80 L \u2013 No meter installed', lr[col2('Destination Machines')]);
check('  Litres Split Check flagged: machines 200 L, bowser fill 300 L (-100 L)', lr[col2('Litres Split Check')] === "Litres split doesn't match fill: machines 200 L, bowser fill 300 L (-100 L)", lr[col2('Litres Split Check')]);
check('  Destination Machine / Asset ID / Machine Meter hold both machines; Vehicle + Asset ID are the first', lr[col2('Destination Asset ID')] === 'T5; EX1' && lr[col2('Machine Meter')] === 'hours; No meter installed' && lr[col2('Asset ID')] === 'T5', lr.slice(-8));
check('  the new columns come after the four trailer columns', col2('Destination Machines') > col2('Machine Meter') && col2('Litres Split Check') > col2('Destination Machines'));
r = t.post({ type: 'fuel', id: 24, token: TOK, date: '2026-12-11', fuelType: 'Diesel', equipment: 'John Deere 6110M', assetId: 'T5', fillSource: 'Diesel trailer – fill the trailer from the bowser',
  openingTotal: '93150', closingTotal: '93250', litres: '100', engineHours: '2470', operator: 'Ken', timestamp: '2026-12-11T05:00:00.000Z', openingCheck: 'Auto from last closing',
  destinations: [{ assetId: 'T5', name: 'John Deere 6110M', litres: 100, reading: 2470, unit: 'h' }] });
lr = fuel.rows[fuel.rows.length - 1];
check('litres split that adds up: "Litres split matches fill (100 L)"', lr[col2('Litres Split Check')] === 'Litres split matches fill (100 L)', lr[col2('Litres Split Check')]);
r = t.post({ type: 'fuel', id: 25, token: TOK, date: '2026-12-11', fuelType: 'Diesel', equipment: 'Iseki TG6490', assetId: 'T7', fillSource: 'From the diesel trailer (into a machine)', litres: '40', engineHours: '4700',
  operator: 'Ken', timestamp: '2026-12-11T06:00:00.000Z', destinations: [{ assetId: 'T7', name: 'Iseki TG6490', litres: 40, reading: 4700, unit: 'h' }] });
lr = fuel.rows[fuel.rows.length - 1];
check('from the trailer into one machine: Destination Machines text, no split check', lr[col2('Destination Machines')] === 'T7 Iseki TG6490 \u2013 40 L \u2013 4700 h' && lr[col2('Litres Split Check')] === '', [lr[col2('Destination Machines')], lr[col2('Litres Split Check')]]);

console.log(failures ? failures + ' FAILURE(S)' : 'ALL PASS');
process.exit(failures ? 1 : 0);
