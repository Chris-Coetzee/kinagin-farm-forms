// Kinagin Farm Forms – Spray Calculator (Dec 2026).
// Works out how much product goes in each tank from the label rate, the tank size and the water rate (L/ha).
// Label rate "per 100 L water" (dilution): product per tank = rate x tank / 100.
// Label rate "per hectare":               product per tank = rate x tank / water rate.
// Nothing is saved to the Google Sheet. Uses the main script's globals when present: getChemicals, sprayProductOptionsHtml, addSprayProduct.
(function (root) {
  'use strict';

  const UNITS = ['mL', 'L', 'g', 'kg'];
  const NOTE = 'Always check the product label. This calculator is a guide.';

  function num(v) {
    if (v === null || v === undefined) return null;
    const s = String(v).trim().replace(',', '.');
    if (!s || !/^[0-9]*\.?[0-9]*$/.test(s) || s === '.') return null;
    const n = Number(s);
    return isFinite(n) && n > 0 ? n : null;
  }

  function round(n, dp) { const f = Math.pow(10, dp); return Math.round((n + Number.EPSILON) * f) / f; }

  function trimNum(n, dp) {
    const r = round(n, dp);
    return String(r);
  }

  /** Amount of product in its family base (mL for liquids, g for solids) shown nicely: >= 1000 mL/g becomes L/kg. */
  function formatAmount(base, family) {
    if (base === null || base === undefined || !isFinite(base)) return '';
    const small = family === 'mass' ? 'g' : 'mL';
    const big = family === 'mass' ? 'kg' : 'L';
    if (base >= 1000) return trimNum(base / 1000, 3) + ' ' + big;
    // very small amounts keep more decimals
    const dp = base < 1 ? 3 : base < 10 ? 2 : 1;
    return trimNum(base, dp) + ' ' + small;
  }

  function familyOf(unit) { return unit === 'g' || unit === 'kg' ? 'mass' : 'volume'; }
  function toBase(value, unit) { return unit === 'L' || unit === 'kg' ? value * 1000 : value; }

  /**
   * input: { mode: 'dilution' | 'perHa', rate, unit, tankL, waterRate, areaHa (optional) }
   * returns { ok, missing: [], ...numbers in base units..., text: {...} }
   */
  function calculate(input) {
    input = input || {};
    const mode = input.mode === 'perHa' ? 'perHa' : 'dilution';
    const unit = UNITS.indexOf(input.unit) !== -1 ? input.unit : 'mL';
    const family = familyOf(unit);
    const rate = num(input.rate), tank = num(input.tankL), water = num(input.waterRate), area = num(input.areaHa);
    const missing = [];
    if (rate === null) missing.push('label rate');
    if (tank === null) missing.push('tank size');
    if (water === null) missing.push('water rate');
    if (missing.length) return { ok: false, missing: missing, mode: mode, unit: unit };

    const rateBase = toBase(rate, unit);
    const haPerTank = tank / water;
    let perTank, perHa;
    if (mode === 'dilution') {
      perTank = rateBase * tank / 100;
      perHa = perTank / haPerTank;          // = rate x water rate / 100
    } else {
      perHa = rateBase;
      perTank = rateBase * tank / water;
    }
    const out = {
      ok: true, mode: mode, unit: unit, family: family, rate: rate, tankL: tank, waterRate: water, areaHa: area,
      perTank: perTank, haPerTank: haPerTank, perHa: perHa,
      text: {
        perTank: formatAmount(perTank, family),
        haPerTank: trimNum(haPerTank, 2) + ' ha',
        perHa: formatAmount(perHa, family) + '/ha'
      }
    };
    if (area !== null) {
      const totalWater = area * water;
      const totalProduct = perHa * area;
      const tanks = totalWater / tank;
      const fullTanks = Math.floor(tanks + 1e-9);
      let lastWater = totalWater - fullTanks * tank;
      if (lastWater < 1e-9) lastWater = tank;          // exact number of full tanks: the last one is full
      const partial = lastWater < tank - 1e-9;
      const lastProduct = perTank * lastWater / tank;
      out.totalWater = totalWater;
      out.totalProduct = totalProduct;
      out.tanks = tanks;
      out.fullTanks = fullTanks;
      out.lastPartial = partial;
      out.lastTankWater = lastWater;
      out.lastTankProduct = lastProduct;
      out.text.totalWater = trimNum(totalWater, 1) + ' L';
      out.text.totalProduct = formatAmount(totalProduct, family);
      out.text.tanks = trimNum(tanks, 2) + (partial ? ' (' + fullTanks + ' full + 1 part tank)' : '');
      out.text.lastTankWater = trimNum(lastWater, 1) + ' L';
      out.text.lastTankProduct = formatAmount(lastProduct, family);
    }
    return out;
  }

  /** Splits a spray-form rate unit such as "mL/100 L" or "L/ha" into { unit, mode }. */
  function parseRateUnit(rateUnit) {
    const m = /^\s*(mL|L|g|kg)\s*\/\s*(100\s*L|ha)\s*$/i.exec(String(rateUnit || ''));
    if (!m) return null;
    const u = m[1].toLowerCase() === 'ml' ? 'mL' : m[1].toLowerCase() === 'kg' ? 'kg' : m[1].toLowerCase() === 'l' ? 'L' : 'g';
    return { unit: u, mode: /ha/i.test(m[2]) ? 'perHa' : 'dilution' };
  }

  function rateUnitText(unit, mode) { return unit + (mode === 'perHa' ? '/ha' : '/100 L'); }

  const api = { calculate: calculate, formatAmount: formatAmount, parseRateUnit: parseRateUnit, rateUnitText: rateUnitText, NOTE: NOTE, UNITS: UNITS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof document === 'undefined') { root.SprayCalc = api; return; }

  // ---------------- Screen ----------------
  const $ = (id) => document.getElementById(id);
  const escHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const LAST_KEY = 'kinaginSprayCalcLast';
  const PREFIXES = ['sc', 'scf'];   // sc = standalone page, scf = panel inside the Spray form

  function numInput(id, label, placeholder) {
    return '<div class="field"><label for="' + id + '">' + label + '</label><input type="text" id="' + id + '" inputmode="decimal" autocomplete="off" data-numonly="decimal" placeholder="' + (placeholder || 'numbers only') + '"></div>';
  }

  function formHtml(p, inSpray) {
    return '<div class="spray-calc" data-prefix="' + p + '">' +
      '<div class="field"><label for="' + p + 'Product">Product (optional)</label><select id="' + p + 'Product"></select><p class="note" id="' + p + 'ProductNote"></p></div>' +
      '<div class="field"><label>Label rate is given</label><div class="sc-toggle" role="group">' +
        '<button type="button" id="' + p + 'ModeDil" class="sc-mode on" data-mode="dilution">per 100 L water</button>' +
        '<button type="button" id="' + p + 'ModeHa" class="sc-mode" data-mode="perHa">per hectare</button></div></div>' +
      '<div class="row2"><div class="field"><label for="' + p + 'Rate" id="' + p + 'RateLabel">Label rate (per 100 L water)</label>' +
        '<input type="text" id="' + p + 'Rate" inputmode="decimal" autocomplete="off" data-numonly="decimal" placeholder="e.g. 10"></div>' +
        '<div class="field"><label for="' + p + 'Unit">Rate unit</label><select id="' + p + 'Unit">' + UNITS.map((u) => '<option>' + u + '</option>').join('') + '</select></div></div>' +
      '<div class="row2">' + numInput(p + 'Tank', 'Tank size (L)', 'e.g. 4000') + numInput(p + 'Water', 'Water rate (L/ha)', 'e.g. 1000') + '</div>' +
      numInput(p + 'Area', 'Area to spray, ha (optional)') +
      '<div class="sc-results" id="' + p + 'Results" aria-live="polite"></div>' +
      (inSpray ? '<button type="button" id="' + p + 'Copy">Copy to spray record</button><p class="note" id="' + p + 'CopyNote"></p>' : '') +
      '<button type="button" class="secondary" id="' + p + 'Clear">Clear</button>' +
      '<p class="note sc-note">' + NOTE + '</p>' +
      '</div>';
  }

  function mode(p) { return $(p + 'ModeHa').classList.contains('on') ? 'perHa' : 'dilution'; }

  function setMode(p, m) {
    $(p + 'ModeDil').classList.toggle('on', m !== 'perHa');
    $(p + 'ModeHa').classList.toggle('on', m === 'perHa');
    $(p + 'RateLabel').textContent = m === 'perHa' ? 'Label rate (per hectare)' : 'Label rate (per 100 L water)';
  }

  function readInputs(p) {
    return { mode: mode(p), rate: $(p + 'Rate').value, unit: $(p + 'Unit').value, tankL: $(p + 'Tank').value, waterRate: $(p + 'Water').value, areaHa: $(p + 'Area').value };
  }

  function row(label, value, big) {
    return '<div class="sc-row' + (big ? ' big' : '') + '"><span class="sc-label">' + label + '</span><span class="sc-value">' + escHtml(value) + '</span></div>';
  }

  function render(p) {
    const box = $(p + 'Results');
    if (!box) return null;
    const input = readInputs(p);
    const r = calculate(input);
    const typed = [input.rate, input.tankL, input.waterRate, input.areaHa].some((v) => String(v || '').trim());
    if (!r.ok) {
      box.innerHTML = '<p class="note">' + (typed ? 'Enter the ' + r.missing.join(', ').replace(/, ([^,]*)$/, ' and $1') + ' to see the mix.' : 'Enter the label rate, tank size and water rate.') + '</p>';
      box.classList.remove('has-result');
      return r;
    }
    const product = $(p + 'Product').value;
    let html = (product ? '<p class="sc-product">' + escHtml(product) + '</p>' : '') +
      row('Product per full tank', r.text.perTank, true) +
      row('Hectares covered per tank', r.text.haPerTank, true) +
      row('Product per hectare', r.text.perHa, true);
    if (r.areaHa !== null) {
      html += '<div class="sc-area"><p class="sc-sub">For ' + trimNum(r.areaHa, 2) + ' ha</p>' +
        row('Total water', r.text.totalWater) +
        row('Total product', r.text.totalProduct) +
        row('Number of tanks', r.text.tanks) +
        row(r.lastPartial ? 'Last (part) tank: water' : 'Last tank: water', r.text.lastTankWater) +
        row(r.lastPartial ? 'Last (part) tank: product' : 'Last tank: product', r.text.lastTankProduct) + '</div>';
    }
    box.innerHTML = html;
    box.classList.add('has-result');
    if (p === 'sc') saveLast(p);
    return r;
  }

  function saveLast(p) {
    try {
      localStorage.setItem(LAST_KEY, JSON.stringify({ tank: $(p + 'Tank').value, water: $(p + 'Water').value }));
    } catch (e) {}
  }

  function loadLast() {
    try { return JSON.parse(localStorage.getItem(LAST_KEY) || 'null') || {}; } catch (e) { return {}; }
  }

  function fillProducts(p) {
    const sel = $(p + 'Product');
    if (!sel) return;
    const keep = sel.value;
    let html = '<option value="">No product / type the rate myself</option>';
    if (typeof root.getChemicals === 'function') {
      const groups = {};
      root.getChemicals().forEach(function (c) { (groups[c.type || 'Other'] = groups[c.type || 'Other'] || []).push(c); });
      ['Insecticide', 'Fungicide', 'Herbicide', 'Other'].forEach(function (type) {
        if (!groups[type]) return;
        html += '<optgroup label="' + (type === 'Other' ? 'Other products' : type + 's') + '">' + groups[type].map(function (c) {
          return '<option value="' + escHtml(c.product) + '">' + escHtml(c.product) + '</option>';
        }).join('') + '</optgroup>';
      });
    }
    sel.innerHTML = html;
    if (keep && Array.from(sel.options).some((o) => o.value === keep)) sel.value = keep;
  }

  function productChanged(p) {
    const name = $(p + 'Product').value;
    const note = $(p + 'ProductNote');
    note.textContent = '';
    if (!name || typeof root.findChemical !== 'function') { render(p); return; }
    const chem = root.findChemical(name);
    if (!chem) { render(p); return; }
    const ru = parseRateUnit(chem.rateUnit);
    const hasRate = chem.rateMin !== null && chem.rateMin !== undefined && chem.rateMin !== '';
    if (ru && hasRate) {
      setMode(p, ru.mode);
      $(p + 'Unit').value = ru.unit;
      $(p + 'Rate').value = String(chem.rateMin);
      const range = chem.rateMax !== null && chem.rateMax !== undefined && chem.rateMax !== chem.rateMin;
      note.textContent = 'Rate from your product list: ' + chem.rateMin + (range ? '\u2013' + chem.rateMax : '') + ' ' + chem.rateUnit + (chem.rateNote ? ' ' + chem.rateNote : '') + '.' + (range ? ' The lowest rate is filled in; change it if needed.' : '');
    } else {
      note.textContent = 'No rate in your product list for this product. Type the rate from the label.';
    }
    render(p);
  }

  function clear(p) {
    [p + 'Rate', p + 'Tank', p + 'Water', p + 'Area'].forEach((id) => { $(id).value = ''; });
    $(p + 'Product').value = '';
    $(p + 'ProductNote').textContent = '';
    $(p + 'Unit').value = 'mL';
    setMode(p, 'dilution');
    if ($(p + 'CopyNote')) $(p + 'CopyNote').textContent = '';
    render(p);
  }

  function wire(p) {
    [p + 'Rate', p + 'Tank', p + 'Water', p + 'Area'].forEach((id) => $(id).addEventListener('input', () => render(p)));
    $(p + 'Unit').addEventListener('change', () => render(p));
    $(p + 'Product').addEventListener('change', () => productChanged(p));
    $(p + 'ModeDil').addEventListener('click', () => { setMode(p, 'dilution'); render(p); });
    $(p + 'ModeHa').addEventListener('click', () => { setMode(p, 'perHa'); render(p); });
    $(p + 'Clear').addEventListener('click', () => clear(p));
    if ($(p + 'Copy')) $(p + 'Copy').addEventListener('click', () => copyToSpray());
  }

  // ---- Copy into the Spray form ----
  function setField(el, value) {
    if (!el) return;
    el.value = value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function copyToSpray() {
    const p = 'scf';
    const note = $(p + 'CopyNote');
    const r = render(p);
    if (!r || !r.ok) { if (window.KinaginSounds) KinaginSounds.buzz(); note.textContent = 'Fill in the calculator first.'; return; }
    const form = document.querySelector('#spray form');
    const done = [];
    const skipped = [];
    const product = $(p + 'Product').value;

    // Rate -> the product row's Rate and Rate unit
    let rows = Array.from(document.querySelectorAll('#sprayProducts .spray-product'));
    let target = null;
    if (product) {
      target = rows.filter((rw) => { const s = rw.querySelector('.p-select'); return s && s.value === product; })[0] || null;
      if (!target) {
        target = rows.filter((rw) => { const s = rw.querySelector('.p-select'); return s && !s.value; })[0] || null;
        if (!target && typeof root.addSprayProduct === 'function') { root.addSprayProduct(); rows = Array.from(document.querySelectorAll('#sprayProducts .spray-product')); target = rows[rows.length - 1]; }
        if (target) {
          const s = target.querySelector('.p-select');
          s.value = product;
          s.dispatchEvent(new Event('change', { bubbles: true }));
          if (typeof root.sprayProductChanged === 'function') root.sprayProductChanged(s);
        }
      }
    } else {
      target = rows[0] || null;
    }
    if (target) {
      const rateEl = target.querySelector('.p-rate');
      const unitEl = target.querySelector('.p-unit');
      const wanted = rateUnitText(r.unit, r.mode);
      if (rateEl && rateEl.readOnly) {
        skipped.push('the rate (already filled in from your product list)');
      } else if (rateEl) {
        rateEl.type = 'number';
        setField(rateEl, trimNum(r.rate, 3));
        if (unitEl) {
          if (!Array.from(unitEl.options).some((o) => o.value === wanted)) { const o = document.createElement('option'); o.textContent = wanted; unitEl.appendChild(o); }
          if (!unitEl.disabled) unitEl.value = wanted;
        }
        done.push('rate ' + trimNum(r.rate, 3) + ' ' + wanted);
      }
    } else {
      skipped.push('the rate (pick a product on the spray record first)');
    }

    if (r.areaHa !== null && form) {
      if (form.elements['areaHa'] && !form.elements['areaHa'].value) { setField(form.elements['areaHa'], trimNum(r.areaHa, 2)); done.push('area ' + trimNum(r.areaHa, 2) + ' ha'); }
      if (form.elements['totalVolume']) { setField(form.elements['totalVolume'], trimNum(r.totalWater, 1)); done.push('total spray volume ' + trimNum(r.totalWater, 1) + ' L'); }
      if (form.elements['tanks']) { setField(form.elements['tanks'], trimNum(r.tanks, 2)); done.push('tanks ' + trimNum(r.tanks, 2)); }
    }
    let msg = done.length ? 'Copied: ' + done.join(', ') + '.' : 'Nothing was copied.';
    if (skipped.length) msg += ' Not changed: ' + skipped.join(', ') + '.';
    if (r.areaHa === null) msg += ' Enter the area to also fill in the total spray volume and tanks.';
    note.textContent = msg;
  }

  function togglePanel() {
    const panel = $('sprayCalcPanel');
    if (!panel) return;
    const open = panel.style.display === 'none';
    panel.style.display = open ? 'block' : 'none';
    const btn = $('sprayCalcToggle');
    if (btn) btn.textContent = open ? 'Hide calculator' : 'Calculator';
    if (open) {
      fillProducts('scf');
      // Start from the standalone calculator's tank size and water rate, and from the spray record's area if typed.
      const last = loadLast();
      if (!$('scfTank').value && last.tank) $('scfTank').value = last.tank;
      if (!$('scfWater').value && last.water) $('scfWater').value = last.water;
      const area = document.querySelector('#spray form [name="areaHa"]');
      if (area && area.value && !$('scfArea').value) $('scfArea').value = area.value;
      render('scf');
    }
  }

  function onOpen(id) {
    if (id !== 'spraycalc') return;
    fillProducts('sc');
    render('sc');
  }

  function init() {
    const standalone = $('sprayCalcStandalone');
    if (standalone) {
      standalone.innerHTML = formHtml('sc', false);
      wire('sc');
      const last = loadLast();
      if (last.tank) $('scTank').value = last.tank;
      if (last.water) $('scWater').value = last.water;
      fillProducts('sc');
      render('sc');
    }
    const panel = $('sprayCalcPanel');
    if (panel) {
      panel.innerHTML = formHtml('scf', true);
      wire('scf');
      fillProducts('scf');
      render('scf');
    }
  }

  api.onOpen = onOpen;
  api.togglePanel = togglePanel;
  api.copyToSpray = copyToSpray;
  api.render = render;
  root.SprayCalc = api;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})(typeof window !== 'undefined' ? window : globalThis);
