// v6 STORYTELLING PRIMITIVES: split panels and the evidence corkboard
//
// The engine tells a story with a small set of universal shots rather than a fixed office template. Each
// primitive is a LAYOUT plus a few STYLE options, and the count of combinations is the number of ways that shot
// can look - so a film can use the same primitive four times and not repeat itself. As with props and bodies,
// the layout is data: adding a panel arrangement is an entry here, not a change to the renderer.
//
//   SPLIT_LAYOUTS   8 arrangements of 2-6 panels in one frame
//   PANEL_STYLES    3 border and gutter treatments
//   drawSplitPanels(ctx, W, H, layoutId, styleId, fill)   fill(ctx, panel, index) draws inside a panel
//
//   CORK_TONES      3 board surfaces
//   PIN_LAYOUTS     4 arrangements of items on the board
//   STRING_PATTERNS 3 ways the string runs
//   drawCorkboard(ctx, W, H, variant, items)              items are {prop, label} entries

import { PALETTE, drawRoom, drawFigure, rect, roundRect } from './scene2d.js';
import { drawProp } from './props.js';

const INK = PALETTE.ink;
// local stroke helper: the renderer keeps its ink helpers private, and this module only needs the stroke weight
const ink = (ctx, lw) => { ctx.strokeStyle = INK; ctx.lineWidth = lw; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; };

// ------------------------------------------------------------------ split panels
// Panel boxes are fractions of the frame: [x, y, w, h]. The gutter is cut out of the frame, not added around
// it, so a two-panel split gives each panel half the picture rather than 46% of it.
export const SPLIT_LAYOUTS = {
  'two-columns': [[0, 0, 0.5, 1], [0.5, 0, 0.5, 1]],
  'two-rows': [[0, 0, 1, 0.5], [0, 0.5, 1, 0.5]],
  'three-columns': [[0, 0, 1 / 3, 1], [1 / 3, 0, 1 / 3, 1], [2 / 3, 0, 1 / 3, 1]],
  'three-rows': [[0, 0, 1, 1 / 3], [0, 1 / 3, 1, 1 / 3], [0, 2 / 3, 1, 1 / 3]],
  'hero-left': [[0, 0, 0.62, 1], [0.62, 0, 0.38, 0.5], [0.62, 0.5, 0.38, 0.5]],
  'hero-top': [[0, 0, 1, 0.6], [0, 0.6, 0.5, 0.4], [0.5, 0.6, 0.5, 0.4]],
  'four-grid': [[0, 0, 0.5, 0.5], [0.5, 0, 0.5, 0.5], [0, 0.5, 0.5, 0.5], [0.5, 0.5, 0.5, 0.5]],
  'six-grid': [
    [0, 0, 1 / 3, 0.5], [1 / 3, 0, 1 / 3, 0.5], [2 / 3, 0, 1 / 3, 0.5],
    [0, 0.5, 1 / 3, 0.5], [1 / 3, 0.5, 1 / 3, 0.5], [2 / 3, 0.5, 1 / 3, 0.5],
  ],
};
export const SPLIT_LAYOUT_IDS = Object.keys(SPLIT_LAYOUTS);

export const PANEL_STYLES = {
  // gutter: fraction of the frame's width between panels; border: ink weight in px; shadow: drop under a panel
  ink: { gutter: 0.012, border: 9, shadow: 0.35, paper: PALETTE.paper },
  paper: { gutter: 0.026, border: 0, shadow: 0.0, paper: PALETTE.paperDeep },
  thin: { gutter: 0.006, border: 4, shadow: 0.20, paper: PALETTE.paper },
};
export const PANEL_STYLE_IDS = Object.keys(PANEL_STYLES);

