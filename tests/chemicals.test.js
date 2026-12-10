// Spray product list: Apps Script Chemicals tab + the built-in fallback in index.html.
// No packages needed:  node tests/chemicals.test.js
const vm = require('vm');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

let failures = 0;
function check(name, ok, extra) {
  console.log((ok ? 'PASS ' : 'FAIL ') + name + (ok ? '' : '  <-- ' + (extra === undefined ? '' : JSON.stringify(extra).slice(0, 500))));
  if (!ok) failures++;
}
function makeSheet() {
  return {
    rows: [], formats: {},
    getLastRow() { return this.rows.length; },
    getLastColumn() { return this.rows.reduce((m, r) => Math.max(m, r.length), 0); },
    appendRow(r) { this.rows.push(r.slice()); },
    setFrozenRows() {},
    getDataRange() { const s = this; const w = s.getLastColumn(); return { getValues: () => s.rows.map((r) => Array.from({ length: w }, (_, j) => (r[j] === undefined ? '' : r[j]))) }; },
    getRange(a, b, c, d) {
      const s = this;
      if (typeof a === 'string') return { setNumberFormat(f) { s.formats[a] = f; return this; }, setFontWeight() { return this; } };
      const r0 = a - 1, c0 = b - 1, nr = c || 1, nc = d || 1;
      return {
        getValues() { return Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => { const v = (s.rows[r0 + i] || [])[c0 + j]; return v === undefined ? '' : v; })); },
        setValues(vals) { vals.forEach((row, i) => row.forEach((v, j) => { s.rows[r0 + i] = s.rows[r0 + i] || []; s.rows[r0 + i][c0 + j] = v; })); return this; },
        setFontWeight() { return this; }
      };
    }
  };
}
function load() {
  const sheets = {}; const props = {};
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
      formatDate: () => '2026-12-09'
    },
    Session: { getScriptTimeZone: () => 'Australia/Brisbane' }
  };
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'GoogleAppsScript.js'), 'utf8'), sandbox);
  const post = (o) => JSON.parse(sandbox.doPost({ postData: { contents: JSON.stringify(o) } }).text);
  const get = (p) => JSON.parse(sandbox.doGet({ parameter: p }).text);
  return { sandbox, sheets, props, post, get };
}

const t = load();
t.props.KINAGIN_TOKEN = 'secret-1';
check('script version 10', t.sandbox.SCRIPT_VERSION === 10);
check('ping reports chemicals:true', t.get({ ping: '1' }).chemicals === true);
check('chemicals need the sync key', t.get({ action: 'chemicals' }).status === 'error');
let r = t.get({ action: 'chemicals', token: 'secret-1' });
check('chemicals served with the key', r.status === 'ok' && r.chemicals.length === 15, r.status);
check('Chemicals tab created and seeded', t.sheets['Chemicals'] && t.sheets['Chemicals'].rows.length === 16 && t.sheets['Chemicals'].rows[0][0] === 'Product');
check('Group column kept as text', t.sheets['Chemicals'].formats['C:C'] === '@');

// The seeded list = the owner's table
const byName = {}; r.chemicals.forEach((c) => { byName[c.product] = c; });
const nordox = byName['Nordox'];
const copper = byName['Copper hydroxide'];
check('Copper hydroxide row = same group/targets/rate/WHP as Nordox', copper && copper.active === 'Copper hydroxide' && copper.group === 'M1' && copper.rateMin === 105 && copper.rateMax === 130 && copper.rateUnit === 'g/100 L' && copper.whpAll === 1 && copper.targets.join('|') === 'Anthracnose|Husk spot', copper);
check('Nordox row', nordox.active === 'Cuprous oxide' && nordox.group === 'M1' && nordox.type === 'Fungicide' && nordox.rateMin === 105 && nordox.rateMax === 130 && nordox.rateUnit === 'g/100 L' && nordox.whpAll === 1 && nordox.targets.join('|') === 'Anthracnose|Husk spot', nordox);
const trivor = byName['Trivor'];
check('Trivor WHP by crop (Avo 28, Mac 14)', trivor.whpAvo === 28 && trivor.whpMac === 14 && trivor.whpAll === null && trivor.group === '4A + 7C');
const caribou = byName['Caribou'];
check('Caribou WHP by crop (Avo 14, Mac 28)', caribou.whpAvo === 14 && caribou.whpMac === 28 && caribou.group === '18' && typeof caribou.group === 'string');
check('Check-label rows have no rate / WHP', byName['Tipster'].rateMin === null && byName['Tipster'].whpAll === null && byName['Acephate'].rateMin === null && byName['Vayego'].whpAll === null);
check('Phosic split = same as Agri-fos 600', JSON.stringify(Object.assign({}, byName['Phosic'], { product: 'Agri-fos 600' })) === JSON.stringify(byName['Agri-fos 600']));
check('Vayego / Vertento split: Tetraniliprole 28 and Plinazolin (isocycloseram) 30', byName['Vayego'].active === 'Tetraniliprole' && byName['Vayego'].group === '28' && byName['Vertento'].active === 'Plinazolin (isocycloseram)' && byName['Vertento'].group === '30' && byName['Vertento'].rateMin === null && byName['Vertento'].whpAll === null && byName['Vertento'].targets.join('|') === 'Seed weevil|Spotting bugs');
check('only the 3 slash rows were split (Glufosinate (Basta / Gamma) is one active, kept as one product)', ['Nordox','Copper hydroxide','Agri-fos 600','Phosic','Vayego','Vertento'].every((n) => r.chemicals.some((c) => c.product === n)) && !r.chemicals.some((c) => / \/ /.test(c.product) && !/Glufosinate/.test(c.product)));
check('Agri-fos WHP nil = 0, no rate', byName['Agri-fos 600'].whpAll === 0 && byName['Agri-fos 600'].rateMin === null);
check('Glyphosate rate note and herbicide type', byName['Glyphosate (450 g/L)'].rateNote === '(annuals)' && byName['Glyphosate (450 g/L)'].type === 'Herbicide' && byName['Glyphosate (450 g/L)'].rateUnit === 'L/ha');
check('Cyborg decimal rate 6.25-12.5', byName['Cyborg Plus'].rateMin === 6.25 && byName['Cyborg Plus'].rateMax === 12.5);

