// The overlay's click-through (showcase/roamies/host.js): a button that appears under a cursor that isn't moving takes
// the click without the mouse having to move first. Regression: "Don't install" needed three presses while the
// reply was still being spoken. Run: npm test
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const noop = () => {};
const calls = [], timers = [];
const el = () => new Proxy({ style: {}, setAttribute: noop, addEventListener: noop, focus: noop }, { get: (t, k) => (k in t ? t[k] : noop) });
let over = false; // whether the page has something clickable under the cursor
const window = {
  __TAURI__: { core: { invoke: (cmd, args) => { calls.push([cmd, args]); return Promise.resolve(true); } } },
  Roamie: { ptr: () => over },
};
const ctx = {
  window, Roamie: window.Roamie, navigator: { platform: 'MacIntel' }, performance, Math, JSON, Promise, Set, Map, Array, Object, String, Number, RegExp, Date,
  document: { createElement: el, addEventListener: noop, body: el(), hidden: false },
  addEventListener: noop, setTimeout: noop, clearTimeout: noop, clearInterval: noop, setInterval: (f, ms) => { timers.push([f, ms]); return timers.length; },
  matchMedia: () => ({ matches: false, addEventListener: noop }), requestAnimationFrame: noop, innerWidth: 1512, innerHeight: 982,
};
vm.runInNewContext(fs.readFileSync(new URL('../../../roamies/host.js', import.meta.url), 'utf8'), ctx);
const hot = () => calls.filter(([c]) => c === 'set_hot').map(([, a]) => a.hot);
const tick = () => timers.filter(([, ms]) => ms <= 200).forEach(([f]) => f());

window.__roamiePtr(700, 120, 0);
assert.deepEqual(hot(), [false], 'nothing there: clicks go through');
over = true; // the Allow buttons grow into place under the resting cursor; the shell sends nothing new
tick();
assert.deepEqual(hot(), [false, true], 'the next check makes the window take the click');
tick();
assert.deepEqual(hot(), [false, true], 'no repeat while nothing changes');
over = false; tick();
assert.deepEqual(hot(), [false, true, false], 'and lets clicks through again once it has gone');
console.log('host click-through tests: passed');

// Regression (#108): hiding the Roamie (the summon keys) while it was talking left the voice going. Hiding is
// still the only thing it stops: the turn itself keeps going (#hide-keeps-working), and what it said meanwhile
// is held until it's called back.
{
  let hidden = 0, shown = 0, hushed = 0, talking = true;
  const said = [], words = [];
  const agent = {
    visible: true,
    hide: () => { hidden++; agent.visible = false; return true; },
    show: () => { shown++; agent.visible = true; return false; }, // false: no wave on the way back
    act: noop, working: noop, hush: noop, think: () => ({ append: noop, end: noop }),
    say: (t) => { said.push(t); return { append: (w) => words.push(w), end: noop }; },
  };
  window.Roamie.tiles = [{ creature: { agent } }];
  window.Roamie.voiceOut = { playing: () => talking, stop: () => { hushed++; talking = false; }, warm: noop };
  calls.length = 0;
  window.__roamieHost({ kind: 'summon' });
  assert.equal(hidden, 1);
  assert.equal(hushed, 1, 'the voice stops');
  assert.ok(!calls.some(([c, a]) => c === 'sidecar_send' && a.msg?.type === 'menu' && a.msg.id === 'stop'), 'the turn is not stopped: only the voice is');
  // Not talking: hiding sends no stop either.
  agent.visible = true; calls.length = 0;
  window.__roamieHost({ kind: 'summon' });
  assert.ok(!calls.some(([c, a]) => c === 'sidecar_send' && a.msg?.id === 'stop'));

  // A turn under way, one line said, then sent away: the next line waits with the rest of it, and comes back
  // in one piece when it's shown again.
  agent.visible = true; calls.length = 0; hidden = 0; shown = 0; hushed = 0; talking = true; said.length = 0; words.length = 0;
  window.__roamieHost({ kind: 'agent', e: { type: 'start' } });
  window.__roamieHost({ kind: 'agent', e: { type: 'text', text: 'First line. ' } });
  assert.deepEqual(said, [''], 'the bubble opens for the first line');
  assert.deepEqual(words, ['First line. ']);
  window.__roamieHost({ kind: 'summon' });
  assert.equal(hidden, 1, 'sent away');
  assert.equal(hushed, 1, 'the voice stops again');
  window.__roamieHost({ kind: 'agent', e: { type: 'text', text: 'Second line.' } });
  assert.deepEqual(words, ['First line. '], 'words said while it is away are held, not shown');
  window.__roamieHost({ kind: 'summon', show: true });
  assert.equal(shown > 0, true, 'it comes back');
  assert.equal(words.at(-1), 'First line. Second line.', 'and everything it said meanwhile shows at once');
  window.__roamieHost({ kind: 'agent', e: { type: 'done' } });
  console.log('host hide-stops-voice tests: passed');
}
