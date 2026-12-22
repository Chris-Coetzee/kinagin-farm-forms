// Kinagin Farm Forms – Machinery Pre-start (version 15, Dec 2026) and open machinery faults.
// Workers check a machine before use (OK / Fault / N/A for 8 items). A Fault opens a fault on the Machinery Faults tab.
// The Machinery Service form lists the open faults of the chosen machine so they can be ticked "Fixed in this service".
// Uses the main script's globals: getAssets, findAsset, groupedAssetOptions, pickedAsset, SVC, esc, loadRecords,
// localDateString, getSyncUrl, getSyncToken, jsonp, noteKeyReply, applyMeter, setRequired.
(function () {
  'use strict';

  const ITEMS = [
    ['oil', 'Oil & coolant levels'], ['leaks', 'Fuel & hydraulic leaks'], ['tyres', 'Tyres, tracks & wheels'],
    ['brakes', 'Brakes & steering'], ['lights', 'Lights, beacons & horn'], ['guards', 'Guards, PTO & seatbelt'],
    ['attachments', 'Attachments & hitches'], ['extinguisher', 'Fire extinguisher']
  ];
  const MINOR = 'Safe to use (minor fault)';
  const UNSAFE = 'Unsafe — tagged out (do not use)';
  const FAULTS_KEY = 'kinaginFaults';
  const FAULT_REPAIR = 'Fault repair';

  const $ = (id) => document.getElementById(id);

  // ---- Fault list kept on the phone (downloaded with ?action=faults) ----
  function loadFaultCache() {
    try { return JSON.parse(localStorage.getItem(FAULTS_KEY) || 'null'); } catch (e) { return null; }
  }

  function faultIdFor(date) {
    const ymd = String(date || localDateString()).replace(/-/g, '');
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let s = '';
    for (let i = 0; i < 5; i++) s += chars[Math.floor(Math.random() * chars.length)];
    return 'FLT-' + ymd + '-' + s;
  }

  function fixedByLocalServices() {
    const fixed = {};
    loadRecords().forEach(function (r) {
      if (r.type !== 'service' || r.syncStatus === 'rejected') return;
      (Array.isArray(r.fixedFaultIds) ? r.fixedFaultIds : []).forEach(function (id) { fixed[String(id)] = r; });
    });
    return fixed;
  }

  /** All open faults: the Sheet's list, plus faults from pre-starts saved on this phone that the Sheet has not sent back yet,
   *  minus faults fixed by a Machinery Service saved on this phone or marked Fixed in the Sheet. */
  function openFaults() {
    const cache = loadFaultCache();
    const fixed = fixedByLocalServices();
    ((cache && cache.fixedIds) || []).forEach(function (id) { fixed[String(id)] = true; });
    const known = {};
    const out = [];
    ((cache && cache.faults) || []).forEach(function (f) {
      if (!f || !f.faultId) return;
      known[f.faultId] = true;
      if (!fixed[f.faultId]) out.push(f);
    });
    loadRecords().forEach(function (r) {
      if (r.type !== 'prestart' || !r.faultId || known[r.faultId] || fixed[r.faultId] || r.syncStatus === 'rejected') return;
      known[r.faultId] = true;
      out.push({ faultId: r.faultId, status: 'Open', severity: r.prestartStatus === 'Tagged out' ? 'Tagged out' : 'Minor fault',
        reportedDate: r.date || '', assetId: r.assetId || '', machine: r.assetName || '', reportedBy: r.operator || r.completedBy || '',
        faultItems: r.faultItems || '', description: r.faultDescription || '', photo: '', local: true });
    });
    out.sort(function (a, b) { return String(a.reportedDate).localeCompare(String(b.reportedDate)) || String(a.faultId).localeCompare(String(b.faultId)); });
    return out;
  }

  function openFaultsFor(assetId) {
    const key = String(assetId || '').toLowerCase();
    if (!key) return [];
    return openFaults().filter(function (f) { return String(f.assetId || '').toLowerCase() === key; });
  }

  function isTaggedOut(f) { return /tagged/i.test(String(f.severity || '')); }

  function niceDay(ymd) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(ymd || ''));
    return m ? m[3] + '/' + m[2] + '/' + m[1] : String(ymd || '');
  }

  let faultsRefreshing = false;
  async function refreshFaults() {
    const url = getSyncUrl();
    if (!url || faultsRefreshing) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    faultsRefreshing = true;
    try {
      const token = getSyncToken();
      const params = token ? { action: 'faults', token: token } : { action: 'faults' };
      const query = 'action=faults' + (token ? '&token=' + encodeURIComponent(token) : '');
      let data = null;
      try {
        const res = await fetch(url + (url.indexOf('?') === -1 ? '?' : '&') + query);
        data = JSON.parse(await res.text());
      } catch (e) {
        try { data = await jsonp(url, params, 15000); } catch (e2) { data = null; }
      }
      if (typeof noteKeyReply === 'function') noteKeyReply(data);
      // An older script (before version 15) answers without faults: keep what the phone has.
      if (data && data.status === 'ok' && Array.isArray(data.faults)) {
        try {
          localStorage.setItem(FAULTS_KEY, JSON.stringify({ url: url, faults: data.faults, fixedIds: Array.isArray(data.fixedIds) ? data.fixedIds : [], fetchedAt: Date.now() }));
        } catch (e) {}
        refreshViews();
      }
    } finally {
      faultsRefreshing = false;
    }
  }

  function refreshViews() {
    const pre = $('prestart');
    if (pre && pre.classList.contains('active')) prestartAssetChanged();
    const svc = $('service');
    if (svc && svc.classList.contains('active')) renderServiceFaults();
  }

  // ---- Machinery Pre-start form ----
  function renderChecklist() {
    const box = $('prestartChecklist');
    if (!box || box.dataset.built) return;
    box.innerHTML = ITEMS.map(function (it) {
      return '<div class="ps-row" data-item="' + it[0] + '"><div class="ps-label">' + esc(it[1]) + '</div><div class="ps-btns" role="group" aria-label="' + esc(it[1]) + '">' +
        ['OK', 'Fault', 'N/A'].map(function (v) {
          return '<button type="button" class="ps-btn ps-' + (v === 'N/A' ? 'na' : v.toLowerCase()) + '" data-item="' + it[0] + '" data-value="' + v + '" aria-pressed="false" onclick="Prestart.mark(this)">' + v + '</button>';
        }).join('') + '</div></div>';
    }).join('');
    box.dataset.built = '1';
  }

  function mark(btn) {
    const row = btn.closest('.ps-row');
    row.querySelectorAll('.ps-btn').forEach(function (b) {
      const on = b === btn;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    row.classList.remove('ps-missing');
    row.dataset.value = btn.dataset.value;
    updateFaultBox();
  }

  function checks() {
    const out = {};
    document.querySelectorAll('#prestartChecklist .ps-row').forEach(function (row) { out[row.dataset.item] = row.dataset.value || ''; });
    return out;
  }

  function faultItems() {
    const c = checks();
    return ITEMS.filter(function (it) { return c[it[0]] === 'Fault'; }).map(function (it) { return it[1]; });
  }

  function updateFaultBox() {
    const any = faultItems().length > 0;
    const box = $('prestartFaultBox');
    if (box) box.style.display = any ? '' : 'none';
    setRequired($('prestartFaultDesc'), any);
    if (!any) {
      const photo = document.querySelector('#prestart input[type="file"]');
      if (photo && photo.value) { photo.value = ''; const pv = $('prestartPreview'); if (pv) { pv.style.display = 'none'; pv.src = ''; } }
    }
    document.querySelectorAll('input[name="operatingStatus"]').forEach(function (r) { r.required = any; });
  }

  function fillPrestartAssets() {
    const select = $('prestartAsset');
    if (!select) return;
    const previous = select.value;
    const assets = getAssets().filter(function (a) { return SVC.isSelectable(a); });
    select.innerHTML = '<option value="">Select vehicle or machine</option>' + groupedAssetOptions(assets);
    if (previous && Array.prototype.some.call(select.options, function (o) { return o.value === previous; })) select.value = previous;
    prestartAssetChanged();
  }

  function faultLineHtml(f, withTick) {
    const tagged = isTaggedOut(f);
    return '<div class="fault-line' + (tagged ? ' tagged' : '') + '" data-fault="' + esc(f.faultId) + '">' +
      '<div class="fault-head"><span class="fault-id">' + esc(f.faultId) + '</span> ' +
      (tagged ? '<span class="tagged-badge">TAGGED OUT</span> ' : '<span class="minor-badge">Minor fault</span> ') +
      '<span class="fault-date">' + esc(niceDay(f.reportedDate)) + '</span>' +
      (f.reportedBy ? ' &bull; ' + esc(f.reportedBy) : '') + (f.local ? ' <small>(saved on this phone)</small>' : '') + '</div>' +
      (f.faultItems ? '<div><strong>Fault:</strong> ' + esc(f.faultItems) + '</div>' : '') +
      (f.description ? '<div>' + esc(f.description) + '</div>' : '') +
      (withTick ? '<label class="fault-tick"><input type="checkbox" class="fixed-fault" data-fault="' + esc(f.faultId) + '"> Fixed in this service</label>' : '') +
      '</div>';
  }

  function prestartAssetChanged() {
    const asset = pickedAsset($('prestartAsset'));
    applyMeter(asset, $('prestartKmBox'), $('prestartHoursBox'), $('prestartKm'), $('prestartHours'), $('prestartReadingNote'));
    // Pre-start readings stay optional even when the machine has a meter.
    setRequired($('prestartKm'), false);
    setRequired($('prestartHours'), false);
    $('prestartKmBox').querySelector('label').textContent = 'Odometer, km (optional)';
    $('prestartHoursBox').querySelector('label').textContent = 'Engine hours (optional)';
    const box = $('prestartFaultBanner');
    if (!box) return;
    const faults = asset ? openFaultsFor(asset.id) : [];
    if (!faults.length) { box.style.display = 'none'; box.innerHTML = ''; return; }
    const tagged = faults.some(isTaggedOut);
    box.className = 'service-warn' + (tagged ? ' overdue' : '');
    box.innerHTML = '<strong>' + (tagged ? '⛔ TAGGED OUT – do not use this machine until it is fixed' : '⚠ Open faults on this machine') + '</strong>' +
      '<p class="note" style="margin:4px 0;">' + esc(asset.name) + ' has ' + faults.length + ' open fault' + (faults.length === 1 ? '' : 's') + '. Tell the manager before using it.</p>' +
      faults.map(function (f) { return faultLineHtml(f, false); }).join('');
    box.style.display = 'block';
  }

  function onOpen(id) {
    if (id !== 'prestart') return;
    renderChecklist();
    fillPrestartAssets();
    updateFaultBox();
    refreshFaults();
  }

  function reset() {
    document.querySelectorAll('#prestartChecklist .ps-row').forEach(function (row) {
      delete row.dataset.value;
      row.classList.remove('ps-missing');
      row.querySelectorAll('.ps-btn').forEach(function (b) { b.classList.remove('on'); b.setAttribute('aria-pressed', 'false'); });
    });
    updateFaultBox();
    const banner = $('prestartFaultBanner');
    if (banner) { banner.style.display = 'none'; banner.innerHTML = ''; }
    fillPrestartAssets();
  }

  function check(type, form) {
    if (type !== 'prestart') return '';
    const asset = pickedAsset(form.elements['assetPick']);
    if (!asset) return 'Choose the vehicle or machine.';
    if (form.elements['date'].value > localDateString()) return 'The pre-start date cannot be in the future.';
    const fmt = typeof readingFormatProblem === 'function' ? readingFormatProblem(form) : '';
    if (fmt) return fmt;
    const c = checks();
    const missing = ITEMS.filter(function (it) { return !c[it[0]]; });
    document.querySelectorAll('#prestartChecklist .ps-row').forEach(function (row) { row.classList.toggle('ps-missing', !c[row.dataset.item]); });
    if (missing.length) {
      const first = document.querySelector('#prestartChecklist .ps-row.ps-missing');
      if (first && first.scrollIntoView) first.scrollIntoView({ block: 'center' });
      return 'Mark every check item OK, Fault or N/A. Not marked yet: ' + missing.map(function (it) { return it[1]; }).join(', ') + '.';
    }
    const faults = faultItems();
    if (faults.length) {
      if (!String(form.elements['faultDescription'].value || '').trim()) return 'Describe the fault.';
      const status = form.querySelector('input[name="operatingStatus"]:checked');
      if (!status) return 'Choose whether the machine is safe to use or unsafe (tagged out).';
    }
    return '';
  }

  function addFields(type, form, record) {
    if (type !== 'prestart') return;
    const pick = record.assetPick || '';
    delete record.assetPick;
    const asset = pick.indexOf('asset:') === 0 ? findAsset(pick.slice(6)) : null;
    record.assetId = asset ? asset.id : '';
    record.assetName = asset ? asset.name : '';
    record.equipment = record.assetName;
    const c = checks();
    record.checks = c;
    record.checkResults = ITEMS.map(function (it) { return it[1] + ': ' + (c[it[0]] || ''); }).join('; ');
    const faults = faultItems();
    record.faultItems = faults.join('; ');
    if (faults.length) {
      const status = form.querySelector('input[name="operatingStatus"]:checked');
      record.operatingStatus = status ? status.value : MINOR;
      record.prestartStatus = record.operatingStatus === UNSAFE ? 'Tagged out' : 'Minor fault';
      record.faultDescription = String(record.faultDescription || '').trim();
      record.faultId = faultIdFor(record.date);
    } else {
      record.operatingStatus = 'Safe to use';
      record.prestartStatus = 'Safe to use';
      record.faultDescription = '';
      record.faultId = '';
      delete record.photo;
    }
  }

  // ---- Open faults on the Machinery Service form ----
  function renderServiceFaults() {
    const box = $('serviceFaultsBox');
    if (!box) return;
    const asset = pickedAsset($('serviceAsset'));
    const faults = asset ? openFaultsFor(asset.id) : [];
    // Keep ticks already made for the same machine.
    const ticked = Array.prototype.map.call(box.querySelectorAll('input.fixed-fault:checked'), function (b) { return b.dataset.fault; });
    if (!faults.length) { box.style.display = 'none'; box.innerHTML = ''; return; }
    const tagged = faults.some(isTaggedOut);
    box.className = 'service-warn open-faults' + (tagged ? ' overdue' : '');
    box.innerHTML = '<strong>' + (tagged ? '⛔ ' : '⚠ ') + 'Open faults on ' + esc(asset.name) + ' (' + faults.length + ')</strong>' +
      '<p class="note" style="margin:4px 0;">Tick each fault that was fixed in this service. Unticked faults stay open.</p>' +
      faults.map(function (f) { return faultLineHtml(f, true); }).join('');
    box.querySelectorAll('input.fixed-fault').forEach(function (b) { if (ticked.indexOf(b.dataset.fault) !== -1) b.checked = true; });
    box.style.display = 'block';
  }

  function serviceFixedFaults() {
    const box = $('serviceFaultsBox');
    if (!box) return [];
    return Array.prototype.map.call(box.querySelectorAll('input.fixed-fault:checked'), function (b) { return b.dataset.fault; });
  }

  function addServiceFields(record) {
    const ids = serviceFixedFaults();
    record.fixedFaultIds = ids;
    record.faultsFixed = ids.join('; ');
  }

  function checkService(form) {
    const ids = serviceFixedFaults();
    if (!ids.length) return '';
    return '';
  }

  window.Prestart = {
    ITEMS: ITEMS, FAULT_REPAIR: FAULT_REPAIR, MINOR: MINOR, UNSAFE: UNSAFE,
    mark: mark, checks: checks, onOpen: onOpen, reset: reset, check: check, addFields: addFields,
    prestartAssetChanged: prestartAssetChanged, fillPrestartAssets: fillPrestartAssets,
    openFaults: openFaults, openFaultsFor: openFaultsFor, refreshFaults: refreshFaults,
    renderServiceFaults: renderServiceFaults, serviceFixedFaults: serviceFixedFaults, addServiceFields: addServiceFields,
    checkService: checkService, faultIdFor: faultIdFor
  };

  if (typeof document !== 'undefined') {
    window.addEventListener('online', function () { refreshFaults(); });
    document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') refreshFaults(); });
    const start = function () { renderChecklist(); refreshFaults(); };
    if (window.kinaginFarmConfigReady && window.kinaginFarmConfigReady.then) window.kinaginFarmConfigReady.then(start); else start();
  }
})();
