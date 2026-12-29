'use strict';
// Spray Calculator maths (Node, no packages, never online).
// Run: node tests/spray-calc.test.js
const path = require('path');
const fs = require('fs');
const S = require(path.join(__dirname, '..', 'spray-calc.js'));

let failures = 0;
function check(name, ok, extra) { console.log((ok ? 'PASS ' : 'FAIL ') + name + (ok ? '' : '  <-- ' + String(JSON.stringify(extra)).slice(0, 600))); if (!ok) failures++; }
const near = (a, b) => Math.abs(a - b) < 1e-9;

// Chris's example: 10 mL per 100 L, 4000 L tank, 1000 L/ha
let r = S.calculate({ mode: 'dilution', rate: '10', unit: 'mL', tankL: '4000', waterRate: '1000' });
check('example: 400 mL per tank', r.ok && near(r.perTank, 400) && r.text.perTank === '400 mL', r);
check('example: 4 ha per tank', near(r.haPerTank, 4) && r.text.haPerTank === '4 ha', r.text);
check('example: 100 mL/ha', near(r.perHa, 100) && r.text.perHa === '100 mL/ha', r.text);
check('no area: no totals', r.totalWater === undefined && r.text.tanks === undefined, r);

r = S.calculate({ mode: 'dilution', rate: '10', unit: 'mL', tankL: '4000', waterRate: '1000', areaHa: '10' });
check('area 10 ha: total water 10,000 L', near(r.totalWater, 10000) && r.text.totalWater === '10000 L', r.text);
check('area 10 ha: total product 1 L (1000 mL)', near(r.totalProduct, 1000) && r.text.totalProduct === '1 L', r.text);
check('area 10 ha: 2.5 tanks', near(r.tanks, 2.5) && r.fullTanks === 2 && r.lastPartial === true, r);
check('area 10 ha: last part tank 2000 L water + 200 mL', near(r.lastTankWater, 2000) && near(r.lastTankProduct, 200) && r.text.lastTankProduct === '200 mL', r.text);

r = S.calculate({ mode: 'dilution', rate: '10', unit: 'mL', tankL: '4000', waterRate: '1000', areaHa: '8' });
check('exact tanks: 2 tanks, last tank full (4000 L, 400 mL)', near(r.tanks, 2) && r.lastPartial === false && near(r.lastTankWater, 4000) && near(r.lastTankProduct, 400), r);

// per hectare: product per tank = rate/ha x tank / water rate
r = S.calculate({ mode: 'perHa', rate: '2', unit: 'L', tankL: '4000', waterRate: '1000' });
check('per ha: 2 L/ha, 4000 L tank, 1000 L/ha -> 8 L per tank', near(r.perTank, 8000) && r.text.perTank === '8 L', r);
check('per ha: product per ha = rate (2 L/ha)', near(r.perHa, 2000) && r.text.perHa === '2 L/ha', r.text);
check('per ha: 4 ha per tank', near(r.haPerTank, 4), r);
r = S.calculate({ mode: 'perHa', rate: '500', unit: 'g', tankL: '2000', waterRate: '500', areaHa: '3' });
check('per ha grams: 500 g/ha x 2000 / 500 = 2000 g = 2 kg per tank', r.text.perTank === '2 kg', r.text);
check('per ha grams: total product 1.5 kg over 3 ha', r.text.totalProduct === '1.5 kg' && near(r.totalWater, 1500), r.text);

// units
r = S.calculate({ mode: 'dilution', rate: '120', unit: 'g', tankL: '4000', waterRate: '1000' });
check('grams: 120 g/100 L -> 4.8 kg per tank, 1.2 kg/ha', r.text.perTank === '4.8 kg' && r.text.perHa === '1.2 kg/ha', r.text);
r = S.calculate({ mode: 'dilution', rate: '1.5', unit: 'L', tankL: '600', waterRate: '300' });
check('litres: 1.5 L/100 L in 600 L -> 9 L per tank', r.text.perTank === '9 L', r.text);
r = S.calculate({ mode: 'dilution', rate: '0.5', unit: 'kg', tankL: '100', waterRate: '1000' });
check('kg dilution: 0.5 kg/100 L in 100 L -> 500 g', r.text.perTank === '500 g', r.text);
check('format: 999 mL stays mL, 1000 mL -> 1 L, 2500 g -> 2.5 kg', S.formatAmount(999, 'volume') === '999 mL' && S.formatAmount(1000, 'volume') === '1 L' && S.formatAmount(2500, 'mass') === '2.5 kg');
check('comma decimal accepted', near(S.calculate({ mode: 'dilution', rate: '10,5', unit: 'mL', tankL: '4000', waterRate: '1000' }).perTank, 420));

// missing / bad input
r = S.calculate({ mode: 'dilution', rate: '', unit: 'mL', tankL: '4000', waterRate: '0' });
check('missing rate and zero water rate reported', !r.ok && r.missing.indexOf('label rate') !== -1 && r.missing.indexOf('water rate') !== -1, r);
check('letters rejected', !S.calculate({ rate: 'abc', tankL: '1', waterRate: '1' }).ok);
check('negative rejected', !S.calculate({ rate: '-5', tankL: '1', waterRate: '1' }).ok);

// rate units from the spray form
check('parse mL/100 L', JSON.stringify(S.parseRateUnit('mL/100 L')) === '{"unit":"mL","mode":"dilution"}');
check('parse L/ha', JSON.stringify(S.parseRateUnit('L/ha')) === '{"unit":"L","mode":"perHa"}');
check('parse kg/ha', JSON.stringify(S.parseRateUnit('kg/ha')) === '{"unit":"kg","mode":"perHa"}');
check('parse g/100 L', JSON.stringify(S.parseRateUnit('g/100 L')) === '{"unit":"g","mode":"dilution"}');
check('parse unknown -> null', S.parseRateUnit('tablets') === null);
check('rate unit text', S.rateUnitText('mL', 'dilution') === 'mL/100 L' && S.rateUnitText('L', 'perHa') === 'L/ha');

// app wiring
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
check('service worker cache kinagin-v31', sw.includes("const CACHE = 'kinagin-v31'"));
check('spray-calc.js precached', sw.includes("'./spray-calc.js'"));
check('spray-calc.js loaded by index.html', html.includes('<script src="spray-calc.js"></script>'));
check('home tile Spray Calculator under Spraying & Crop', /data-cat="spray"[\s\S]*openForm\('spraycalc'\)[\s\S]*<\/details>/.test(html));
check('Calculator button inside the Spray form', /id="spray"[\s\S]*id="sprayCalcToggle"[\s\S]*<!-- /.test(html));
check('label note text', S.NOTE === 'Always check the product label. This calculator is a guide.');
check('calculator never posts to the Sheet', !/fetch\(|XMLHttpRequest|jsonp|sendRecord|saveForm/.test(fs.readFileSync(path.join(root, 'spray-calc.js'), 'utf8')));
const gas = fs.readFileSync(path.join(root, 'GoogleAppsScript.js'), 'utf8');
check('Apps Script still version 15', /var SCRIPT_VERSION = 15;/.test(gas));

console.log(failures ? failures + ' FAILED' : 'ALL PASSED');
process.exit(failures ? 1 : 0);
