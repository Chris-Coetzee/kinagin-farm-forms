// Kinagin Farm Forms – ICA-30 (Hard Condition of Avocados) forms, signature pads and the visitor signature.
// Loaded after the main script in index.html; uses its globals (pinSession, getSyncUrl, getSyncToken, jsonp,
// loadRecords, localDateString, localDateTimeString, pad2, esc, getPeople, fillPeople, setRequired, TYPE_LABELS).
(function () {
  'use strict';

  Object.assign(TYPE_LABELS, {
    growerdec: 'ICA-30 grower declaration', ica30harvest: 'ICA-30 harvest & storage', ica30training: 'ICA-30 picker training'
  });

  // ---- Signature pads (canvas.sig-pad) ----
  const KSig = {
    setup: function (canvas) {
      if (!canvas || canvas.dataset.ready) return;
      canvas.dataset.ready = '1';
      const ctx = canvas.getContext('2d');
      KSig.clear(canvas);
      let drawing = false;
      const pos = function (e) {
        const r = canvas.getBoundingClientRect();
        const src = e.touches ? e.touches[0] : e;
        return { x: (src.clientX - r.left) * (canvas.width / r.width), y: (src.clientY - r.top) * (canvas.height / r.height) };
      };
      const start = function (e) { e.preventDefault(); drawing = true; const p = pos(e); ctx.beginPath(); ctx.moveTo(p.x, p.y); };
      const move = function (e) {
        if (!drawing) return;
        e.preventDefault();
        const p = pos(e);
        ctx.lineWidth = 3; ctx.lineCap = 'round'; ctx.strokeStyle = '#111';
        ctx.lineTo(p.x, p.y); ctx.stroke();
        canvas.dataset.signed = '1';
      };
      const end = function () { drawing = false; };
      canvas.addEventListener('mousedown', start);
      canvas.addEventListener('mousemove', move);
      window.addEventListener('mouseup', end);
      canvas.addEventListener('touchstart', start, { passive: false });
      canvas.addEventListener('touchmove', move, { passive: false });
      canvas.addEventListener('touchend', end);
    },
    clear: function (canvas) {
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      delete canvas.dataset.signed;
    },
    has: function (canvas) { return !!(canvas && canvas.dataset.signed === '1'); },
    data: function (canvas) { return canvas.toDataURL('image/jpeg', 0.6); }
  };
  window.KSig = KSig;
  const $ = function (id) { return document.getElementById(id); };

  function shortId() { return Date.now().toString(36).slice(-5).toUpperCase(); }
  function ymdCompact() { return localDateString().replace(/-/g, ''); }
  function hhmm() { const d = new Date(); return pad2(d.getHours()) + pad2(d.getMinutes()); }

  // Hours between harvest (date + time) and secure storage. Same rule as ica30Hours() in GoogleAppsScript.js.
  function hoursBetween(hDate, hTime, sDate, sTime) {
    const p = function (d, t) {
      const m = String(d || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
      const tm = String(t || '').match(/^(\d{1,2}):(\d{2})/);
      if (!m || !tm) return null;
      return Date.UTC(+m[1], +m[2] - 1, +m[3], +tm[1], +tm[2]);
    };
    const a = p(hDate, hTime), b = p(sDate, sTime);
    if (a === null || b === null) return null;
    return Math.round((b - a) / 36e5 * 10) / 10;
  }

  // ---- Harvest & Storage Register ----
  function harvestChanged() {
    const done = $('ihInspDone').value === 'Yes';
    setRequired($('ihInspBy'), done);
    setRequired($('ihResult'), done);
    const nc = /non-conforming/i.test($('ihResult').value);
    $('ihDisposalBox').style.display = nc ? 'block' : 'none';
    setRequired($('ihDisposal'), nc);
    const h = hoursBetween($('ihHarvestDate').value, $('ihHarvestTime').value, $('ihStoreDate').value, $('ihStoreTime').value);
    const box = $('ihCheck');
    if (h === null) { box.style.display = 'none'; return; }
    box.style.display = 'block';
    const bad = h < 0 || h > 24;
    box.className = 'meter-note ' + (bad ? 'warn' : 'auto');
    box.textContent = h < 0 ? 'Storage time is before the harvest time – check the times. It will be flagged in the register.'
      : h > 24 ? 'Into secure storage ' + h + ' h after harvest – OVER 24 h. You can still save; it will be flagged in the register.'
      : 'Into secure storage ' + h + ' h after harvest (within 24 h).';
  }
  ['ihHarvestDate', 'ihHarvestTime', 'ihStoreDate', 'ihStoreTime'].forEach(function (id) {
    const el = $(id); if (el) { el.addEventListener('input', harvestChanged); el.addEventListener('change', harvestChanged); }
  });

  // ---- Lots (Harvest Register entries) for the declaration ----
  let remoteLots = [];
  function localLots() {
    return loadRecords().filter(function (r) { return r.type === 'ica30harvest' && r.lotRef; }).map(function (r) {
      return { lotRef: r.lotRef, blockRef: r.blockRef, cultivar: r.cultivar, harvestDate: r.harvestDate, containerIds: r.containerIds,
        containerCount: r.containerCount, containerType: r.containerType, storage: r.storageDescription };
    });
  }
  function allLots() {
    const seen = {};
    const out = [];
    localLots().reverse().concat(remoteLots).forEach(function (l) {
      const k = String(l.lotRef).trim().toLowerCase();
      if (!k || seen[k]) return;
      seen[k] = true; out.push(l);
    });
    out.sort(function (a, b) { return String(b.harvestDate || '').localeCompare(String(a.harvestDate || '')); });
    return out;
  }
  function lotLabel(l) {
    return l.lotRef + ' – Block ' + (l.blockRef || '?') + ' – ' + (l.cultivar || '') + ' – ' + (l.harvestDate || '') + ' – ' + (l.containerCount || '') + ' ' + (l.containerType || '');
  }
  async function refreshLots() {
    const url = getSyncUrl();
    if (!url || !pinSession || pinSession.form !== 'growerdec' || navigator.onLine === false) return;
    const params = { action: 'ica30lots', token: getSyncToken(), authName: pinSession.name, authHash: pinSession.hash };
    let data = null;
    try {
      const res = await fetch(url + (url.indexOf('?') === -1 ? '?' : '&') + new URLSearchParams(params).toString());
      data = JSON.parse(await res.text());
    } catch (e) {
      try { data = await jsonp(url, params, 10000); } catch (e2) { data = null; }
    }
    if (data && data.status === 'ok' && Array.isArray(data.lots)) { remoteLots = data.lots; fillLotSelects(); }
  }
  function fillLotSelects() {
    const lots = allLots();
    document.querySelectorAll('#gdLines select.gd-lot').forEach(function (sel) {
      const prev = sel.value;
      sel.innerHTML = '<option value="">Pick a harvest lot (fills this line)</option>' +
        lots.map(function (l) { return '<option value="' + esc(l.lotRef) + '">' + esc(lotLabel(l)) + '</option>'; }).join('') +
        '<option value="__none">Not in the register – type the line in</option>';
      if (prev) sel.value = prev;
    });
  }

  const GD_MAX_LINES = 10;
  function addLine() {
    const box = $('gdLines');
    const n = box.children.length + 1;
    if (n > GD_MAX_LINES) return;
    const div = document.createElement('div');
    div.className = 'ica-line';
    div.innerHTML = '<div class="line-head"><span>Line ' + n + '</span>' + (n > 1 ? '<button type="button" class="secondary" data-remove>Remove</button>' : '') + '</div>' +
      '<div class="field"><label>Harvest Register lot</label><select class="gd-lot" required></select></div>' +
      '<div class="row2"><div class="field"><label>Date of Harvest</label><input type="date" class="gd-harvestDate" data-nodefault="1" required></div>' +
      '<div class="field"><label>Cultivar</label><input type="text" class="gd-cultivar" list="gdCultivars" required></div></div>' +
      '<div class="row2"><div class="field"><label>Block Reference Code or Number</label><input type="text" class="gd-blockRef" required></div>' +
      '<div class="field"><label>Harvest Container Identification Number/s</label><input type="text" class="gd-containerIds" required></div></div>' +
      '<div class="row2"><div class="field"><label>Number and Type of Harvest Containers</label><input type="text" class="gd-containerCount" required></div>' +
      '<div class="field"><label>Description of Storage Conditions</label><input type="text" class="gd-storage" required></div></div>';
    box.appendChild(div);
    const rm = div.querySelector('[data-remove]');
    if (rm) rm.addEventListener('click', function () { div.remove(); renumber(); });
    div.querySelector('select.gd-lot').addEventListener('change', function (e) { lotPicked(div, e.target.value); });
    if (!$('gdCultivars')) {
      const dl = document.createElement('datalist'); dl.id = 'gdCultivars';
      dl.innerHTML = '<option value="Hass"><option value="Lamb Hass">';
      document.body.appendChild(dl);
    }
    fillLotSelects();
    $('gdAddLine').style.display = box.children.length >= GD_MAX_LINES ? 'none' : '';
  }
  function renumber() {
    Array.prototype.forEach.call($('gdLines').children, function (d, i) { d.querySelector('.line-head span').textContent = 'Line ' + (i + 1); });
    $('gdAddLine').style.display = '';
  }
  function lotPicked(div, ref) {
    const l = allLots().filter(function (x) { return x.lotRef === ref; })[0];
    if (!l) return;
    const set = function (cls, v) { const el = div.querySelector('.' + cls); el.value = v === undefined || v === null ? '' : String(v); el.classList.add('auto-filled'); };
    set('gd-harvestDate', String(l.harvestDate || '').slice(0, 10));
    set('gd-cultivar', l.cultivar);
    set('gd-blockRef', l.blockRef);
    set('gd-containerIds', l.containerIds);
    set('gd-containerCount', [l.containerCount, l.containerType].filter(Boolean).join(' '));
    set('gd-storage', l.storage);
  }
  function collectLines() {
    return Array.prototype.map.call($('gdLines').children, function (d) {
      const v = function (cls) { return String(d.querySelector('.' + cls).value || '').trim(); };
      const lot = v('gd-lot');
      return { lotRef: lot === '__none' ? '' : lot, harvestDate: v('gd-harvestDate'), cultivar: v('gd-cultivar'), blockRef: v('gd-blockRef'),
        containerIds: v('gd-containerIds'), containerCount: v('gd-containerCount'), storage: v('gd-storage') };
    });
  }
  function resetDeclaration() {
    $('gdLines').innerHTML = '';
    addLine();
    $('gdDocket').value = 'GD-' + ymdCompact() + '-' + shortId();
    if (pinSession && !$('gdSignatory').value) $('gdSignatory').value = pinSession.name;
    try {
      const last = JSON.parse(localStorage.getItem('kinaginIcaPacker') || 'null');
      if (last && last.name) { $('gdPacker').value = last.name; $('gdPackerIp').value = last.ip || ''; }
    } catch (e) {}
    KSig.clear($('gdSignature'));
  }

  // ---- Picker Training Register: attendees ----
  function addAttendee() {
    const box = $('itAttendees');
    const n = box.children.length + 1;
    const div = document.createElement('div');
    div.className = 'att-line';
    const cid = 'itSig' + Date.now() + n;
    div.innerHTML = '<div class="line-head"><span>Person ' + n + '</span><button type="button" class="secondary" data-remove>Remove</button></div>' +
      '<div class="field"><label>Name</label><input type="text" class="att-name" list="peopleList" required></div>' +
      '<div class="field sig-field"><label>Signature (this person signs)</label><canvas class="sig-pad" id="' + cid + '" width="600" height="180"></canvas>' +
      '<button type="button" class="secondary sig-clear">Clear signature</button></div>';
    box.appendChild(div);
    const canvas = div.querySelector('canvas');
    KSig.setup(canvas);
    div.querySelector('.sig-clear').addEventListener('click', function () { KSig.clear(canvas); });
    div.querySelector('[data-remove]').addEventListener('click', function () {
      div.remove();
      Array.prototype.forEach.call(box.children, function (d, i) { d.querySelector('.line-head span').textContent = 'Person ' + (i + 1); });
      $('itAdd').textContent = box.children.length ? 'Add next person' : 'Add name';
    });
    $('itAdd').textContent = 'Add next person';
    div.querySelector('.att-name').focus();
  }
  function collectAttendees() {
    return Array.prototype.map.call($('itAttendees').children, function (d) {
      const c = d.querySelector('canvas');
      return { name: String(d.querySelector('.att-name').value || '').trim(), signed: KSig.has(c), canvas: c };
    });
  }
  function resetTraining() {
    $('itAttendees').innerHTML = '';
    $('itAdd').textContent = 'Add name';
    $('itSession').value = 'TS-' + ymdCompact() + '-' + shortId();
    KSig.clear($('itControllerSig'));
    if (pinSession) {
      const sel = $('itController');
      if (sel && !sel.value) {
        if (!Array.prototype.some.call(sel.options, function (o) { return o.value === pinSession.name; })) {
          const o = document.createElement('option'); o.textContent = pinSession.name; sel.appendChild(o);
        }
        sel.value = pinSession.name;
      }
    }
  }

  // ---- Hooks called from index.html ----
  function onOpen(id) {
    document.querySelectorAll('#' + id + ' canvas.sig-pad').forEach(KSig.setup);
    if (id === 'growerdec') { if (!$('gdLines').children.length || !$('gdDocket').value) resetDeclaration(); else fillLotSelects(); if (pinSession && !$('gdSignatory').value) $('gdSignatory').value = pinSession.name; refreshLots(); }
    if (id === 'ica30harvest') { if (!$('ihLot').value) $('ihLot').value = 'H-' + ymdCompact() + '-' + hhmm(); harvestChanged(); }
    if (id === 'ica30training') { if (!$('itSession').value) resetTraining(); }
  }

  function check(type, form) {
    if (type === 'growerdec') {
      const lines = collectLines();
      if (!lines.length) return 'Add at least one line of avocados.';
      if (!KSig.has($('gdSignature'))) return 'Please sign the declaration before saving.';
    }
    if (type === 'ica30training') {
      if (!KSig.has($('itControllerSig'))) return 'The Certification Controller must sign before saving.';
      const people = collectAttendees();
      if (!people.length) return 'Tap "Add name" and add at least one person.';
      const seen = {};
      for (let i = 0; i < people.length; i++) {
        const p = people[i];
        if (!p.name) return 'Person ' + (i + 1) + ': enter their name.';
        if (!p.signed) return p.name + ' must sign before saving.';
        const k = p.name.toLowerCase();
        if (seen[k]) return p.name + ' is listed twice.';
        seen[k] = true;
      }
    }
    if (type === 'visitor') {
      const phone = String(form.elements['phone'].value || '').trim();
      if (!/^[0-9+ ]+$/.test(phone) || phone.replace(/\D/g, '').length < 6) return 'Enter the visitor\'s phone number (numbers only).';
      if (!KSig.has($('visitorSignature'))) return 'The visitor must sign before saving.';
    }
    return '';
  }

  let lastRecord = null;
  function addFields(type, form, record) {
    if (type === 'growerdec') {
      record.lines = collectLines();
      record.signature = KSig.data($('gdSignature'));
      record.date = record.deliveryDate;
      try { localStorage.setItem('kinaginIcaPacker', JSON.stringify({ name: record.packerName, ip: record.packerIp })); } catch (e) {}
    }
    if (type === 'ica30harvest') {
      const h = hoursBetween(record.harvestDate, record.harvestTime, record.storageDate, record.storageTime);
      record.hoursToStorage = h === null ? '' : h;
      record.date = record.harvestDate;
    }
    if (type === 'ica30training') {
      record.controllerSignature = KSig.data($('itControllerSig'));
      record.attendees = collectAttendees().map(function (p) { return { name: p.name, signature: KSig.data(p.canvas) }; });
      record.attendeeCount = record.attendees.length;
      record.date = record.trainingDate;
    }
    if (type === 'visitor') {
      record.phone = String(record.phone || '').replace(/[^0-9+ ]/g, '').trim();
      record.visitorSignature = KSig.data($('visitorSignature'));
    }
    if (type === 'growerdec' || type === 'ica30training') lastRecord = record;
  }

  function afterSave(type) {
    if (type === 'growerdec') resetDeclaration();
    if (type === 'ica30harvest') { $('ihLot').value = 'H-' + ymdCompact() + '-' + hhmm(); harvestChanged(); }
    if (type === 'ica30training') resetTraining();
    if (type === 'visitor') KSig.clear($('visitorSignature'));
  }

  // ---- Printable views (Print / PDF) ----
  const PRINT_CSS = 'body{font-family:Arial,Helvetica,sans-serif;color:#000;margin:24px;font-size:13px}h1{text-align:center;font-size:20px;margin:0 0 4px}' +
    '.docket{text-align:right;font-weight:bold}table{border-collapse:collapse;width:100%;margin:8px 0}td,th{border:1px solid #000;padding:5px 6px;vertical-align:top}' +
    'th{background:#eee;font-size:12px}.box{display:inline-block;border-bottom:1px solid #000;min-width:180px;padding:0 4px;font-weight:bold}' +
    'ul{margin:4px 0 8px 18px}img.sig{max-height:70px;max-width:260px}.foot{margin-top:24px;font-size:11px;color:#333;display:flex;justify-content:space-between}' +
    '.tick{font-weight:bold}@media print{button{display:none}}';
  function niceYmd(v) { const m = String(v || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? (+m[3]) + '/' + (+m[2]) + '/' + m[1] : esc(v || ''); }
  function sigImg(src) { return src && /^(data:image|https:)/.test(String(src)) ? '<img class="sig" src="' + esc(src) + '">' : ''; }

  function declarationHtml(r) {
    const lines = (r.lines || []).slice();
    while (lines.length < 5) lines.push({});
    const tick = function (v) { return v === 'Yes' ? '<span class="tick">&#10004;</span> ' : '&#9744; '; };
    return '<!doctype html><html><head><meta charset="utf-8"><title>Grower Declaration ' + esc(r.docketNo) + '</title><style>' + PRINT_CSS + '</style></head><body>' +
      '<button onclick="window.print()">Print / Save as PDF</button><div class="docket">Docket No: ' + esc(r.docketNo) + '</div>' +
      '<h1>GROWER DECLARATION</h1>' +
      '<p>I <span class="box">' + esc(r.signatoryName) + '</span> (full printed name)</p>' +
      '<p>an authorised signatory of – <span class="box">' + esc(r.growerBusiness) + '</span></p>' +
      '<p>Interstate Product (IP) No <span class="box">' + esc(r.growerIp) + '</span></p>' +
      '<p>Hereby declare that the avocados listed below and delivered to - <span class="box">' + esc(r.packerName) + '</span> (Business name)</p>' +
      '<p>Interstate Product (IP) No <span class="box">' + esc(r.packerIp) + '</span></p>' +
      '<p>on - <span class="box">' + niceYmd(r.deliveryDate) + '</span> (date)</p>' +
      '<p>for grading, packing, post-harvest inspection and certification under ICA operational Procedure ICA-30 (Hard Condition of Avocados) were – </p>' +
      '<ul style="list-style:none"><li>' + tick(r.stmtAccredited) + 'harvested by a business holding current accreditation under Part A of Operational Procedure ICA-30;</li>' +
      '<li>' + tick(r.stmtInspected) + 'inspected at harvest, verified to be in a hard condition and stored in secure conditions within 24 hours;</li></ul>' +
      '<p>The identity of the avocados to be certified – </p>' +
      '<table><tr><th>Date of Harvest</th><th>Cultivar</th><th>Block Reference Code or Number</th><th>Harvest Container Identification Number/s</th><th>Number and Type of Harvest Containers</th><th>Description of Storage Conditions</th></tr>' +
      lines.map(function (l) { return '<tr><td>' + (l.harvestDate ? niceYmd(l.harvestDate) : '&nbsp;') + '</td><td>' + esc(l.cultivar || '') + '</td><td>' + esc(l.blockRef || '') + '</td><td>' + esc(l.containerIds || '') + '</td><td>' + esc(l.containerCount || '') + '</td><td>' + esc(l.storage || '') + '</td></tr>'; }).join('') +
      '</table>' +
      '<p>Additional Comments (note any non-conformance detected at grading and packing):</p><table><tr><td style="height:60px">' + esc(r.comments || '') + '</td></tr></table>' +
      '<p>' + tick(r.stmtAuthorised) + 'I am authorised to sign on behalf of the business and the information given above is to the best of my knowledge true and correct in every particular.</p>' +
      '<table><tr><td style="width:15%">Signature</td><td>' + sigImg(r.signature) + '</td><td style="width:25%">' + niceYmd(r.signDate) + ' (date)</td></tr></table>' +
      '<div class="foot"><span>Date: 2 March 2020</span><span>Revision: 0</span><span>FM064</span></div></body></html>';
  }

  function trainingHtml(r) {
    const people = r.attendees || [];
    return '<!doctype html><html><head><meta charset="utf-8"><title>Picker Training ' + esc(r.sessionId) + '</title><style>' + PRINT_CSS + '</style></head><body>' +
      '<button onclick="window.print()">Print / Save as PDF</button><div class="docket">Session ID: ' + esc(r.sessionId) + '</div>' +
      '<h1>ICA-30 PICKER TRAINING REGISTER</h1>' +
      '<table><tr><th>Business name</th><td>' + esc(r.businessName) + '</td><th>IP No</th><td>' + esc(r.businessIp) + '</td></tr>' +
      '<tr><th>Training date</th><td>' + niceYmd(r.trainingDate) + '</td><th>Training type</th><td>' + esc(r.trainingType) + '</td></tr>' +
      '<tr><th>Details</th><td colspan="3">' + esc(r.trainingDetails || '') + '</td></tr></table>' +
      '<table><tr><th>#</th><th>Employee name</th><th>Employee signature</th></tr>' +
      people.map(function (p, i) { return '<tr><td>' + (i + 1) + '</td><td>' + esc(p.name) + '</td><td>' + sigImg(p.signature) + '</td></tr>'; }).join('') + '</table>' +
      '<table><tr><th>Certification Controller</th><td>' + esc(r.controllerName) + '</td><th>Signature</th><td>' + sigImg(r.controllerSignature) + '</td></tr></table>' +
      '</body></html>';
  }

  function openPrint(r) {
    if (!r) return null;
    const html = r.type === 'growerdec' ? declarationHtml(r) : r.type === 'ica30training' ? trainingHtml(r) : '';
    if (!html) return null;
    const w = window.open('', '_blank');
    if (!w) { showToast('Allow pop-ups for this app to print.'); return null; }
    w.document.open(); w.document.write(html); w.document.close();
    return w;
  }
  function printLast() { return openPrint(lastRecord); }
  function printRecord(id) {
    const r = loadRecords().filter(function (x) { return String(x.id) === String(id); })[0];
    return openPrint(r);
  }
  function recordExtra(r) {
    let h = '';
    if (r.type === 'growerdec') h += 'Docket: ' + esc(r.docketNo) + ' &bull; Delivered to: ' + esc(r.packerName) + '<br>';
    if (r.type === 'ica30harvest') h += 'Lot: ' + esc(r.lotRef) + ' &bull; Block ' + esc(r.blockRef) + ' &bull; ' + esc(r.hoursToStorage) + ' h to storage<br>';
    if (r.type === 'ica30training') h += 'Session: ' + esc(r.sessionId) + ' &bull; ' + esc((r.attendees || []).length) + ' people<br>';
    if (r.type === 'growerdec' || r.type === 'ica30training') h += '<button type="button" class="ghost" style="width:auto;padding:6px 10px;margin:4px 0;" onclick="Ica30.printRecord(\'' + esc(r.id) + '\')">Print / PDF</button><br>';
    return h;
  }

  window.Ica30 = { onOpen: onOpen, check: check, addFields: addFields, afterSave: afterSave, harvestChanged: harvestChanged,
    addLine: addLine, addAttendee: addAttendee, printLast: printLast, printRecord: printRecord, recordExtra: recordExtra,
    hoursBetween: hoursBetween, declarationHtml: declarationHtml, trainingHtml: trainingHtml, refreshLots: refreshLots };

  // The visitor form is open (no PIN), so set its signature pad up once the page is ready.
  document.querySelectorAll('#visitor canvas.sig-pad').forEach(KSig.setup);
})();
