// Kinagin Farm Forms – training sessions: tick people from the Employees list (or add someone not on it), every
// person signs, and tick the topics covered. Used by the Training Register ('training') and the ICA-30 Picker
// Training Register ('ica30training'). Loaded after ica30.js (uses KSig and the main script's globals:
// getPeople, esc, localDateString, localDateTimeString, pad2).
(function () {
  'use strict';

  // Training topics. source = the standard that asks for the training; ref = where it is in that document.
  //  Freshcare: Food Safety & Quality Standard Edition 4.2 (Freshcare Ltd, Jan 2021).
  //  ICA-30:    Interstate Certification Assurance ICA-30 Hard Condition of Avocadoes v2.3 (Part A, pickers).
  //  Farm:      the farm's own topics (kept from the old Training Register list; not required by either standard).
  const TOPICS = [
    { id: 'fc-induction', source: 'Freshcare', ref: 'M3.2', label: 'Basic food safety induction (before starting work)' },
    { id: 'fc-health', source: 'Freshcare', ref: 'F10.1, F10.2', label: 'Food safety instructions: health status and reporting illness' },
    { id: 'fc-hygiene', source: 'Freshcare', ref: 'F10.1', label: 'Food safety instructions: personal hygiene and hand washing' },
    { id: 'fc-clothing', source: 'Freshcare', ref: 'F10.1', label: 'Food safety instructions: clothing, personal items, protective clothing and general behaviour' },
    { id: 'fc-chem-course', source: 'Freshcare', ref: 'F4.3, A-F4', label: 'Farm chemical users course (AHCCHM307 and AHCCHM304, or equivalent)' },
    { id: 'fc-chem-auth', source: 'Freshcare', ref: 'F4.3', label: 'Chemical storage, handling, application and disposal (authorised workers)' },
    { id: 'fc-allergen', source: 'Freshcare', ref: 'F7.1', label: 'Allergen identification and control (where allergens are identified)' },
    { id: 'fc-mgmt', source: 'Freshcare', ref: 'M3.1', label: 'Freshcare Food Safety & Quality 4.2 training (management representative)' },
    { id: 'ica-harvest', source: 'ICA-30', ref: '7.2.1, Attachment 2', label: 'ICA-30 harvest: hard condition avocados' },
    { id: 'ica-inspect', source: 'ICA-30', ref: '7.2.1, Attachment 2', label: 'ICA-30 inspection at harvest: verify hard condition' },
    { id: 'ica-storage', source: 'ICA-30', ref: 's5', label: 'ICA-30 secure storage within 24 hours of harvest' },
    { id: 'ica-duties', source: 'ICA-30', ref: 's5', label: 'ICA-30 staff duties and responsibilities (Picker, Harvest Supervisor)' },
    { id: 'farm-biosecurity', source: 'Farm', ref: '', label: 'Biosecurity' },
    { id: 'farm-bins', source: 'Farm', ref: '', label: 'Harvest and bin hygiene' },
    { id: 'farm-spray', source: 'Farm', ref: '', label: 'Spray application and calibration' },
    { id: 'farm-machinery', source: 'Farm', ref: '', label: 'Machinery operation' }
  ];
  const GROUP_TITLES = {
    'Freshcare': 'Freshcare Food Safety & Quality 4.2 (on-farm)',
    'ICA-30': 'ICA-30 Hard Condition of Avocados (Part A)',
    'Farm': 'Other farm training (not required by Freshcare or ICA-30)'
  };
  // p = id prefix used in index.html; groups = topic groups shown; cert = per-person certificate number box.
  const FORMS = {
    training: { p: 'tr', groups: ['Freshcare', 'ICA-30', 'Farm'], cert: true, detailsRequired: false },
    ica30training: { p: 'it', groups: ['ICA-30'], cert: false, detailsRequired: true }
  };

  const $ = function (id) { return document.getElementById(id); };
  function shortId() { return Date.now().toString(36).slice(-5).toUpperCase(); }
  function cfgOf(typeOrPrefix) {
    if (FORMS[typeOrPrefix]) return FORMS[typeOrPrefix];
    return Object.keys(FORMS).map(function (k) { return FORMS[k]; }).filter(function (c) { return c.p === typeOrPrefix; })[0];
  }

  // ---- Topics ----
  function renderTopics(cfg) {
    const box = $(cfg.p + 'Topics');
    if (!box) return;
    const ticked = {};
    box.querySelectorAll('input[data-topic]:checked').forEach(function (c) { ticked[c.dataset.topic] = true; });
    let html = '';
    cfg.groups.forEach(function (g) {
      html += '<details class="topic-group" open><summary>' + esc(GROUP_TITLES[g]) + '</summary>';
      TOPICS.filter(function (t) { return t.source === g; }).forEach(function (t) {
        html += '<label class="checkline topic-line"><input type="checkbox" data-topic="' + t.id + '"' + (ticked[t.id] ? ' checked' : '') + '> <span>' + esc(t.label) +
          ' <small class="src-badge src-' + t.source.toLowerCase().replace(/[^a-z0-9]/g, '') + '">' + esc(t.source) + (t.ref ? ' ' + esc(t.ref) : '') + '</small></span></label>';
      });
      html += '</details>';
    });
    box.innerHTML = html;
  }
  function pickedTopics(cfg) {
    const box = $(cfg.p + 'Topics');
    const ids = {};
    if (box) box.querySelectorAll('input[data-topic]:checked').forEach(function (c) { ids[c.dataset.topic] = true; });
    return TOPICS.filter(function (t) { return ids[t.id]; });
  }

  // ---- People: tick list from the Employees list ----
  function renderPeople(cfg) {
    const box = $(cfg.p + 'People');
    if (!box) return;
    const ticked = {};
    box.querySelectorAll('input[data-person]:checked').forEach(function (c) { ticked[c.dataset.person] = true; });
    box.innerHTML = getPeople().map(function (n) {
      return '<label class="checkline person-line"><input type="checkbox" data-person="' + esc(n) + '"' + (ticked[n] ? ' checked' : '') + '> <span>' + esc(n) + '</span></label>';
    }).join('');
    filterPeople(cfg);
  }
  function filterPeople(cfg) {
    const f = $(cfg.p + 'PeopleFilter');
    const q = f ? String(f.value || '').trim().toLowerCase() : '';
    const box = $(cfg.p + 'People');
    if (!box) return;
    box.querySelectorAll('.person-line').forEach(function (l) {
      l.style.display = !q || l.textContent.toLowerCase().indexOf(q) !== -1 ? '' : 'none';
    });
  }
  function boxFor(name, cfg) {
    const all = $(cfg.p + 'People') ? $(cfg.p + 'People').querySelectorAll('input[data-person]') : [];
    return Array.prototype.filter.call(all, function (c) { return c.dataset.person === name; })[0] || null;
  }

  // ---- Attendee cards (one per person, each with its own signature pad) ----
  function cards(cfg) { return Array.prototype.slice.call($(cfg.p + 'Attendees').children); }
  function renumber(cfg) {
    const list = cards(cfg);
    list.forEach(function (d, i) { d.querySelector('.line-head span').textContent = 'Person ' + (i + 1); });
    const add = $(cfg.p + 'Add');
    if (add) add.textContent = list.some(function (d) { return !d.dataset.fromList; }) ? 'Add next person (not on the list)' : 'Add name (not on the list)';
    updateSummary(cfg);
  }
  function updateSummary(cfg) {
    const el = $(cfg.p + 'Summary');
    if (!el) return;
    const list = cards(cfg);
    const signed = list.filter(function (d) { return KSig.has(d.querySelector('canvas')); }).length;
    list.forEach(function (d) {
      const ok = KSig.has(d.querySelector('canvas'));
      d.classList.toggle('unsigned', !ok);
      const st = d.querySelector('.sig-status');
      if (st) st.textContent = ok ? 'Signed' : 'Not signed yet';
    });
    el.textContent = list.length ? list.length + ' ' + (list.length === 1 ? 'person' : 'people') + ' added, ' + signed + ' signed' + (signed < list.length ? ' – everyone must sign before saving' : '') : 'No one added yet. Tick names above or add someone not on the list.';
    el.className = 'note att-summary' + (list.length && signed < list.length ? ' att-warn' : '');
  }
  function addAttendee(typeOrPrefix, name) {
    const cfg = cfgOf(typeOrPrefix);
    const box = $(cfg.p + 'Attendees');
    const fromList = !!name;
    const div = document.createElement('div');
    div.className = 'att-line unsigned';
    if (fromList) div.dataset.fromList = '1';
    const cid = cfg.p + 'Sig' + Date.now() + box.children.length + Math.floor(Math.random() * 1000);
    div.innerHTML = '<div class="line-head"><span></span><button type="button" class="secondary" data-remove>Remove</button></div>' +
      '<div class="field"><label>Name</label><input type="text" class="att-name" list="peopleList" required' + (fromList ? ' readonly' : '') + '></div>' +
      (cfg.cert ? '<div class="field"><label>Certificate no. (optional)</label><input type="text" class="att-cert"></div>' : '') +
      '<div class="field sig-field"><label>Signature (this person signs) <span class="sig-status note">Not signed yet</span></label><canvas class="sig-pad" id="' + cid + '" width="600" height="180"></canvas>' +
      '<button type="button" class="secondary sig-clear">Clear signature</button></div>';
    div.querySelector('.att-name').value = name || '';
    box.appendChild(div);
    const canvas = div.querySelector('canvas');
    KSig.setup(canvas);
    ['mouseup', 'touchend', 'pointerup'].forEach(function (ev) { canvas.addEventListener(ev, function () { setTimeout(function () { updateSummary(cfg); }, 0); }); });
    div.querySelector('.sig-clear').addEventListener('click', function () { KSig.clear(canvas); updateSummary(cfg); });
    div.querySelector('[data-remove]').addEventListener('click', function () {
      const tick = fromList ? boxFor(name, cfg) : null;
      if (tick) tick.checked = false;
      div.remove();
      renumber(cfg);
    });
    renumber(cfg);
    if (!fromList) div.querySelector('.att-name').focus();
    return div;
  }
  function personTicked(cfg, name, on) {
    if (on) {
      if (!cards(cfg).some(function (d) { return d.dataset.fromList && d.querySelector('.att-name').value === name; })) addAttendee(cfg === FORMS.training ? 'training' : 'ica30training', name);
    } else {
      cards(cfg).forEach(function (d) { if (d.dataset.fromList && d.querySelector('.att-name').value === name) d.remove(); });
      renumber(cfg);
    }
  }
  function collect(typeOrPrefix) {
    const cfg = cfgOf(typeOrPrefix);
    return cards(cfg).map(function (d) {
      const c = d.querySelector('canvas');
      const cert = d.querySelector('.att-cert');
      return { name: String(d.querySelector('.att-name').value || '').trim(), signed: KSig.has(c), canvas: c, certNo: cert ? String(cert.value || '').trim() : '', onList: !!d.dataset.fromList };
    });
  }

  // ---- Checks / record fields ----
  function other(cfg) { const el = $(cfg.p + 'TopicOther'); return el ? String(el.value || '').trim() : ''; }
  function check(typeOrPrefix) {
    const cfg = cfgOf(typeOrPrefix);
    const details = cfg.detailsRequired ? String(($(cfg.p + 'Details') || {}).value || '').trim() : '';
    if (!pickedTopics(cfg).length && !other(cfg) && !details) return cfg.detailsRequired ? 'Tick at least one training topic, or describe what was covered.' : 'Tick at least one training topic, or type an "Other" topic.';
    const people = collect(typeOrPrefix);
    if (!people.length) return 'Tick at least one person, or tap "Add name" to add someone not on the list.';
    const seen = {};
    for (let i = 0; i < people.length; i++) {
      const p = people[i];
      if (!p.name) return 'Person ' + (i + 1) + ': enter their name.';
      if (!p.signed) return p.name + ' must sign before saving.';
      const k = p.name.toLowerCase();
      if (seen[k]) return p.name + ' is listed twice.';
      seen[k] = true;
    }
    return '';
  }
  // Adds the topics and attendees (name, signature, certificate no.) to the record being saved.
  function addFields(typeOrPrefix, record) {
    const cfg = cfgOf(typeOrPrefix);
    const topics = pickedTopics(cfg);
    const oth = other(cfg);
    const stamp = localDateTimeString(new Date()).slice(0, 16);
    record.topicList = topics.map(function (t) { return t.label; }).concat(oth ? ['Other: ' + oth] : []).join('; ');
    record.topicSources = topics.map(function (t) { return t.source; }).filter(function (s, i, a) { return a.indexOf(s) === i; }).join('; ');
    record.topicOther = oth;
    record.attendees = collect(typeOrPrefix).map(function (p) {
      const a = { name: p.name, signature: KSig.data(p.canvas), signOff: p.name + ' – signed on phone ' + stamp, onList: p.onList ? 'Yes' : 'No' };
      if (cfg.cert) a.certNo = p.certNo;
      return a;
    });
    record.attendeeCount = record.attendees.length;
    return record;
  }

  function reset(typeOrPrefix) {
    const cfg = cfgOf(typeOrPrefix);
    $(cfg.p + 'Attendees').innerHTML = '';
    // Rebuild from scratch so no tick survives (renderTopics / renderPeople keep ticks when they only refresh).
    if ($(cfg.p + 'Topics')) $(cfg.p + 'Topics').innerHTML = '';
    if ($(cfg.p + 'People')) $(cfg.p + 'People').innerHTML = '';
    renderTopics(cfg);
    renderPeople(cfg);
    const o = $(cfg.p + 'TopicOther'); if (o) o.value = '';
    const f = $(cfg.p + 'PeopleFilter'); if (f) f.value = '';
    renumber(cfg);
  }
  function sessionId(prefix) { return prefix + '-' + localDateString().replace(/-/g, '') + '-' + shortId(); }

  // Open: build the tick lists once (and refresh the names, in case the Employees list changed).
  function onOpen(type) {
    const cfg = FORMS[type];
    if (!cfg || !$(cfg.p + 'Topics')) return;
    if (!$(cfg.p + 'Topics').children.length) renderTopics(cfg);
    renderPeople(cfg);
    renumber(cfg);
    if (type === 'training' && $('trSession') && !$('trSession').value) $('trSession').value = sessionId('TR');
  }

  function setupEvents() {
    Object.keys(FORMS).forEach(function (type) {
      const cfg = FORMS[type];
      const people = $(cfg.p + 'People');
      if (people) people.addEventListener('change', function (e) {
        const t = e.target;
        if (t && t.dataset && t.dataset.person) personTicked(cfg, t.dataset.person, t.checked);
      });
      const f = $(cfg.p + 'PeopleFilter');
      if (f) f.addEventListener('input', function () { filterPeople(cfg); });
      const all = $(cfg.p + 'SelectAll');
      if (all) all.addEventListener('click', function () {
        people.querySelectorAll('.person-line').forEach(function (l) {
          if (l.style.display === 'none') return;
          const c = l.querySelector('input'); if (!c.checked) { c.checked = true; personTicked(cfg, c.dataset.person, true); }
        });
      });
      const none = $(cfg.p + 'SelectNone');
      if (none) none.addEventListener('click', function () {
        people.querySelectorAll('input[data-person]:checked').forEach(function (c) { c.checked = false; personTicked(cfg, c.dataset.person, false); });
      });
    });
  }
  setupEvents();

  // Print / saved-records helpers
  function recordExtra(r) {
    if (r.type !== 'training' || !r.attendees) return '';
    return 'Session: ' + esc(r.sessionId || '') + ' &bull; ' + esc((r.attendees || []).length) + ' people: ' + esc((r.attendees || []).map(function (a) { return a.name; }).join(', ')) + '<br>';
  }

  window.Training = { TOPICS: TOPICS, FORMS: FORMS, onOpen: onOpen, check: check, addFields: addFields, addAttendee: addAttendee, collect: collect,
    reset: reset, sessionId: sessionId, renderPeople: function (t) { renderPeople(cfgOf(t)); }, recordExtra: recordExtra, updateSummary: function (t) { updateSummary(cfgOf(t)); } };
})();
