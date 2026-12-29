// Kinagin Farm Forms - sounds
// A short buzzer when something is entered wrong (a save is blocked, a wrong PIN,
// a letter typed into a numbers-only box) and a short "ting" when a record is saved.
// Sounds are made with the Web Audio API, so nothing is downloaded and they work offline.
(function (root) {
  'use strict';

  var KEY = 'kinaginSounds';
  var BUZZ_GAP_MS = 600; // one failed save = one buzz, even if several checks complain

  // ---- Sound choices -------------------------------------------------------------------
  // Chris picks one buzzer and one ting from the samples. To switch, change these two names.
  var BUZZER_CHOICE = 'buzzer-1';
  var TING_CHOICE = 'ting-1';

  // Each sound is a list of notes. Times are seconds from the start of the sound.
  //   wave   oscillator type: square, sawtooth, triangle or sine
  //   freq   start pitch in Hz; endFreq (optional) slides the pitch to that value over the note
  //   at     when the note starts; dur  how long it sounds
  //   peak   loudness (0 to 1); attack  fade-in time (default 0.008)
  var SOUND_PRESETS = {
    // Buzzer 1: two short low raspy blasts that drop in pitch (classic error buzzer).
    'buzzer-1': { kind: 'buzz', notes: [
      { wave: 'square', freq: 220, endFreq: 170, at: 0, dur: 0.13, peak: 0.22 },
      { wave: 'square', freq: 220, endFreq: 150, at: 0.19, dur: 0.17, peak: 0.22 }
    ] },
    // Buzzer 2: one long low harsh buzz, like a game-show "wrong" horn.
    'buzzer-2': { kind: 'buzz', notes: [
      { wave: 'sawtooth', freq: 130, at: 0, dur: 0.45, peak: 0.24, attack: 0.015 },
      { wave: 'square', freq: 65, at: 0, dur: 0.45, peak: 0.12, attack: 0.015 }
    ] },
    // Buzzer 3: three quick sharp high beeps (alarm style).
    'buzzer-3': { kind: 'buzz', notes: [
      { wave: 'square', freq: 880, at: 0, dur: 0.07, peak: 0.16 },
      { wave: 'square', freq: 880, at: 0.11, dur: 0.07, peak: 0.16 },
      { wave: 'square', freq: 880, at: 0.22, dur: 0.09, peak: 0.16 }
    ] },
    // Ting 1: a bright bell-like "ting" that rings out.
    'ting-1': { kind: 'ting', notes: [
      { wave: 'sine', freq: 1568, at: 0, dur: 0.45, peak: 0.28, attack: 0.004 },
      { wave: 'sine', freq: 3136, at: 0, dur: 0.22, peak: 0.08, attack: 0.004 },
      { wave: 'triangle', freq: 2093, at: 0.02, dur: 0.3, peak: 0.06, attack: 0.004 }
    ] },
    // Ting 2: a soft two-note rising chime ("di-ding").
    'ting-2': { kind: 'ting', notes: [
      { wave: 'sine', freq: 1047, at: 0, dur: 0.22, peak: 0.24, attack: 0.005 },
      { wave: 'sine', freq: 2093, at: 0, dur: 0.12, peak: 0.05, attack: 0.005 },
      { wave: 'sine', freq: 1568, at: 0.13, dur: 0.5, peak: 0.26, attack: 0.005 },
      { wave: 'sine', freq: 3136, at: 0.13, dur: 0.25, peak: 0.05, attack: 0.005 }
    ] },
    // Ting 3: a short warm wooden "tok/ding" (xylophone style), quick and quiet.
    'ting-3': { kind: 'ting', notes: [
      { wave: 'triangle', freq: 1319, at: 0, dur: 0.28, peak: 0.3, attack: 0.003 },
      { wave: 'sine', freq: 3520, at: 0, dur: 0.06, peak: 0.08, attack: 0.002 }
    ] }
  };

  function presetFor(kind, name) {
    var p = SOUND_PRESETS[name];
    if (p && p.kind === kind) return p;
    return SOUND_PRESETS[kind === 'buzz' ? 'buzzer-1' : 'ting-1'];
  }

  // Plays a preset on any audio context (live AudioContext or OfflineAudioContext for samples).
  function schedule(audioCtx, preset, startAt) {
    var base = (startAt || 0) + 0.01;
    preset.notes.forEach(function (n) {
      var osc = audioCtx.createOscillator();
      var gain = audioCtx.createGain();
      var start = base + n.at;
      var attack = n.attack || 0.008;
      osc.type = n.wave;
      osc.frequency.setValueAtTime(n.freq, start);
      if (n.endFreq) osc.frequency.exponentialRampToValueAtTime(n.endFreq, start + n.dur);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(n.peak, start + attack);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + n.dur);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(start);
      osc.stop(start + n.dur + 0.02);
    });
  }

  function presetLength(preset) {
    return preset.notes.reduce(function (m, n) { return Math.max(m, n.at + n.dur + 0.03); }, 0) + 0.01;
  }
  // ---------------------------------------------------------------------------------------

  var ctx = null;
  var lastBuzzAt = -Infinity;
  var listeners = [];

  function store() {
    try { return root.localStorage; } catch (e) { return null; }
  }

  function isEnabled() {
    var s = store();
    try { return !s || s.getItem(KEY) !== 'off'; } catch (e) { return true; }
  }

  function setEnabled(on) {
    var s = store();
    try { if (s) s.setItem(KEY, on ? 'on' : 'off'); } catch (e) {}
    updateToggle();
    return !!on;
  }

  // iPhones only let a page start audio after the person has tapped the screen,
  // so the AudioContext is created/resumed on the first tap (and on later taps if it was suspended).
  function unlock() {
    try {
      var AC = root.AudioContext || root.webkitAudioContext;
      if (!AC) return null;
      if (!ctx) ctx = new AC();
      if (ctx.state === 'suspended' && ctx.resume) { var p = ctx.resume(); if (p && p.catch) p.catch(function () {}); }
      // Ask iOS (16.4+) to treat these short sounds as playback so they are heard with the silent switch on.
      try { if (root.navigator && root.navigator.audioSession && root.navigator.audioSession.type !== 'playback') root.navigator.audioSession.type = 'playback'; } catch (e) {}
      return ctx;
    } catch (e) { return null; }
  }

  function emit(kind, played, presetName) {
    listeners.forEach(function (fn) { try { fn(kind, played, presetName); } catch (e) {} });
  }

  function vibrate() {
    try { if (root.navigator && typeof root.navigator.vibrate === 'function') root.navigator.vibrate([90, 50, 120]); } catch (e) {}
  }

  // Returns true when a buzz was actually played.
  function buzz() {
    var now = Date.now();
    if (now - lastBuzzAt < BUZZ_GAP_MS) return false;
    lastBuzzAt = now;
    var played = false;
    if (isEnabled()) {
      if (unlock()) { try { schedule(ctx, presetFor('buzz', BUZZER_CHOICE), ctx.currentTime); played = true; } catch (e) {} }
      vibrate();
    }
    emit('buzz', played, BUZZER_CHOICE);
    return played;
  }

  function ting() {
    var played = false;
    if (isEnabled() && unlock()) { try { schedule(ctx, presetFor('ting', TING_CHOICE), ctx.currentTime); played = true; } catch (e) {} }
    emit('ting', played, TING_CHOICE);
    return played;
  }

  function updateToggle() {
    var doc = root.document;
    if (!doc) return;
    var btn = doc.getElementById('soundToggle');
    if (!btn) return;
    var on = isEnabled();
    btn.textContent = on ? '\uD83D\uDD0A Sounds: On' : '\uD83D\uDD07 Sounds: Off';
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
  }

  function toggle() {
    var on = !isEnabled();
    setEnabled(on);
    if (on) { lastBuzzAt = -Infinity; ting(); } // let the person hear that sounds are back on
    return on;
  }

  function install() {
    var doc = root.document;
    if (!doc || doc.__kinaginSoundsInstalled) return;
    doc.__kinaginSoundsInstalled = true;
    var unlockEvents = ['pointerdown', 'touchend', 'mousedown', 'keydown'];
    unlockEvents.forEach(function (name) {
      doc.addEventListener(name, function () { unlock(); }, true);
    });
    // Browser's own required / pattern / number checks: the 'invalid' event does not bubble, so listen in the capture phase.
    doc.addEventListener('invalid', function () { buzz(); }, true);
    // A single typed character that a numbers-only box refuses (letters in km / hours / litres).
    doc.addEventListener('beforeinput', function (ev) {
      var el = ev.target;
      if (!el || !el.getAttribute || !el.getAttribute('data-numonly') || ev.inputType !== 'insertText' || !ev.data || ev.data.length !== 1) return;
      var allowed = el.getAttribute('data-numonly') === 'decimal' ? /^[0-9.,]+$/ : /^[0-9]+$/;
      if (!allowed.test(ev.data)) buzz();
    }, true);
    if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', updateToggle);
    else updateToggle();
  }

  var api = {
    KEY: KEY,
    BUZZ_GAP_MS: BUZZ_GAP_MS,
    SOUND_PRESETS: SOUND_PRESETS,
    choices: function () { return { buzzer: BUZZER_CHOICE, ting: TING_CHOICE }; },
    schedule: schedule,
    presetLength: presetLength,
    isEnabled: isEnabled,
    setEnabled: setEnabled,
    toggle: toggle,
    unlock: unlock,
    buzz: buzz,
    ting: ting,
    updateToggle: updateToggle,
    install: install,
    onSound: function (fn) { if (typeof fn === 'function') listeners.push(fn); }
  };
  root.KinaginSounds = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root.document) install();
})(typeof window !== 'undefined' ? window : globalThis);
