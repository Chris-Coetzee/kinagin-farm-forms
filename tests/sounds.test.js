'use strict';
// Sound module logic (Node, no browser, no audio hardware).
// Run: node tests/sounds.test.js
const fs = require('fs');
const path = require('path');

let failures = 0;
function check(name, ok, extra) { console.log((ok ? 'PASS ' : 'FAIL ') + name + (ok ? '' : '  <-- ' + String(JSON.stringify(extra)).slice(0, 500))); if (!ok) failures++; }

// Fake localStorage
const mem = {};
global.localStorage = { getItem: (k) => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }, removeItem: (k) => { delete mem[k]; } };

// Fake Web Audio that records every oscillator the module creates.
const oscs = [];
class FakeParam { constructor() { this.events = []; } setValueAtTime(v, t) { this.events.push(['set', v, t]); } exponentialRampToValueAtTime(v, t) { this.events.push(['ramp', v, t]); } }
class FakeNode { connect() {} }
class FakeCtx {
  constructor() { this.state = 'suspended'; this.currentTime = 0; this.destination = new FakeNode(); this.resumed = 0; }
  resume() { this.state = 'running'; this.resumed++; return Promise.resolve(); }
  createOscillator() { const o = new FakeNode(); o.frequency = new FakeParam(); o.start = () => {}; o.stop = () => {}; oscs.push(o); return o; }
  createGain() { const g = new FakeNode(); g.gain = new FakeParam(); return g; }
}
global.AudioContext = FakeCtx;
const vibes = [];
Object.defineProperty(global, 'navigator', { value: { vibrate: (p) => { vibes.push(p); return true; } }, configurable: true });

const S = require(path.join(__dirname, '..', 'sounds.js'));
const events = [];
S.onSound((kind, played, preset) => events.push({ kind, played, preset }));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const root = path.join(__dirname, '..');

(async () => {
  check('sounds on by default', S.isEnabled() === true);
  check('chosen sounds are buzzer-2 and ting-2', S.choices().buzzer === 'buzzer-2' && S.choices().ting === 'ting-2', S.choices());
  check('three buzzer and three ting presets', ['buzzer-1', 'buzzer-2', 'buzzer-3'].every((k) => S.SOUND_PRESETS[k] && S.SOUND_PRESETS[k].kind === 'buzz') && ['ting-1', 'ting-2', 'ting-3'].every((k) => S.SOUND_PRESETS[k] && S.SOUND_PRESETS[k].kind === 'ting'));
  check('every preset lasts about 0.2 to 1 s', Object.values(S.SOUND_PRESETS).every((p) => S.presetLength(p) >= 0.2 && S.presetLength(p) <= 1), Object.keys(S.SOUND_PRESETS).map((k) => S.presetLength(S.SOUND_PRESETS[k])));

  // Buzz: plays the chosen preset, resumes the context, vibrates
  oscs.length = 0;
  check('buzz plays', S.buzz() === true);
  check('buzz uses the buzzer-2 notes (sawtooth + square)', oscs.length === S.SOUND_PRESETS['buzzer-2'].notes.length && oscs[0].type === 'sawtooth' && oscs[1].type === 'square', oscs.map((o) => o.type));
  check('buzz vibrates on phones that support it', vibes.length === 1, vibes);

  // Debounce: a second buzz straight away is swallowed
  oscs.length = 0;
  check('second buzz within the gap is ignored', S.buzz() === false && oscs.length === 0 && vibes.length === 1);
  await sleep(S.BUZZ_GAP_MS + 50);
  check('buzz again after the gap', S.buzz() === true && oscs.length === 2);

  // Ting
  oscs.length = 0;
  check('ting plays', S.ting() === true);
  check('ting uses the ting-2 notes (4 oscillators)', oscs.length === S.SOUND_PRESETS['ting-2'].notes.length, oscs.length);

  // Mute
  S.setEnabled(false);
  check('toggle off stored in localStorage', mem[S.KEY] === 'off' && S.isEnabled() === false);
  await sleep(S.BUZZ_GAP_MS + 50);
  oscs.length = 0; vibes.length = 0;
  check('muted: buzz makes no sound and no vibration', S.buzz() === false && oscs.length === 0 && vibes.length === 0);
  check('muted: ting makes no sound', S.ting() === false && oscs.length === 0);
  check('muted events are still reported as not played', events.slice(-2).every((e) => e.played === false), events.slice(-2));
  S.setEnabled(true);
  check('toggle on stored', mem[S.KEY] === 'on' && S.isEnabled() === true);
  mem[S.KEY] = 'off';
  check('reads stored off setting', S.isEnabled() === false);
  delete mem[S.KEY];

  // Wiring in the app
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
  check('index.html loads sounds.js', html.includes('<script src="sounds.js"></script>'));
  check('sounds.js precached', sw.includes("'./sounds.js'"));
  check('spray-calc.js still precached', sw.includes("'./spray-calc.js'"));
  check('service worker cache kinagin-v31', sw.includes("const CACHE = 'kinagin-v31'"));
  check('sound toggle in the footer', /<footer>[\s\S]*id="soundToggle"[\s\S]*<\/footer>/.test(html));
  check('ting after a record is stored', /if \(!storeRecord\(record\)\) return;\s*\/\/[^\n]*\n\s*if \(window\.KinaginSounds\) KinaginSounds\.ting\(\);/.test(html));
  check('calculator copy buzzes when not filled in', fs.readFileSync(path.join(root, 'spray-calc.js'), 'utf8').includes("KinaginSounds.buzz(); note.textContent = 'Fill in the calculator first.'"));
  check('Apps Script unchanged (version 15)', /var SCRIPT_VERSION = 15;/.test(fs.readFileSync(path.join(root, 'GoogleAppsScript.js'), 'utf8')));

  console.log(failures ? failures + ' FAILED' : 'ALL PASSED');
  process.exit(failures ? 1 : 0);
})();
