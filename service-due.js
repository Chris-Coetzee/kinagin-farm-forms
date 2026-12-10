/*
 * Kinagin Farm Forms – service due calculation (servicing, Dec 2026).
 * Used by the app (index.html) and the report (report.html). The block between the
 * SHARED markers is copied word for word into GoogleAppsScript.js so the phone, the report
 * and the Google Sheet all work out "OK / Due soon / Overdue" the same way.
 * tests/apps-script.test.js fails if the two copies differ.
 */
(function (global) {
  'use strict';
  // ==== SERVICE-DUE SHARED START ====
  // Whichever comes first (days, km or hours) sets the status. Blank intervals = not tracked yet.
  var SERVICE_DEFAULTS = { soonDays: 14, soonKm: 250, soonHours: 25 };
  var SERVICE_STATUS_ORDER = { 'Overdue': 0, 'Due soon': 1, 'Needs reading': 2, 'OK': 3, 'No interval': 4 };

  function svcPad(n) { return ('0' + n).slice(-2); }

  function svcNum(v) {
    if (v === null || v === undefined) return null;
    if (typeof v === 'number') return isFinite(v) ? v : null;
    var s = String(v).replace(/[,\s]/g, '').replace(/(km|hrs|hr|h)$/i, '');
    if (s === '') return null;
    var n = Number(s);
    return isFinite(n) ? n : null;
  }

  function svcYmd(v) {
    if (v === null || v === undefined || v === '') return '';
    if (Object.prototype.toString.call(v) === '[object Date]') {
      if (isNaN(v.getTime())) return '';
      return v.getFullYear() + '-' + svcPad(v.getMonth() + 1) + '-' + svcPad(v.getDate());
    }
    var s = String(v).trim();
    var m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
    if (m) return m[1] + '-' + svcPad(m[2]) + '-' + svcPad(m[3]);
    m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(s); // d/m/yyyy, as typed in Australia
    if (m) return m[3] + '-' + svcPad(m[2]) + '-' + svcPad(m[1]);
    return '';
  }

  function svcDayNo(ymd) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd || '');
    if (!m) return null;
    return Math.round(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / 86400000);
  }

  function svcAddDays(ymd, days) {
    var n = svcDayNo(ymd);
    if (n === null) return '';
    var d = new Date((n + Math.round(days)) * 86400000);
    return d.getUTCFullYear() + '-' + svcPad(d.getUTCMonth() + 1) + '-' + svcPad(d.getUTCDate());
  }

  function svcNiceDate(ymd) {
    var n = svcDayNo(ymd);
    if (n === null) return ymd || '';
    var d = new Date(n * 86400000);
    var months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return d.getUTCDate() + ' ' + months[d.getUTCMonth()] + ' ' + d.getUTCFullYear();
  }

  function svcFmt(n) {
    var r = Math.round(Math.abs(n) * 10) / 10;
    var parts = String(r).split('.');
    parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return parts.join('.');
  }

  function svcSettings(raw) {
    raw = raw || {};
    var out = {};
    ['soonDays', 'soonKm', 'soonHours'].forEach(function (k) {
      var n = svcNum(raw[k]);
      out[k] = n !== null && n >= 0 ? n : SERVICE_DEFAULTS[k];
    });
    return out;
  }

  function svcItem(dim, left, soon, next) {
    var state = left < 0 ? 'overdue' : (left <= soon ? 'soon' : 'ok');
    var text;
    if (dim === 'days') {
      var dd = Math.abs(left) === 1 ? ' day' : ' days';
      if (left < 0) text = 'overdue by ' + Math.abs(left) + dd + ' (was due ' + svcNiceDate(next) + ')';
      else if (left === 0) text = 'due today';
      else text = 'due in ' + left + dd + ' (' + svcNiceDate(next) + ')';
    } else {
      var unit = dim === 'km' ? ' km' : ' h';
      if (left < 0) text = 'overdue by ' + svcFmt(left) + unit;
      else if (left === 0) text = 'due now (at ' + svcFmt(next) + unit + ')';
      else text = 'due in ' + svcFmt(left) + unit;
    }
    return { dim: dim, left: left, next: next, state: state, text: text, urgency: left / Math.max(soon, 1) };
  }

  // row: { intervalDays, intervalKm, intervalHours, lastDate, lastKm, lastHours, currentKm, currentHours }
  // today: 'yyyy-mm-dd'. Returns next due, what is left, status and a plain-words reason.
  function svcCompute(row, settings, today) {
    var s = svcSettings(settings);
    var out = { nextDate: '', nextKm: null, nextHours: null, daysLeft: null, kmLeft: null, hoursLeft: null, status: 'No interval', reason: '', items: [] };
    var iDays = svcNum(row.intervalDays), iKm = svcNum(row.intervalKm), iHours = svcNum(row.intervalHours);
    var tracked = false;
    var missing = [];
    if (iDays !== null && iDays > 0) {
      tracked = true;
      var last = svcYmd(row.lastDate);
      if (last) {
        out.nextDate = svcAddDays(last, iDays);
        var t = svcDayNo(svcYmd(today));
        if (t !== null) {
          out.daysLeft = svcDayNo(out.nextDate) - t;
          out.items.push(svcItem('days', out.daysLeft, s.soonDays, out.nextDate));
        }
      } else missing.push('last service date');
    }
    [['km', iKm, 'lastKm', 'currentKm', 'nextKm', 'kmLeft', s.soonKm, 'km'],
     ['hours', iHours, 'lastHours', 'currentHours', 'nextHours', 'hoursLeft', s.soonHours, 'hours']].forEach(function (d) {
      if (d[1] === null || d[1] <= 0) return;
      tracked = true;
      var lastVal = svcNum(row[d[2]]);
      if (lastVal === null) { missing.push('last service ' + d[7]); return; }
      out[d[4]] = Math.round((lastVal + d[1]) * 10) / 10;
      var cur = svcNum(row[d[3]]);
      if (cur === null) { missing.push('current ' + d[7]); return; }
      out[d[5]] = Math.round((out[d[4]] - cur) * 10) / 10;
      out.items.push(svcItem(d[0], out[d[5]], d[6], out[d[4]]));
    });
    if (!tracked) return out;
    if (!out.items.length) {
      out.status = 'Needs reading';
      out.reason = 'Enter the ' + missing.join(' and ');
      return out;
    }
    out.items.sort(function (a, b) { return a.urgency - b.urgency; });
    var worst = out.items.some(function (i) { return i.state === 'overdue'; }) ? 'Overdue'
      : (out.items.some(function (i) { return i.state === 'soon'; }) ? 'Due soon' : 'OK');
    out.status = worst;
    var flagged = out.items.filter(function (i) { return i.state !== 'ok'; });
    out.reason = (flagged.length ? flagged : [out.items[0]]).map(function (i) { return i.text; }).join('; ');
    return out;
  }

  function svcMessage(row, result) {
    var who = String(row.assetName || row.assetId || '').trim();
    if (row.assetId && who !== String(row.assetId)) who += ' (' + row.assetId + ')';
    return who + ': ' + (row.serviceType || 'Service') + ' ' + result.reason;
  }
  // ==== SERVICE-DUE SHARED END ====

  // ---- Phone and report helpers (not needed in the Apps Script) ----
  function yes(v) { return /^(y|yes|true|1|x)$/i.test(String(v === undefined || v === null ? '' : v).trim()); }

  function normMeter(v) {
    var s = String(v || '').trim().toLowerCase();
    if (/^(km|kms|odometer|odo)$/.test(s)) return 'km';
    if (/^(h|hr|hrs|hour|hours|engine hours)$/.test(s)) return 'hours';
    return 'none';
  }

  // Register status rule (agreed Dec 2026): Active and Under Repair can be picked;
  // Scrap Yard, Stolen and Not Active are hidden. A filled-in Selectable column wins.
  function isSelectable(asset) {
    var sel = String(asset.selectable === undefined || asset.selectable === null ? '' : asset.selectable).trim();
    if (sel) return yes(sel);
    var st = String(asset.status || '').trim().toLowerCase();
    return st === '' || st === 'active' || st === 'under repair';
  }

  // A record's readings as flat pseudo-records. A diesel-trailer fill can feed several machines: every
  // destination line with a reading counts, as well as the record's own asset.
  function expandReadings(records) {
    var out = [];
    (records || []).forEach(function (rec) {
      out.push(rec);
      if (rec && rec.type === 'fuel' && Array.isArray(rec.destinations)) {
        rec.destinations.forEach(function (d) {
          if (!d || !d.assetId || d.reading === null || d.reading === undefined || d.reading === '') return;
          out.push({ type: 'fuel', assetId: d.assetId, date: rec.date,
            odometer: d.unit === 'km' ? d.reading : '', engineHours: d.unit === 'km' ? '' : d.reading });
        });
      }
    });
    return out;
  }

  // Highest km / hours known for an asset: the schedule's current reading, the Current Readings tab, or a newer reading
  // from a fuel or service record on this phone (also ones not synced yet).
  // readings (optional) = the Current Readings tab: [{ assetId, km, hours, date, source }]
  function latestReadings(assetId, schedule, records, readings) {
    var id = String(assetId || '').toLowerCase();
    var best = { km: null, hours: null, kmFrom: '', hoursFrom: '' };
    function take(kind, value, from) {
      var n = svcNum(value);
      if (n === null) return;
      if (best[kind] === null || n > best[kind]) { best[kind] = n; best[kind + 'From'] = from; }
    }
    (schedule || []).forEach(function (r) {
      if (String(r.assetId || '').toLowerCase() !== id) return;
      take('km', r.currentKm, r.readingSource ? r.readingSource + (r.readingDate ? ' ' + svcNiceDate(svcYmd(r.readingDate)) : '') : 'Service Schedule');
      take('hours', r.currentHours, r.readingSource ? r.readingSource + (r.readingDate ? ' ' + svcNiceDate(svcYmd(r.readingDate)) : '') : 'Service Schedule');
    });
    (readings || []).forEach(function (r) {
      if (String(r.assetId || '').toLowerCase() !== id) return;
      var from = (r.source || 'Current Readings') + (r.date ? ' ' + svcNiceDate(svcYmd(r.date)) : '');
      take('km', r.km, from);
      take('hours', r.hours, from);
    });
    expandReadings(records).forEach(function (rec) {
      if ((rec.type !== 'fuel' && rec.type !== 'service') || String(rec.assetId || '').toLowerCase() !== id) return;
      var from = (rec.type === 'fuel' ? 'refuel' : 'service') + ' ' + svcNiceDate(svcYmd(rec.date));
      take('km', rec.odometer, from);
      take('hours', rec.engineHours, from);
    });
    return best;
  }

  // Schedule rows for one asset with the newest readings (and, for service records saved on this
  // phone, the newest last-service) laid over the cached Sheet values.
  function overlayRecords(schedule, records) {
    var rows = (schedule || []).map(function (r) {
      var c = {};
      Object.keys(r).forEach(function (k) { c[k] = r[k]; });
      return c;
    });
    var byAsset = {};
    rows.forEach(function (r) { (byAsset[String(r.assetId || '').toLowerCase()] = byAsset[String(r.assetId || '').toLowerCase()] || []).push(r); });
    expandReadings(records).forEach(function (rec) {
      if (rec.type !== 'fuel' && rec.type !== 'service') return;
      var list = byAsset[String(rec.assetId || '').toLowerCase()];
      if (!list) return;
      var km = svcNum(rec.odometer), hrs = svcNum(rec.engineHours), date = svcYmd(rec.date);
      list.forEach(function (r) {
        if (km !== null && (svcNum(r.currentKm) === null || km > svcNum(r.currentKm))) r.currentKm = km;
        if (hrs !== null && (svcNum(r.currentHours) === null || hrs > svcNum(r.currentHours))) r.currentHours = hrs;
        if (rec.type === 'service' && String(r.serviceType || '').trim().toLowerCase() === String(rec.serviceType || '').trim().toLowerCase()) {
          var lastNo = svcDayNo(svcYmd(r.lastDate));
          if (!date || lastNo === null || svcDayNo(date) >= lastNo) {
            r.lastDate = date || r.lastDate;
            r.lastKm = km !== null ? km : '';
            r.lastHours = hrs !== null ? hrs : '';
          }
        }
      });
    });
    return rows;
  }

  // Due / overdue items for a list of schedule rows, most urgent first.
  function dueList(schedule, settings, today, statuses) {
    statuses = statuses || ['Overdue', 'Due soon'];
    return (schedule || []).map(function (r) {
      return { row: r, result: svcCompute(r, settings, today) };
    }).filter(function (x) { return statuses.indexOf(x.result.status) !== -1; }).sort(function (a, b) {
      var s = SERVICE_STATUS_ORDER[a.result.status] - SERVICE_STATUS_ORDER[b.result.status];
      if (s) return s;
      var ua = a.result.items.length ? a.result.items[0].urgency : 0;
      var ub = b.result.items.length ? b.result.items[0].urgency : 0;
      return ua - ub;
    });
  }

  var api = {
    DEFAULTS: SERVICE_DEFAULTS,
    STATUS_ORDER: SERVICE_STATUS_ORDER,
    num: svcNum, ymd: svcYmd, addDays: svcAddDays, niceDate: svcNiceDate, fmt: svcFmt,
    settings: svcSettings, compute: svcCompute, message: svcMessage,
    yes: yes, normMeter: normMeter, isSelectable: isSelectable,
    latestReadings: latestReadings, overlayRecords: overlayRecords, dueList: dueList
  };
  global.KinaginService = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
