// The agent's own cursor. While Base-1 controls another app (the sidecar's "hands" events), a soft periwinkle
// arrow glides to where each step lands, taps with a ripple, ticks on a scroll and shows a typing chip — and a
// "Base-1 is controlling · Stop" pill offers the way out. The arrow rides over the real cursor when hands borrow
// it, so the two read as one; when a step lands without the real cursor moving, the arrow goes there on its own.
// API (host.js): begin(at) / at(x, y, what, opts) / end() / hit(x, y) / rects() / send. hit and rects are in
// this overlay's CSS px: the Stop button stays clickable even while every other click passes through to the app
// being controlled (Windows flips one hot bit for the window, Linux takes hit rects).
(() => {
  const R = window.Roamie;
  if (!R) return;

  const style = document.createElement('style');
  style.textContent = `
#ac { position: fixed; inset: 0; z-index: 25; pointer-events: none; opacity: 0; transition: opacity .22s ease; }
#ac.on { opacity: 1; }
.ac-arrow, .ac-burst, .ac-tag, .ac-chip { position: absolute; left: 0; top: 0; will-change: transform; }
.ac-ring, .ac-tick { position: absolute; }
.ac-svg { filter: drop-shadow(0 2px 5px rgba(10,14,40,.45)) drop-shadow(0 0 6px rgba(168,184,248,.3)); }
.ac-edge { fill: #3a4aa0; stroke: #3a4aa0; stroke-width: 5.4; stroke-linejoin: round; stroke-linecap: round; }
.ac-body { fill: #a8b8f8; stroke: #a8b8f8; stroke-width: 1.8; stroke-linejoin: round; stroke-linecap: round; }
.ac-chip { display: flex; align-items: center; gap: 7px; padding: 5px 6px 5px 11px; border-radius: 999px;
  background: rgba(14,17,34,.92); border: 1px solid rgba(168,184,248,.4); box-shadow: 0 4px 14px rgba(0,0,0,.35);
  color: #d6ddff; font: 500 11px/1 "Martian Mono", monospace; letter-spacing: .02em; white-space: nowrap; }
.ac-dot { position: static; width: 7px; height: 7px; border-radius: 50%; background: #a8b8f8;
  box-shadow: 0 0 8px #a8b8f8; animation: acpulse 1.4s ease-in-out infinite; }
@keyframes acpulse { 50% { opacity: .35; transform: scale(.8); } }
.ac-stop { position: static; cursor: pointer; border: 0; border-radius: 999px; padding: 4px 11px;
  background: #a8b8f8; color: #131a3a; font: 700 11px/1 "Martian Mono", monospace; }
.ac-stop:hover { background: #c3d0ff; }
.ac-stop:active { transform: translateY(1px); }
.ac-tag { display: flex; align-items: center; gap: 6px; padding: 3px 9px; border-radius: 8px;
  background: rgba(14,17,34,.85); border: 1px solid rgba(168,184,248,.3); color: #cfd8ff;
  font: 500 10px/1.35 "Martian Mono", monospace; white-space: nowrap; opacity: 0; transition: opacity .16s; }
.ac-tag.show { opacity: 1; }
.ac-dots { display: none; gap: 3px; }
.ac-tag.typing .ac-dots { display: flex; }
.ac-dots i { position: static; width: 4px; height: 4px; border-radius: 50%; background: #a8b8f8; animation: acdot 1s infinite; }
.ac-dots i:nth-child(2) { animation-delay: .15s; }
.ac-dots i:nth-child(3) { animation-delay: .3s; }
@keyframes acdot { 0%, 100% { opacity: .25; } 40% { opacity: 1; } }
.ac-ring { left: -15px; top: -15px; width: 30px; height: 30px; box-sizing: border-box; border-radius: 50%;
  border: 3px solid rgba(168,184,248,.9); opacity: 0; }
.ac-tick { left: -9px; top: -9px; width: 18px; height: 18px; color: #a8b8f8; opacity: 0; }
`;
  document.head.appendChild(style);

  const el = document.createElement('div');
  el.id = 'ac';
  el.innerHTML =
    '<div class="ac-arrow"><svg class="ac-svg" width="34" height="34" viewBox="0 0 24 24" aria-hidden="true">' +
    '<path class="ac-edge" d="M4.6 3.1 4.6 20.8 9.1 16.4 11.8 22 14.9 20.5 12.3 15.1 18 15.1Z"/>' +
    '<path class="ac-body" d="M4.6 3.1 4.6 20.8 9.1 16.4 11.8 22 14.9 20.5 12.3 15.1 18 15.1Z"/></svg></div>' +
    '<div class="ac-burst"><i class="ac-ring"></i>' +
    '<svg class="ac-tick" viewBox="0 0 18 18"><path d="M4 7l5 5 5-5" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg></div>' +
    '<div class="ac-tag"><span class="ac-verb"></span><span class="ac-dots"><i></i><i></i><i></i></span></div>' +
    '<div class="ac-chip"><i class="ac-dot"></i><span>Base-1 is controlling</span><button class="ac-stop" type="button">Stop</button></div>';
  const mount = () => { if (!el.isConnected) document.body.append(el); };
  if (document.body) mount(); else document.addEventListener('DOMContentLoaded', mount);

  const arrow = el.querySelector('.ac-arrow');
  const burst = el.querySelector('.ac-burst');
  const ring = el.querySelector('.ac-ring');
  const tick = el.querySelector('.ac-tick');
  const tag = el.querySelector('.ac-tag');
  const verb = el.querySelector('.ac-verb');
  const chip = el.querySelector('.ac-chip');
  const stop = el.querySelector('.ac-stop');

  // Step kinds → what the arrow does about them. Anything else (a focus, a window move) just glides there.
  const TAP = new Set(['click', 'click_text', 'click_at', 'press_button', 'press', 'activate', 'choose', 'select', 'focus', 'tab', 'workspace', 'open_tab', 'close_tab', 'move_tab', 'menu', 'item']);
  const TYPE = new Set(['type', 'fill', 'set', 'enter', 'write', 'replace']);
  const SCROLL = new Set(['scroll', 'scroll_into_view', 'reveal']);
  const DIRS = { down: 0, up: 180, left: 90, right: -90 };
  // The arrow's drawn tip (round joins push it out past the path vertex) in overlay px, so it lands on the point.
  const TIPX = 3.8, TIPY = 1.7;

  let on = false, x = 0, y = 0, tx = 0, ty = 0, raf = 0, last = 0;
  let hideT = 0, tagT = 0, measureT = 0, ringA = null;
  let cw = 0, ch = 0, btnOff = [0, 0], btnW = 0, btnH = 0, chipBox = null;

  const ok = (at) => Array.isArray(at) && at[0] >= 0 && at[1] >= 0 && at[0] <= innerWidth && at[1] <= innerHeight;
  const frame = (t) => {
    const dt = Math.min(0.05, (t - last) / 1000 || 0.016);
    last = t;
    // Exponential glide: quick to leave, soft to land, frame-rate independent.
    const k = 1 - Math.exp(-dt * 15);
    x += (tx - x) * k;
    y += (ty - y) * k;
    arrow.style.transform = `translate3d(${(x - TIPX).toFixed(1)}px, ${(y - TIPY).toFixed(1)}px, 0)`;
    tag.style.transform = `translate3d(${(x + 17).toFixed(1)}px, ${(y - 12).toFixed(1)}px, 0)`;
    // The pill clamps inside this screen, and its Stop button's rect is what stays clickable (hit/rects).
    const cx = Math.min(Math.max(x + 16, 6), Math.max(6, innerWidth - cw - 6));
    const cy = Math.min(Math.max(y + 34, 6), Math.max(6, innerHeight - ch - 6));
    chip.style.transform = `translate3d(${cx.toFixed(1)}px, ${cy.toFixed(1)}px, 0)`;
    chipBox = [cx + btnOff[0], cy + btnOff[1], btnW, btnH];
    if (on || Math.abs(tx - x) > 0.5 || Math.abs(ty - y) > 0.5) raf = requestAnimationFrame(frame);
    else raf = 0;
  };
  const kick = () => { if (!raf) { last = performance.now(); raf = requestAnimationFrame(frame); } };
  const measure = () => {
    // The pill and its button, for clamping and the click shape — re-measured once shortly after showing, in
    // case the font finished loading between the first read and the first click.
    cw = chip.offsetWidth; ch = chip.offsetHeight;
    btnOff = [stop.offsetLeft, stop.offsetTop]; btnW = stop.offsetWidth; btnH = stop.offsetHeight;
  };
  const show = () => {
    on = true;
    clearTimeout(hideT);
    measure();
    clearTimeout(measureT);
    measureT = setTimeout(measure, 400);
    el.classList.add('on');
    kick();
  };
  const showTag = (word, typing) => {
    verb.textContent = word;
    tag.classList.toggle('typing', !!typing);
    tag.classList.add('show');
    clearTimeout(tagT);
    tagT = setTimeout(() => tag.classList.remove('show'), 1100);
  };
  const tapAt = () => {
    burst.style.transform = `translate3d(${tx.toFixed(1)}px, ${ty.toFixed(1)}px, 0)`;
    ringA?.cancel();
    ringA = ring.animate(
      [{ transform: 'scale(.4)', opacity: .95 }, { transform: 'scale(1.45)', opacity: 0 }],
      { duration: 430, easing: 'cubic-bezier(.2,.7,.3,1)' },
    );
  };
  const tickAt = (dir) => {
    const deg = DIRS[dir] ?? 0;
    burst.style.transform = `translate3d(${tx.toFixed(1)}px, ${ty.toFixed(1)}px, 0)`;
    tick.animate(
      [{ transform: `rotate(${deg}deg) translateY(-5px)`, opacity: .95 }, { transform: `rotate(${deg}deg) translateY(9px)`, opacity: 0 }],
      { duration: 520, easing: 'ease-out' },
    );
  };

  stop.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    api.send?.({ type: 'menu', id: 'stop', via: 'cursor' });
  });

  const api = {
    // Set by host.js: the bridge to the sidecar (its stop path).
    send: null,
    // hands on: true. `at` is this overlay's cursor spot (or null): show at once when it's ours to show on,
    // otherwise wait for the first in-bounds step — every overlay hears "on", only one screen has the action.
    begin(at) {
      clearTimeout(hideT);
      if (!on) {
        if (!ok(at)) return;
        x = tx = at[0]; y = ty = at[1];
        show();
      } else if (ok(at)) { tx = at[0]; ty = at[1]; }
    },
    // A step landed: glide there and say what it was (never what was typed).
    at(px, py, what = '', o = {}) {
      clearTimeout(hideT);
      if (!on) { x = tx = px; y = ty = py; show(); }
      else { tx = px; ty = py; kick(); }
      if (o.hover) { clearTimeout(tagT); tag.classList.remove('show'); return; }
      if (TAP.has(what)) { tapAt(); showTag('Click'); }
      else if (TYPE.has(what)) showTag('typing', true);
      else if (SCROLL.has(what)) { tickAt(o.dir); showTag('Scroll'); }
      else { clearTimeout(tagT); tag.classList.remove('show'); }
    },
    // hands on: false (or a new request superseded the turn): fade shortly after, so a follow-up call's steps
    // pick the arrow back up instead of it blinking out between them.
    end() {
      clearTimeout(hideT);
      hideT = setTimeout(() => {
        on = false;
        el.classList.remove('on');
        clearTimeout(tagT);
        tag.classList.remove('show');
      }, 700);
    },
    // The Stop button, in overlay px: the one spot that takes clicks while the app below is being controlled.
    hit(gx, gy) {
      return !!(on && chipBox && gx >= chipBox[0] && gy >= chipBox[1] && gx <= chipBox[0] + chipBox[2] && gy <= chipBox[1] + chipBox[3]);
    },
    rects: () => (on && chipBox ? [chipBox[0], chipBox[1], chipBox[2], chipBox[3]] : []),
    get busy() { return on; },
  };
  R.agentCursor = api;
})();