export function drawSplitPanels(ctx, W, H, layoutId, styleId, fill) {
  const layout = SPLIT_LAYOUTS[layoutId] || SPLIT_LAYOUTS['two-columns'];
  const st = PANEL_STYLES[styleId] || PANEL_STYLES.ink;
  const g = W * st.gutter;
  ctx.fillStyle = st.paper;
  ctx.fillRect(0, 0, W, H);
  layout.forEach(([fx, fy, fw, fh], i) => {
    // the gutter comes out of the panel box, so panels never overlap the frame edge
    const x = fx * W + (fx > 0 ? g / 2 : 0);
    const y = fy * H + (fy > 0 ? g / 2 : 0);
    const w = fw * W - (fx > 0 ? g / 2 : 0) - (fx + fw < 1 ? g / 2 : 0);
    const h = fh * H - (fy > 0 ? g / 2 : 0) - (fy + fh < 1 ? g / 2 : 0);
    // the fill callback draws in PANEL space: origin at the panel's top-left, so a scene does not need to know
    // where on the frame its panel sits. Without this every panel draws at the frame origin and only the first
    // one is visible - which is exactly how the first version of this sheet came out half blank.
    const panel = { x: 0, y: 0, w, h, index: i };
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
    ctx.translate(x, y);
    fill(ctx, panel, i);
    ctx.restore();
    if (st.border) {
      ctx.save();
      ctx.strokeStyle = INK;
      ctx.lineWidth = st.border;
      ctx.strokeRect(x + st.border / 2, y + st.border / 2, w - st.border, h - st.border);
      ctx.restore();
    }
  });
  return layout.length;
}

// ------------------------------------------------------------------ the evidence corkboard
export const CORK_TONES = {
  cork: { base: '#b08154', fleck: '#8c6239', light: '#c99b6d' },
  dark: { base: '#8a5f3a', fleck: '#6b4526', light: '#a3764c' },
  linen: { base: '#c9bda2', fleck: '#b0a184', light: '#ded4bb' },
};
export const CORK_TONE_IDS = Object.keys(CORK_TONES);

export const PIN_LAYOUTS = {
  scattered: (n, W, H) => Array.from({ length: n }, (_, i) => ({
    x: W * (0.14 + 0.72 * ((i * 0.37) % 1)), y: H * (0.18 + 0.6 * ((i * 0.61) % 1)),
    rot: ((i * 37) % 11) - 5,
  })),
  'two-clusters': (n, W, H) => Array.from({ length: n }, (_, i) => {
    const left = i % 2 === 0;
    const k = Math.floor(i / 2);
    return {
      x: W * (left ? 0.10 + 0.26 * (k % 3) / 3 : 0.58 + 0.26 * (k % 3) / 3),
      y: H * (0.18 + 0.58 * ((k % 2) * 0.5 + Math.floor(k / 3) * 0.24)),
      rot: left ? -4 + (k % 3) * 2 : 3 - (k % 3) * 2,
    };
  }),
  'timeline-row': (n, W, H) => Array.from({ length: n }, (_, i) => ({
    x: W * (0.10 + 0.80 * (n === 1 ? 0.5 : i / (n - 1))), y: H * (0.46 + (i % 2 ? 0.10 : -0.10)),
    rot: (i % 2 ? 3 : -3),
  })),
  radial: (n, W, H) => Array.from({ length: n }, (_, i) => {
    const a = (i / Math.max(1, n)) * Math.PI * 2 - Math.PI / 2;
    return { x: W * (0.5 + 0.30 * Math.cos(a)), y: H * (0.5 + 0.34 * Math.sin(a)), rot: (i % 5) * 3 - 6 };
  }),
};
export const PIN_LAYOUT_IDS = Object.keys(PIN_LAYOUTS);

export const STRING_PATTERNS = {
  none: () => [],
  chain: (pins) => pins.slice(0, -1).map((p, i) => [p, pins[i + 1]]),
  web: (pins) => {
    const out = [];
    for (let i = 0; i < pins.length; i++) {
      for (let j = i + 2; j < pins.length; j++) {
        if ((i + j) % 3 === 0) out.push([pins[i], pins[j]]);
      }
    }
    return out;
  },
};
export const STRING_PATTERN_IDS = Object.keys(STRING_PATTERNS);

