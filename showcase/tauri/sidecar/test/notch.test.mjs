// The notch capsule (#86): off unless picked, only on a Mac with a notched screen (notch.mjs), and in the overlay
// (showcase/roamies/notch.js) it takes clicks only with something to act on and tells screen readers the whole reply
// once, not every streamed word. Run: npm test
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { pickNotch } from '../notch.mjs';

assert.equal(pickNotch({ notchScreen: true, pick: undefined }), 'off', 'off until picked');
assert.equal(pickNotch({ notchScreen: true, pick: 'drop' }), 'drop');
assert.equal(pickNotch({ notchScreen: true, pick: 'spread' }), 'spread');
// The capsule comes to Windows, Linux and Macs without a notch; the notch style needs a notch, else it's the capsule.
assert.equal(pickNotch({ notchScreen: false, pick: 'drop' }), 'drop', 'no notched screen: the capsule still');
assert.equal(pickNotch({ notchScreen: false, pick: 'spread' }), 'drop', 'no notch to widen out of');
assert.equal(pickNotch({ notchScreen: false, pick: undefined }), 'off');
assert.equal(pickNotch({ notchScreen: true, pick: 'nonsense' }), 'off');

// A stand-in DOM: every element answers anything, and covers the box 0..500 x 0..60.
const noop = () => {};
const els = [];
function node(tag) {
  const attrs = {}, kids = [], found = {};
  const base = {
    tag, attrs, style: { set: [], setProperty(k, v) { this.set.push([k, v]); } }, dataset: {}, textContent: '', hidden: false, isConnected: true, width: 0, height: 0,
    classList: { set: new Set(), add(...c) { c.forEach((x) => this.set.add(x)); }, remove(...c) { c.forEach((x) => this.set.delete(x)); }, contains(c) { return this.set.has(c); }, toggle(c, on) { if (on ?? !this.set.has(c)) this.set.add(c); else this.set.delete(c); return this.set.has(c); } },
    setAttribute(k, v) { attrs[k] = String(v); }, getAttribute: (k) => attrs[k] ?? null,
    getBoundingClientRect: () => ({ left: 0, top: 0, right: 500, bottom: 60, width: 500, height: 60 }),
    querySelector: (q) => (found[q] ??= node('div')), querySelectorAll: () => [], appendChild: (c) => kids.push(c), append: (...c) => kids.push(...c),
    replaceChildren(...c) { kids.length = 0; kids.push(...c); }, get children() { return kids; },
    on: {}, addEventListener(t, f) { (this.on[t] ??= []).push(f); }, fire(t) { (this.on[t] ?? []).forEach((f) => f({})); }, animate: () => ({ cancel: noop }), getAnimations: () => [], getContext: () => new Proxy({}, { get: () => noop }),
    scrollHeight: 0, scrollWidth: 0, offsetHeight: 0, offsetWidth: 0, scrollTop: 0, clientHeight: 0,
  };
  els.push(base);
  return base;
}
const document = { head: node('head'), body: node('body'), createElement: node, createTextNode: (t) => ({ textContent: t, nodeType: 3 }), addEventListener: noop, fonts: null };
const timers = [], rafs = [];
const frames = (n = 3) => { for (let i = 0; i < n; i++) rafs.splice(0).forEach((f) => f(0)); };
const ctx = {
  window: {}, document, Math, performance, innerWidth: 1512, innerHeight: 982, devicePixelRatio: 2,
  matchMedia: () => ({ matches: true, addEventListener: noop }), addEventListener: noop,
  requestAnimationFrame: (f) => { rafs.push(f); return rafs.length; }, cancelAnimationFrame: noop, setTimeout: (f) => { timers.push(f); return 0; }, clearTimeout: noop,
  getComputedStyle: () => ({ getPropertyValue: (k) => (k === '--bh' ? '120px' : '') }),
};
ctx.window.Roamie = { safe: { top: 38, notch: { x: 666, w: 180, h: 38 } }, wake: noop };
vm.runInNewContext(fs.readFileSync(new URL('../../../roamies/notch.js', import.meta.url), 'utf8'), ctx);
const R = ctx.window.Roamie;
const sr = els.find((e) => e.className === 'nc-sr');
const flush = () => { while (timers.length) timers.shift()(); };
const capsule = els.find((e) => e.className?.startsWith?.('nc '));
assert.ok(sr && capsule, 'capsule and its screen-reader line are made');
assert.equal(capsule.attrs['aria-live'], undefined, 'the capsule itself is not a live region');

