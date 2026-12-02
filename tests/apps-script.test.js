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
      getUuid: () => crypto.randomUUID(), formatDate: () => ''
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
check('version 5', t.sandbox.SCRIPT_VERSION === 5);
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

console.log(failures ? failures + ' FAILURE(S)' : 'ALL PASS');
process.exit(failures ? 1 : 0);