export const CORK_VARIANTS = CORK_TONE_IDS.length * PIN_LAYOUT_IDS.length * STRING_PATTERN_IDS.length;

function corkTexture(ctx, W, H, tone) {
  ctx.fillStyle = tone.base;
  ctx.fillRect(0, 0, W, H);
  // deterministic speckle: the board is a surface, not noise, so the same seed draws the same board every time
  let s = 20261217;
  const rnd = () => ((s = (Math.imul(s, 1103515245) + 12345) >>> 0) / 4294967296);
  for (let i = 0; i < 9000; i++) {
    const x = rnd() * W, y = rnd() * H, r = 1 + rnd() * 2.6;
    ctx.fillStyle = rnd() > 0.5 ? tone.fleck : tone.light;
    ctx.globalAlpha = 0.12 + rnd() * 0.22;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  // a soft shadow in from the frame, so the board is a surface under light rather than a flat colour
  const vg = ctx.createRadialGradient(W * 0.5, H * 0.45, H * 0.25, W * 0.5, H * 0.5, H * 0.95);
  vg.addColorStop(0, 'rgba(255,255,255,0.10)');
  vg.addColorStop(1, 'rgba(40,24,10,0.34)');
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, W, H);
}

function frameOf(ctx, W, H) {
  const t = Math.max(10, W * 0.014);
  ctx.fillStyle = PALETTE.woodDark;
  ctx.fillRect(0, 0, W, t);
  ctx.fillRect(0, H - t, W, t);
  ctx.fillRect(0, 0, t, H);
  ctx.fillRect(W - t, 0, t, H);
  ink(ctx, Math.max(3, W * 0.002));
  ctx.strokeRect(t * 0.5, t * 0.5, W - t, H - t);
}

/**
 * An evidence board: pinned items, pins, and the string that says which item accuses which.
 * items: [{ prop: 'document', label: 'INVOICE 12' }] - drawn as pinned cards, so the board is made of the same
 * prop library the rest of the engine uses.
 */
export function drawCorkboard(ctx, W, H, variant = {}, items = []) {
  const tone = CORK_TONES[variant.tone] || CORK_TONES.cork;
  const layoutFn = PIN_LAYOUTS[variant.layout] || PIN_LAYOUTS.scattered;
  const stringFn = STRING_PATTERNS[variant.string] || STRING_PATTERNS.chain;
  corkTexture(ctx, W, H, tone);
  const n = Math.max(1, items.length);
  const slots = layoutFn(n, W * 0.86, H * 0.80).map((p) => ({ ...p, x: p.x + W * 0.07, y: p.y + H * 0.10 }));
  const pins = [];
  slots.forEach((slot, i) => {
    const item = items[i] || { prop: 'document', label: '' };
    const cardW = W * (0.13 + ((i * 7) % 3) * 0.012);
    const cardH = cardW * 1.24;
    ctx.save();
    ctx.translate(slot.x, slot.y);
    ctx.rotate((slot.rot * Math.PI) / 180);
    // the card's shadow on the cork: a pinned card sits above the board, it does not lie on it
    ctx.save();
    ctx.globalAlpha = 0.28;
    ctx.fillStyle = '#2a1a0c';
    roundRect(ctx, -cardW / 2 + 8, -cardH / 2 + 10, cardW, cardH, 4);
    ctx.fill();
    ctx.restore();
    roundRect(ctx, -cardW / 2, -cardH / 2, cardW, cardH, 4, PALETTE.paper, Math.max(2, W * 0.0016));
    // the item itself, drawn from the prop library inside the card
    ctx.save();
    ctx.beginPath();
    ctx.rect(-cardW / 2 + cardW * 0.06, -cardH / 2 + cardH * 0.06, cardW * 0.88, cardH * 0.74);
    ctx.clip();
    drawProp(ctx, item.prop, -cardW * 0.44, -cardH * 0.42, cardW * 0.88, cardH * 0.70, {});
    ctx.restore();
    if (item.label) {
      ctx.fillStyle = INK;
      ctx.font = `bold ${Math.round(cardW * 0.13)}px Arial`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      ctx.fillText(item.label, 0, cardH * 0.42);
    }
    // the pin
    const px = 0, py = -cardH * 0.40;
    ctx.beginPath();
    ctx.arc(px, py, W * 0.0075, 0, Math.PI * 2);
    ctx.fillStyle = PALETTE.accent[0];
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = Math.max(2, W * 0.0012);
    ctx.stroke();
    pins.push({ x: slot.x + px, y: slot.y + py });
    ctx.restore();
  });
  // the string goes over the cards, under the frame
  const pairs = stringFn(pins);
  if (pairs.length) {
    ctx.save();
    ctx.strokeStyle = '#b3312a';
    ctx.lineWidth = Math.max(2.5, W * 0.0022);
    ctx.lineCap = 'round';
    for (const [a, b] of pairs) {
      const mx = (a.x + b.x) / 2 + (b.y - a.y) * 0.05;
      const my = (a.y + b.y) / 2 - (b.x - a.x) * 0.05;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.quadraticCurveTo(mx, my, b.x, b.y);
      ctx.stroke();
    }
    ctx.restore();
  }
  frameOf(ctx, W, H);
  return { pins: pins.length, strings: pairs.length, cards: slots.length };
}

