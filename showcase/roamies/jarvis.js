// Base-1's look for the sidekick: the icon itself. A soft-cornered blue tile with two line eyes, written as
// LED cells — a solid face lit from the top left, with the eyes cut out of the light so they read black
// against it. It breathes, squashes on a bounce, blinks, squints when it's sleepy, leans its eyes in when
// it's angry, follows the cursor with its gaze and sweeps it while it thinks; the voice pulses the tile.
// The cursor form is the same face at pointer size with a bright tick at the hotspot, and the moments the
// goo blob acts out (heart, bolt, alarm, anger, flame) become HUD read-outs beside it.
// Everything else (following, bubbles, tools, sizes) is the same sidekick; 10-dither.js calls into this when
// the look is 'jarvis'. Pure drawing: it only writes LED cells through the kit it's given.
(() => {
  const R = window.Roamie;
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const smooth = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));

  // The face as a superellipse: round enough to read as a circle, square enough to read as the icon.
  const face = (u, w, n = 3) => Math.pow(Math.abs(u), n) + Math.pow(Math.abs(w), n);

  // Lit from the top left: a bright patch up there, the base blue over the middle, a dark rim on the edge
  // and a shadow where it turns away. `e` is how far out the point is (0 centre, 1 edge).
  const shade = (u, w, e) => {
    const h = 0.5 - (u * 0.5 + w * 0.62);
    if (e > 0.87) return 1;
    if (h > 0.8 && e < 0.55) return 4;
    if (h > 0.57) return 3;
    if (h < 0.3 && e > 0.45) return 1;
    return 2;
  };

  // One eye, in the face's own units (u across, w down): a tall rounded bar. `open` closes it down to a
  // short horizontal line (a blink), `squint` shortens it (sleepy or happy), `slant` leans its inner end
  // down (angry), and the gaze shifts it a little. `s` is which side it's on (-1 left, 1 right).
  const eye = (u, w, s, o) => {
    const eu = s * 0.33 + o.gazeX + o.slant * w * (s > 0 ? -1 : 1);
    const du = Math.abs(u - eu);
    if (o.closed) return du <= 0.17 && Math.abs(w - o.gazeY) <= 0.055;
    const eh = 0.34 * o.squint * (0.16 + 0.84 * o.open);
    const ew = 0.115;
    const dw = Math.max(0, Math.abs(w - o.gazeY) - Math.max(0, eh - ew));
    return du * du + dw * dw <= ew * ew;
  };

  // What the eyes are doing for this frame: where they look, how open they are, and how they lean.
  const eyes = (st, voice) => {
    const sleepy = st.sleepy > 0.5;
    const angry = st.feel === 'angry' || st.feel === 'shout' || st.act === 'upset';
    const open = clamp(st.open ?? 1, 0, 1);
    const o = {
      gazeX: clamp(st.look?.[0] ?? 0, -1, 1) * 0.13,
      gazeY: clamp(st.look?.[1] ?? 0, -1, 1) * 0.08,
      open, squint: sleepy ? 0.34 : (st.happy > 0.5 ? 0.74 : 1) * (1 + voice * 0.16),
      closed: open < 0.42, slant: angry ? 0.16 : 0,
    };
    if (st.mode === 'think') o.gazeX = Math.sin(st.t * 2.6) * 0.4; // the gaze sweeps while it thinks
    return o;
  };

  // HUD glyphs for the blob's moments, drawn as read-outs beside the face: heart, bolt, alarm, anger, flame.
  const GLYPH = {
    heart: ['.##.##.', '#######', '#######', '.#####.', '..###..', '...#...'],
    bolt: ['...##', '..##.', '.##..', '#####', '..##.', '.##..', '##...'],
    excl: ['##', '##', '##', '##', '..', '##'],
    clock: ['..###..', '.#...#.', '#..#..#', '#..##.#', '#.....#', '.#...#.', '..###..'],
    anger: ['#...#', '.#.#.', '..#..', '.#.#.', '#...#'],
    flame: ['..#...', '..##..', '.###.#', '.#####', '######', '##.###', '#...##', '.####.'],
  };

  R.jarvis = {
    // Voice level: rises while it talks or hears you, settles to a slow breath otherwise.
    level(st) {
      const t = st.t;
      if (st.mode === 'talk' && st.voice != null) return clamp(0.3 + st.voice * 0.9, 0, 1); // the real voice
      if (st.mode === 'talk') return clamp(0.45 + 0.35 * Math.abs(Math.sin(t * 11.3)) * Math.abs(Math.sin(t * 2.9 + 1)) + 0.2 * Math.sin(t * 23), 0, 1);
      if (st.mode === 'listen' || st.mode === 'type') return clamp(st.heard ?? 0.35 + 0.3 * Math.abs(Math.sin(t * 4.1)), 0, 1);
      if (st.mode === 'think') return 0.25;
      return 0.12 + 0.05 * Math.sin(t * 1.4);
    },

    // The face. st: { t, mode, act, actA, open, look:[x,y], speed, sq, wide, dizzy, sleepy }
    // cx, cy are cells; rad the radius in cells. put(x, y, level) writes a cell, the brightest write wins,
    // so the eyes are written instead of the tile (level 0), never on top of it.
    body(k, cx, cy, rad, st) {
      const { put } = k, t = st.t;
      const v = this.level(st);
      const mode = st.mode, A = st.act;
      const sleepy = st.sleepy > 0.5;
      // Squash from the body's bounces, and a pulse out when it hears or speaks.
      const sx = 1 + st.sq * 0.05, sy = 1 - st.sq * 0.04;
      const voice = mode === 'talk' || mode === 'listen' || mode === 'type' ? v : A === 'hype' ? 0.7 : 0;
      const breath = 1 + (sleepy ? 0.02 : 0.012) * Math.sin(t * 1.4) + voice * 0.05;
      const r = rad * breath;
      // Upset (or a voice that's angry or shouting): a tremor. Hype hops it up a touch.
      const shake = A === 'upset' && st.actA % 0.9 < 0.32 ? Math.sin(t * 48) * 0.6
        : st.feel === 'angry' || st.feel === 'shout' ? Math.sin(t * 48) * 0.35 : 0;
      const ox = Math.round(cx + shake), oy = Math.round(cy - (A === 'hype' ? Math.abs(Math.sin(t * 6.5)) * r * 0.07 : 0));
      const eo = eyes(st, voice);
      const span = Math.ceil(r * Math.max(sx, sy)) + 2;
      for (let gy = -span; gy <= span; gy++) for (let gx = -span; gx <= span; gx++) {
        const u = gx / (r * sx), w = gy / (r * sy);
        const e = face(u, w);
        if (e > 1) continue;
        // The eyes are holes in the light, so they read black against the tile.
        if (eye(u, w, -1, eo) || eye(u, w, 1, eo)) { put(ox + gx, oy + gy, 0); continue; }
        put(ox + gx, oy + gy, shade(u, w, e));
      }
    },

    // Cursor form: the same face at pointer size (cx, cy), with a short bright tick from the hotspot
    // (hx, hy), where the arrow's tip would be, so it still reads as a pointer. It holds still at rest (the
    // native follower shows a still picture of it while it follows); it turns a touch while it's busy.
    cursor(k, cx, cy, hx, hy, st) {
      const { put, L } = k, t = st.t, v = this.level(st), A = st.act;
      const rad = 4.6 + (st.mode === 'talk' || st.mode === 'listen' || st.mode === 'type' ? v * 0.5 : 0)
        + (A === 'hype' ? 0.5 * Math.abs(Math.sin(t * 6.5)) : 0);
      const eo = eyes(st, v);
      const span = Math.ceil(rad) + 1;
      for (let gy = -span; gy <= span; gy++) for (let gx = -span; gx <= span; gx++) {
        const u = gx / rad, w = gy / rad;
        const e = face(u, w);
        if (e > 1) continue;
        if (eye(u, w, -1, eo) || eye(u, w, 1, eo)) { put(cx + gx, cy + gy, 0); continue; }
        put(cx + gx, cy + gy, shade(u, w, e));
      }
      const dx = cx - hx, dy = cy - hy, n = Math.hypot(dx, dy) || 1;
      for (let i = 0; i <= 2; i++) put(hx + (dx / n) * i, hy + (dy / n) * i, i === 0 ? L : L - 1);
      if (st.mode === 'think') { const a = t * 5; put(cx + Math.cos(a) * (rad + 1.5), cy + Math.sin(a) * (rad + 1.5), L); }
    },

    // The blob's moments as HUD read-outs: a bracketed panel with the glyph, a pulsing ring and a short label.
    // Returns nothing; draws with put. gx, gy: the panel's bottom-centre cell.
    readout(k, gx, gy, icon, a, dur, small) {
      const { put, L } = k;
      const rows = GLYPH[icon];
      if (!rows) return;
      const sc = small ? 1 : 2, w = rows[0].length * sc, h = rows.length * sc;
      // Brackets fly out from the glyph and settle; they close again at the end.
      const open = smooth(a / 0.22) * (1 - smooth((a - (dur - 0.2)) / 0.2));
      if (open < 0.02) return;
      const pad = Math.round(2 + 2 * open), x0 = gx - Math.ceil(w / 2) - pad, x1 = gx + Math.floor(w / 2) + pad, y0 = gy - h - pad * 2, y1 = gy;
      const arm = Math.max(1, Math.round(3 * open));
      for (const [x, y, dx, dy] of [[x0, y0, 1, 1], [x1, y0, -1, 1], [x0, y1, 1, -1], [x1, y1, -1, -1]]) {
        for (let i = 0; i <= arm; i++) { put(x + dx * i, y, L - 1); put(x, y + dy * i, L - 1); }
      }
      // A scan line drops through the panel as it opens.
      if (a < 0.4) { const sy = Math.round(y0 + (y1 - y0) * (a / 0.4)); for (let x = x0 + 1; x < x1; x++) put(x, sy, 2); }
      // The glyph: hot cells, flickering in like a projector for its first moment.
      if (a > 0.12) rows.forEach((row, j) => {
        for (let i = 0; i < row.length; i++) if (row[i] === '#') {
          if (a < 0.3 && ((i * 7 + j * 3 + Math.floor(a * 40)) % 3) === 0) continue;
          for (let p = 0; p < sc; p++) for (let q = 0; q < sc; q++) put(gx - Math.ceil(w / 2) + i * sc + q, y0 + pad + j * sc + p, L);
        }
      });
      // A small bar under the panel fills over the moment, like a HUD timer.
      const fill = Math.round((x1 - x0 - 2) * clamp(a / dur, 0, 1));
      for (let x = 0; x <= x1 - x0 - 2; x++) put(x0 + 1 + x, y1 + 2, x <= fill ? 2 : 1);
    },
  };
})();