// The built-in list in index.html is identical to the seed
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const m = /const FALLBACK_CHEMICALS = (\[[\s\S]*?\n    \]);/.exec(html);
const fallback = m ? vm.runInNewContext(m[1]) : null;
const seed = vm.runInContext('JSON.parse(JSON.stringify(SEED_CHEMICALS))', t.sandbox);
check('index.html fallback list = Apps Script seed', fallback && JSON.stringify(fallback) === JSON.stringify(seed));

// Editing the tab changes what phones get; Active = no hides
const sheet = t.sheets['Chemicals'];
const H = sheet.rows[0];
const idx = (h) => H.indexOf(h);
sheet.rows[3][idx('Active')] = 'no';
sheet.rows.push(['New Fungicide', 'Mancozeb', 'M3', 'fungicide', 'Husk spot; Anthracnose', 2, '', 'kg/100 L', '', '', 7, '', '', '']);
r = t.get({ action: 'chemicals', token: 'secret-1' });
check('Active=no hides a product', !r.chemicals.some((c) => c.product === 'Agri-fos 600 / Phosic') && r.chemicals.length === 15);
const added = r.chemicals.find((c) => c.product === 'New Fungicide');
check('new row picked up (type, targets split, single rate)', added && added.type === 'Fungicide' && added.targets.length === 2 && added.rateMin === 2 && added.rateMax === null && added.whpAvo === 7 && added.whpAll === null, added);
// Column order does not matter
sheet.rows.forEach((row) => { const x = row[0]; row[0] = row[1]; row[1] = x; });
r = t.get({ action: 'chemicals', token: 'secret-1' });
check('columns are found by heading', r.chemicals.length === 15 && r.chemicals[0].product === 'Nordox' && r.chemicals[0].active === 'Cuprous oxide');

// Spray records keep the new columns
const t2 = load();
t2.props.KINAGIN_TOKEN = 'secret-1';
r = t2.post({ type: 'spray', id: 9001, token: 'secret-1', date: '2026-12-09', startTime: '06:00', finishTime: '07:00', block: 'A1', crop: 'Avocado', sprayType: 'Insecticide',
  product: 'Trivor', activeIngredient: 'Acetamiprid + pyriproxyfen', chemGroup: '4A + 7C', batch: 'B1', rate: '20–40 mL/100 L', whp: '28', target: 'Trivor: Spotting bugs, Scales',
  totalVolume: '2000', equipment: 'Sullivan', windSpeed: '5', windDirection: 'North', applicator: 'Wayne Taylor', signOff: 'x' });
check('spray record saved', r.status === 'ok', r);
const spray = t2.sheets['Spray Records'];
const sh = spray.rows[0];
check('Spray Records has Active Ingredients + Chemical Groups columns', sh.indexOf('Active Ingredients') > 0 && sh.indexOf('Chemical Groups') > 0, sh);
check('active ingredient and group saved', spray.rows[1][sh.indexOf('Active Ingredients')] === 'Acetamiprid + pyriproxyfen' && spray.rows[1][sh.indexOf('Chemical Groups')] === '4A + 7C');
check('rate / WHP / target saved', spray.rows[1][sh.indexOf('Rates')] === '20–40 mL/100 L' && spray.rows[1][sh.indexOf('Withholding Periods')] === 28 || spray.rows[1][sh.indexOf('Withholding Periods')] === '28');
// An older tab (no new columns) gets them added at the END
const t3 = load();
t3.props.KINAGIN_TOKEN = 'secret-1';
t3.post({ type: 'spray', id: 9002, token: 'secret-1', date: '2026-12-01', product: 'Old', applicator: 'X', signOff: 'x' });
const first = t3.sheets['Spray Records'].rows[0].slice();
check('new spray columns come after the existing ones', first.indexOf('Operator Sign-off') < first.indexOf('Active Ingredients'));

console.log(failures ? failures + ' FAILURE(S)' : 'ALL PASS');
process.exit(failures ? 1 : 0);