// ------------------------------------------------------------------ map_journey
// A map is a grammar too: land, water, a grid, named points, and a route that draws itself. Nothing here knows
// which story it is in - the points come from the shot, so a journey across a country and a journey across an
// office floor use the same primitive.
export const MAP_TONES = {
  atlas:  { land: '#e8dcc0', water: '#a9c4cc', ink: '#3a3128', route: '#b3312a', grid: 'rgba(58,49,40,0.16)' },
  night:  { land: '#3a4048', water: '#26323a', ink: '#e6dcc8', route: '#e0b45a', grid: 'rgba(230,220,200,0.14)' },
  print:  { land: '#f2ead8', water: '#cfd8d2', ink: '#2b2620', route: '#2f6f8f', grid: 'rgba(43,38,32,0.12)' },
};
export const MAP_TONE_IDS = Object.keys(MAP_TONES);

function blobPath(ctx, cx, cy, rx, ry, seed = 3, wobble = 0.12, n = 26) {
  let s = seed;
  const rnd = () => ((s = (Math.imul(s, 1103515245) + 12345) >>> 0) / 4294967296);
  ctx.beginPath();
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2;
    const k = 1 + (rnd() - 0.5) * 2 * wobble;
    const x = cx + Math.cos(a) * rx * k, y = cy + Math.sin(a) * ry * k;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

/**
 * drawMapJourney(ctx, W, H, { tone, points: [{x, y, label}], progress, route })
 * x and y are fractions of the frame. progress 0..1 draws the route as far as the traveller has got, so a film can
 * animate it frame by frame instead of cutting to a finished map.
 */
export function drawMapJourney(ctx, W, H, opts = {}) {
  const tone = MAP_TONES[opts.tone] || MAP_TONES.atlas;
  const points = opts.points || [];
  ctx.fillStyle = tone.water;
  ctx.fillRect(0, 0, W, H);
  // land: two overlapping blobs, so the coast is not one smooth oval
  ctx.fillStyle = tone.land;
  blobPath(ctx, W * 0.46, H * 0.52, W * 0.36, H * 0.40, 7, 0.10);
  ctx.fill();
  blobPath(ctx, W * 0.74, H * 0.34, W * 0.20, H * 0.24, 19, 0.14);
  ctx.fill();
  ctx.strokeStyle = tone.ink;
  ctx.lineWidth = Math.max(2, W * 0.0018);
  blobPath(ctx, W * 0.46, H * 0.52, W * 0.36, H * 0.40, 7, 0.10);
  ctx.stroke();
  blobPath(ctx, W * 0.74, H * 0.34, W * 0.20, H * 0.24, 19, 0.14);
  ctx.stroke();
  // a river, because a map without one is a shape
  ctx.beginPath();
  ctx.moveTo(W * 0.18, H * 0.20);
  ctx.bezierCurveTo(W * 0.30, H * 0.40, W * 0.24, H * 0.58, W * 0.42, H * 0.72);
  ctx.bezierCurveTo(W * 0.56, H * 0.84, W * 0.60, H * 0.88, W * 0.72, H * 0.96);
  ctx.strokeStyle = tone.water;
  ctx.lineWidth = Math.max(3, W * 0.006);
  ctx.stroke();
  ctx.strokeStyle = tone.ink;
  ctx.lineWidth = Math.max(1.5, W * 0.0012);
  ctx.stroke();
  // grid
  ctx.strokeStyle = tone.grid;
  ctx.lineWidth = Math.max(1, W * 0.0012);
  for (let i = 1; i < 8; i++) {
    ctx.beginPath(); ctx.moveTo((W * i) / 8, 0); ctx.lineTo((W * i) / 8, H); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, (H * i) / 6); ctx.lineTo(W, (H * i) / 6); ctx.stroke();
  }
  if (!points.length) return { points: 0, travelled: 0 };
  // route: a gentle curve between consecutive points, drawn as far as progress allows
  const pts = points.map((p) => [p.x * W, p.y * H]);
  const progress = Math.max(0, Math.min(1, opts.progress ?? 1));
  const segs = [];
  let total = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, y0] = pts[i], [x1, y1] = pts[i + 1];
    const mx = (x0 + x1) / 2 + (y1 - y0) * 0.18, my = (y0 + y1) / 2 - (x1 - x0) * 0.18;
    const len = Math.hypot(x1 - x0, y1 - y0) * 1.08;
    segs.push({ x0, y0, mx, my, x1, y1, len });
    total += len;
  }
  let remaining = total * progress;
  ctx.strokeStyle = tone.route;
  ctx.lineWidth = Math.max(4, W * 0.0035);
  ctx.lineCap = 'round';
  ctx.setLineDash([Math.max(8, W * 0.012), Math.max(6, W * 0.009)]);
  let traveller = pts[0];
  for (const sg of segs) {
    if (remaining <= 0) break;
    const f = Math.min(1, remaining / sg.len);
    ctx.beginPath();
    ctx.moveTo(sg.x0, sg.y0);
    // sample the quadratic so a partial segment ends where the line actually is
    const steps = 24;
    for (let k = 1; k <= steps * f; k++) {
      const t = k / steps;
      const x = (1 - t) * (1 - t) * sg.x0 + 2 * (1 - t) * t * sg.mx + t * t * sg.x1;
      const y = (1 - t) * (1 - t) * sg.y0 + 2 * (1 - t) * t * sg.my + t * t * sg.y1;
      ctx.lineTo(x, y);
      if (k === Math.floor(steps * f)) traveller = [x, y];
    }
    ctx.stroke();
    remaining -= sg.len;
  }
  ctx.setLineDash([]);
  // pins and labels
  points.forEach((p, i) => {
    const [x, y] = pts[i];
    ctx.beginPath();
    ctx.arc(x, y, Math.max(6, W * 0.0075), 0, Math.PI * 2);
    ctx.fillStyle = tone.ink;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x, y, Math.max(3, W * 0.0035), 0, Math.PI * 2);
    ctx.fillStyle = tone.land;
    ctx.fill();
    if (p.label) {
      ctx.fillStyle = tone.ink;
      ctx.font = `bold ${Math.round(W * 0.016)}px Arial`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(p.label, x + W * 0.014, y - H * 0.02);
    }
  });
  // the traveller
  ctx.beginPath();
  ctx.arc(traveller[0], traveller[1], Math.max(8, W * 0.010), 0, Math.PI * 2);
  ctx.fillStyle = tone.route;
  ctx.fill();
  ctx.strokeStyle = tone.ink;
  ctx.lineWidth = Math.max(2, W * 0.0018);
  ctx.stroke();
  return { points: points.length, travelled: total * progress };
}