R.notch.enabled = true;
R.notch.think();
assert.equal(R.notchHit(100, 20), false, 'thinking: clicks go to the app below');
assert.equal(R.notchHit(100, 20, false), false);
R.notch.text('Hello ');
R.notch.text('there.');
flush();
assert.equal(sr.textContent, '', 'streaming words are not read out');
assert.equal(R.notchHit(100, 20), true, 'a reply can be clicked (fold it, open it)');
R.notch.done();
flush();
assert.equal(sr.textContent, 'Hello there.', 'the whole reply is read once');
// Each line is its own block with its own direction, so an Arabic line runs right to left and an English one doesn't.
{
  const textBlock = capsule.querySelector('.nc-text');
  assert.deepEqual(textBlock.children.map((c) => c.dir), ['auto'], 'a reply is a block with an automatic direction');
  assert.ok(textBlock.children.every((c) => c.className === 'nc-line'));
}
R.notch.close(); flush();
R.notch.text('English line\nمرحباً بك\n'); flush();
{
  const lines = capsule.querySelector('.nc-text').children;
  assert.equal(lines.length, 3, 'one block per line');
  assert.deepEqual(lines.map((c) => c.dir), ['auto', 'auto', 'auto']);
  assert.deepEqual(lines.map((c) => c.textContent), ['English line', 'مرحباً بك', '\u200b'], 'an empty line keeps its height');
}
R.notch.close(); flush();
R.notch.prompt('Run npm test?', ['Allow', "Don't allow"], noop);
flush();
assert.equal(sr.textContent, 'Run npm test?');
assert.equal(R.notchHit(100, 20), true, 'Allow buttons take clicks');
assert.equal(R.notchHit(900, 20), false, 'outside it, never');
assert.equal(R.notchTakes(), true, 'Linux gets its box as a click area while it has buttons');
// A line said while it's closed ("I heard you…") is measured once it's open, so its card fits it (it kept the last
// reply's height, and lost its bottom padding).
R.notch.close(); flush(); frames();
const card = capsule.querySelector('.nc-body');
card.style.set.length = 0;
R.notch.say("I heard you, but didn't catch any words.");
frames();
assert.ok(card.style.set.some(([k]) => k === '--bh'), 'the card is sized for the line');
// Talking again while the last turn is still finishing: that turn's end (or error) arrives once the mic is on, and the
// capsule keeps listening instead of closing.
R.notch.close(); flush(); frames();
R.notch.listen();
R.notch.done();
assert.equal(R.notch.active, true, 'the cut-short turn ending leaves it listening');
R.notch.fail('stopped');
assert.equal(capsule.dataset.mode, 'listen', 'an error from it does too');
// A long reply scrolls: new words keep the newest line in view, unless they scrolled up to read, and only their own
// scrolling (not the text being replaced as words stream in) counts as scrolling up.
R.notch.close(); flush(); frames();
{
  const t = capsule.querySelector('.nc-text');
  t.scrollHeight = 1000; t.clientHeight = 140;
  R.notch.text('a long reply'); frames();
  assert.equal(t.scrollTop, 1000, 'it follows the newest line');
  t.scrollTop = 0; t.fire('scroll'); // the text was replaced, not scrolled by them
  R.notch.text(' and more'); frames();
  assert.equal(t.scrollTop, 1000, 'a scroll they didn\'t make leaves it following');
  t.fire('wheel'); t.scrollTop = 300; t.fire('scroll');
  R.notch.text(' and more'); frames();
  assert.equal(t.scrollTop, 300, 'scrolled up to read: new words leave it where it is');
  t.fire('wheel'); t.scrollTop = 860; t.fire('scroll');
  R.notch.text(' and more'); frames();
  assert.equal(t.scrollTop, 1000, 'back at the bottom: it follows again');
  t.fire('wheel'); t.scrollTop = 300; t.fire('scroll');
  R.notch.close(); flush(); frames(); R.notch.text('a new reply'); frames();
  assert.equal(t.scrollTop, 1000, 'a new reply starts at its newest line');
}
// Regression: on the capsule the Allow buttons sometimes vanished while the question still waited. A turn that ended
// (or a line said) under the prompt started it lingering, and the next status (a tool, thinking) then wiped the card.
R.notch.close(); flush(); frames();
{
  const choices = capsule.querySelector('.nc-choices');
  let chose = -1;
  R.notch.think();
  const h = R.notch.prompt('Open Notepad?', ['Allow', "Don't allow"], (i) => { chose = i; });
  R.notch.done();
  R.notch.tool('Searching');
  R.notch.think();
  R.notch.text('More words.');
  R.notch.say('A reminder.');
  frames();
  assert.equal(choices.hidden, false, 'the Allow buttons stay while the question waits');
  assert.equal(R.notchHit(100, 20), true, 'and still take clicks');
  assert.equal(capsule.dataset.mode, 'ask', 'it still says it needs an OK');
  assert.match(capsule.querySelector('.nc-text').children.map((c) => c.textContent).join('\n'), /^Open Notepad\?$/, 'the question stays as asked');
  h.close();
  assert.equal(choices.hidden, true, 'answered, they go');
  assert.match(capsule.querySelector('.nc-text').children.map((c) => c.textContent).join('\n'), /More words\./, 'the words that came meanwhile show after');
}
// Rating a reply: Good / Wrong under a rated reply only, never during an Allow question, and gone with a new turn.
R.notch.close(); flush(); frames();
{
  const rate = capsule.querySelector('.nc-rate'), choices = capsule.querySelector('.nc-choices');
  const said = [];
  R.notch.think(); R.notch.text('Exported 3 frames.'); R.notch.done({ rate: (good) => said.push(good) });
  assert.equal(rate.hidden, false, 'a rated reply shows Good and Wrong');
  assert.deepEqual(rate.children.map((b) => b.textContent), ['Good', 'Wrong']);
  assert.notEqual(choices.hidden, false, 'not the Allow buttons');
  assert.equal(R.notchHit(100, 20), true, 'they take clicks');
  rate.children[1].fire('click');
  assert.deepEqual(said, [false], 'Wrong sends once');
  assert.equal(rate.hidden, true, 'and the buttons go');
  R.notch.begin();
  R.notch.text('Done.'); R.notch.done();
  assert.equal(rate.hidden, true, 'a reply that is not rated has none');
  R.notch.begin(); R.notch.text('Done again.'); R.notch.done({ rate: (good) => said.push(good) });
  rate.children[0].fire('click');
  assert.deepEqual(said, [false, true], 'Good sends');
  assert.match(rate.children.map((c) => c.textContent).join(''), /Thanks/, 'and says thanks');
  R.notch.begin(); R.notch.text('More.'); R.notch.done({ rate: noop });
  R.notch.think();
  assert.equal(rate.hidden, true, 'a new turn clears them');
  R.notch.text('Opening it.');
  const h = R.notch.prompt('Open Notepad?', ['Allow', "Don't allow"], noop);
  R.notch.done({ rate: noop });
  assert.equal(rate.hidden, true, 'never while an Allow question waits');
  h.close();
  R.notch.close(); flush(); frames();
  R.notch.text('Hi.'); R.notch.done({ rate: noop });
  R.notch.prompt('Run it?', ['Allow', "Don't allow"], noop);
  assert.equal(rate.hidden, true, 'an Allow question hides them');
  R.notch.fail('stopped');
  assert.equal(rate.hidden, true);
}
// Launch and summon with the capsule on: it says hi itself (the Roamie no longer pops out by the cursor), and never
// over a reply or a question already in it.
R.notch.close(); flush(); frames();
{
  const label = capsule.querySelector('.nc-label');
  assert.equal(R.notch.hello(), true, 'it comes out');
  assert.equal(R.notch.active, true);
  assert.equal(capsule.dataset.mode, 'done');
  assert.equal(label.textContent, 'Hi there');
  assert.equal(R.notchHit(100, 20), false, 'nothing to click: clicks go to the app below');
  R.notch.close(); flush(); frames();
  R.notch.text('A reply.'); R.notch.done();
  assert.equal(R.notch.hello(), false, 'a reply on show stays');
  assert.match(capsule.querySelector('.nc-text').children.map((c) => c.textContent).join(''), /A reply\./);
  R.notch.close(); flush(); frames();
  R.notch.think();
  assert.equal(R.notch.hello(), false, 'thinking stays');
  R.notch.close(); flush(); frames();
  R.notch.prompt('Open Notepad?', ['Allow', "Don't allow"], noop);
  assert.equal(R.notch.hello(), false, 'a question stays');
  R.notch.close(); flush(); frames();
}
// Regression: the hello at launch stayed up for good. The notch style arrives just after it, and the capsule came back
// in the new style without its timer.
{
  R.notchHit(900, 20); // the cursor is away from it (resting on it keeps it up)
  R.notch.style = 'drop'; // the pill until the notched screen is known
  assert.equal(R.notch.style, 'drop');
  R.notch.hello();
  R.notch.style = 'spread';
  flush();
  assert.equal(R.notch.active, true, 'back out in the new style');
  await new Promise((r) => setTimeout(r, 2800));
  for (let i = 0; i < 3; i++) rafs.splice(0).forEach((f) => f(performance.now()));
  assert.equal(R.notch.active, false, 'and it still folds away');
}
// The plan (#160): the parts of the request as a checklist over the reply, ticking off as each finishes
// (○ ◐ ✓ ✗), headed "The plan" — never over a question (the buttons own the box) and never while the mic is
// on (the take owns it), and gone with the next turn.
R.notch.close(); flush(); frames();
{
  const box = capsule.querySelector('.nc-trail');
  assert.equal(box.hidden, true, 'nothing planned yet');
  R.notch.trail({ steps: [
    { text: 'Open the file', state: 'ok' },
    { text: 'Edit the header', state: 'now', why: 'still going' },
    { text: 'Save it', state: '' },
    { text: 'Upload it', state: 'bad', why: 'No account' },
  ], head: 'YOUR REQUEST' });
  flush();
  assert.equal(box.hidden, false, 'the plan comes out with the capsule');
  assert.equal(R.notch.active, true);
  assert.equal(box.children[0].className, 'nc-trail-head');
  assert.equal(box.children[0].textContent, 'The plan', 'the request itself is the plan');
  const items = box.children[1].children;
  assert.equal(items.length, 4, 'one line per part');
  assert.deepEqual(items.map((li) => li.className), ['ok', 'now', undefined, 'bad']);
  assert.equal(items[1].children[1].textContent, 'still going', 'a part still going says so under it');
  assert.equal(items[3].children[1].textContent, 'No account', 'a skipped part says why');
  R.notch.begin();
  assert.equal(box.hidden, true, 'a new turn clears it');
  R.notch.prompt('Open Notepad?', ['Allow', "Don't allow"], noop);
  R.notch.trail({ steps: [{ text: 'One', state: 'ok' }], head: 'YOUR REQUEST' });
  assert.equal(box.hidden, true, 'never over a question');
  R.notch.close(); flush(); frames();
  R.notch.listen();
  R.notch.trail({ steps: [{ text: 'One', state: 'ok' }], head: 'YOUR REQUEST' });
  assert.equal(box.hidden, true, 'never while the mic is on');
  R.notch.close(); flush(); frames();
}
// Typing a request in the island (type-to-ask): the box shows the words as they're typed with a caret, the
// placeholder rides in the status slot, Enter hands the text back to the turn (close(true) keeps the capsule up for
// begin()), Esc or a cancel folds it away, and once it's gone nothing can write into it any more.
R.notch.close(); flush(); frames();
{
  const textBlock = capsule.querySelector('.nc-text');
  const label = capsule.querySelector('.nc-label');
  const words = (ln) => (ln.children.length ? ln.children.map((c) => c.textContent).join('') : ln.textContent);
  const h = R.notch.typeBox('Ask anything…');
  flush(); frames();
  assert.equal(R.notch.active, true, 'the typing box comes out');
  assert.equal(capsule.dataset.mode, 'type', 'in typing mode');
  assert.equal(label.textContent, 'Ask anything…', 'the placeholder rides in the status slot');
  assert.equal(R.notchHit(100, 20), true, 'it takes clicks while it waits');
  h.set('', 0);
  flush();
  assert.ok(textBlock.children[0].children.some((c) => c.className === 'nc-caret'), 'an empty box still shows the caret');
  h.set('ab', 1);
  flush();
  assert.equal(words(textBlock.children[0]), 'ab', 'the typed words show, unrewritten');
  assert.equal(textBlock.children[0].children[1].className, 'nc-caret', 'the caret sits where the field has it');
  h.set('weather in paris', 17);
  flush();
  assert.equal(words(textBlock.children[0]), 'weather in paris\u200b', 'and follows the end while typing grows');
  h.close(true); // Enter: the text is sent, the capsule stays for the turn that follows
  assert.equal(R.notch.active, true, 'sent: the capsule stays up');
  assert.equal(words(textBlock.children[0]), '\u200b', 'the box is emptied, ready for the reply');
  assert.equal(R.notchHit(100, 20), false, 'and with nothing to act on, clicks pass through again');
  h.set('ignored', 7); // the field may still fire after Enter; the box no longer listens
  flush();
  assert.equal(words(textBlock.children[0]), '\u200b', 'a late key goes nowhere');
  R.notch.begin();
  assert.equal(capsule.dataset.mode, 'think', 'the turn starts (the host calls begin right after Enter)');
  // Esc (or a cancel_ask) with nothing sent: it folds back into the notch.
  const h2 = R.notch.typeBox('Ask anything…');
  flush(); frames();
  assert.equal(R.notch.active, true);
  h2.close();
  flush(); frames();
  assert.equal(R.notch.active, false, 'with nothing sent it folds away');
  assert.equal(capsule.dataset.mode, '', 'and forgets the typing mode');
}
// The Mac skin keeps its reply inside a floating island: it sits below the top edge with the island's own deep
// corners, widens for the reply and grows down to hold it (no card sliding out below — no second pill outside),
// reserves the whole island, and folds back to the pill for the next status. The Dynamic Island pill keeps its
// own shape with the card hanging below it.
R.notch.close(); flush(); frames();
{
  const last = (k) => capsule.style.set.filter(([kk]) => kk === k).at(-1)?.[1];
  R.notchHit(900, 500); // the cursor is away from it (resting on it keeps it up)
  capsule.classList.add('skin-mac');
  R.notch.style = 'drop';
  R.notch.think(); R.notch.text('A reply inside the island.'); R.notch.done(); frames();
  assert.equal(last('--y'), '53px', 'the island floats below the top edge');
  assert.equal(last('--r'), '20px', "with the island's own deep corners");
  assert.equal(last('--h'), '160px', 'it grows down to hold the reply (the row plus its height)');
  assert.equal(last('--w'), '440px', 'and widens to read it');
  assert.equal(R.notchReserve, 225, 'the whole island is kept clear below');
  R.notch.think(); frames();
  assert.equal(last('--h'), '40px', 'back to the pill for the next status');
  capsule.classList.remove('skin-mac');
  R.notch.close(); flush(); frames();
  R.notch.think(); R.notch.text('A reply in a card.'); R.notch.done(); frames();
  assert.equal(last('--h'), '40px', 'the Dynamic Island pill keeps its own shape');
  assert.equal(R.notchReserve, 233, 'its card hangs below it, and the space is reserved for it');
  R.notch.close(); flush(); frames();
}
// Regression (#134): Linux's WebKitGTK drew the liquid pour (SVG blur and threshold filters) as a solid black shape
// that broke into stripes, so on Linux the capsule opens without it; elsewhere it still pours.
for (const linux of [false, true]) {
  els.length = 0;
  const c = {
    ...ctx, matchMedia: () => ({ matches: false, addEventListener: noop }),
    window: { ...(linux ? { ROAMIE_LINUX: 'x11' } : {}), Roamie: { safe: { top: 30 }, wake: noop } },
  };
  vm.runInNewContext(fs.readFileSync(new URL('../../../roamies/notch.js', import.meta.url), 'utf8'), c);
  const cap = els.find((e) => e.className?.startsWith?.('nc '));
  c.window.Roamie.notch.enabled = true;
  c.window.Roamie.notch.style = 'drop';
  c.window.Roamie.notch.hello();
  assert.equal(cap.classList.contains('liquid'), !linux, linux ? 'no liquid pour on Linux' : 'the liquid pour elsewhere');
}
console.log('notch tests: passed');
