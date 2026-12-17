// BRUSH-INKED DATA PROPS, drawn on the 2D overlay over the 3D picture (1920x1080 logical space).
// The shipped pack draws its numbers as set objects or as a rolling counter; long-form needs the whole prop
// vocabulary of the reference: a tipping scale, an analog gauge, a glowing area chart, a receipt printer,
// polaroid pop-ups and a name lower-third. They are drawn here, in the engine's own line language:
// wobbling black ink outlines (the same #141014 the sets ink to), flat fills from the palette, marker capitals.
//
// A shot names them: "props2d": [{ kind, id, in, out, ... }] with in/out in ABSOLUTE seconds (the brief compiler
// resolves words to times before the engine sees them). The brief compiler also assigns x/y from the safe bands,
// so a prop never lands on a face or on the counter: see pipeline/4_shot_briefs.py BANDS.
import { clamp, easeOut, easeOutBack, rng, fmtInt } from './util.js';

const INK = '#141014';
const LUCKY = 'Lucky', HAND = 'Hand';
const PAL = { gold: '#ffd34a', red: '#e2452f', green: '#5fe08a', paper: '#f4efe2', steel: '#9aa4b0', blue: '#78dcff' };

// a hand-drawn line: two passes with a little wobble, so it reads as a brush, not a vector
function wob(g, x1, y1, x2, y2, w = 6, seed = 1, col = INK) {
  const R = rng(seed);
  for (let p = 0; p < 2; p++) {
    g.beginPath(); g.strokeStyle = col; g.lineWidth = w * (p ? 0.6 : 1); g.lineCap = 'round';
    const n = 6, jx = (R() - 0.5) * 3, jy = (R() - 0.5) * 3;
    for (let i = 0; i <= n; i++) {
      const u = i / n, x = x1 + (x2 - x1) * u + (i && i < n ? (R() - 0.5) * 4 : 0) + jx * p;
      const y = y1 + (y2 - y1) * u + (i && i < n ? (R() - 0.5) * 4 : 0) + jy * p;
      i ? g.lineTo(x, y) : g.moveTo(x, y);
    }
    g.stroke();
  }
}
function panel(g, x, y, w, h, fill, seed = 3, o = {}) {
  g.save();
  g.beginPath();
  const R = rng(seed), j = o.jitter ?? 3;
  g.moveTo(x + R() * j, y + R() * j); g.lineTo(x + w - R() * j, y + R() * j);
  g.lineTo(x + w - R() * j, y + h - R() * j); g.lineTo(x + R() * j, y + h - R() * j); g.closePath();
  g.fillStyle = fill; g.globalAlpha = o.alpha ?? 0.94; g.fill(); g.globalAlpha = 1;
  g.lineWidth = o.line ?? 7; g.strokeStyle = INK; g.lineJoin = 'round'; g.stroke();
  g.restore();
}
function label(g, text, x, y, size, fill = PAL.paper, o = {}) {
  // edge: the ink halo as a fraction of the type size. A dark halo on a light card fills the counters of small
  // type and reads as a black bar at half resolution, so light-card labels pass a thin halo of their own colour.
  g.save();
  g.font = `${size}px ${o.font || LUCKY}`; g.textAlign = o.align || 'center'; g.textBaseline = 'middle';
  g.lineJoin = 'round';
  if (o.edge !== 0) { g.lineWidth = size * (o.edge ?? 0.18); g.strokeStyle = o.edgeColor || INK; g.strokeText(text, x, y); }
  g.fillStyle = fill; g.fillText(text, x, y);
  g.restore();
}

// ------------------------------------------------------------------ props
function gauge(g, p, t, u) {
  const { x, y } = p, R = p.r ?? 130, cx = x, cy = y;
  g.save();
  g.beginPath(); g.arc(cx, cy, R, Math.PI * 0.78, Math.PI * 2.22); g.lineWidth = 16; g.strokeStyle = INK; g.stroke();
  g.beginPath(); g.arc(cx, cy, R - 12, Math.PI * 0.78, Math.PI * 2.22); g.lineWidth = 10; g.strokeStyle = PAL.paper; g.stroke();
  // danger arc
  g.beginPath(); g.arc(cx, cy, R - 6, Math.PI * 0.86, Math.PI * 1.2); g.lineWidth = 18; g.strokeStyle = PAL.red; g.globalAlpha = 0.85; g.stroke(); g.globalAlpha = 1;
  for (let i = 0; i <= 10; i++) {
    const a = Math.PI * (0.78 + 1.44 * i / 10), r0 = R - 26, r1 = i % 5 === 0 ? R - 46 : R - 38;
    wob(g, cx + Math.cos(a) * r0, cy + Math.sin(a) * r0, cx + Math.cos(a) * r1, cy + Math.sin(a) * r1, 4, 11 + i);
  }
  const v = clamp((p.from ?? 0) + ((p.to ?? 1) - (p.from ?? 0)) * u, 0, 1);
  const a = Math.PI * (0.78 + 1.44 * v), wobble = u > 0 && u < 1 ? Math.sin(t * 34) * 0.03 : 0;
  wob(g, cx, cy, cx + Math.cos(a + wobble) * (R - 30), cy + Math.sin(a + wobble) * (R - 30), 9, 5, PAL.red);
  g.beginPath(); g.arc(cx, cy, 12, 0, Math.PI * 2); g.fillStyle = INK; g.fill();
  if (p.text) label(g, p.text, cx, cy + R * 0.62, p.size ?? 44, PAL.paper);
  g.restore();
}
function chart(g, p, t, u) {
  const w = p.w ?? 460, h = p.h ?? 260, x = p.x - w / 2, y = p.y - h / 2;
  panel(g, x, y, w, h, '#0d1a16', 7);
  const s = p.series && p.series.length ? p.series : [10, 18, 26, 22, 40, 62, 90, 78, 120];
  const mn = Math.min(...s), mx = Math.max(...s), n = s.length;
  const px = (i) => x + 26 + (w - 52) * i / (n - 1);
  const py = (v) => y + h - 30 - (h - 70) * (v - mn) / Math.max(1e-6, mx - mn);
  g.save();
  g.beginPath(); g.moveTo(px(0), y + h - 30);
  const upto = Math.max(1, Math.ceil(u * n));
  for (let i = 0; i < upto; i++) g.lineTo(px(i), py(s[i]));
  g.lineTo(px(upto - 1), y + h - 30); g.closePath();
  g.fillStyle = 'rgba(95,224,138,0.28)'; g.fill();
  g.beginPath();
  for (let i = 0; i < upto; i++) { const X = px(i), Y = py(s[i]); i ? g.lineTo(X, Y) : g.moveTo(X, Y); }
  g.lineWidth = 9; g.strokeStyle = PAL.green; g.lineJoin = 'round'; g.stroke();
  g.lineWidth = 3; g.strokeStyle = INK; g.stroke();
  g.restore();
  wob(g, x + 20, y + h - 30, x + w - 20, y + h - 30, 4, 9);
  if (p.text) label(g, p.text, p.x, y + 26, p.size ?? 40, PAL.gold);
}
function scale(g, p, t, u) {
  const x = p.x, y = p.y, w = p.w ?? 380;
  panel(g, x - w * 0.56, y - 40, w * 1.12, 300, '#efe7d4', 15, { alpha: 0.95, line: 7 });
  const tip = clamp(u, 0, 1) * (p.tilt ?? 0.28) * (u >= 1 ? 1 : 1) + (u > 0 && u < 1 ? Math.sin(t * 26) * 0.02 : 0);
  g.save();
  wob(g, x, y + 40, x, y + 190, 8, 3);                       // stand
  wob(g, x - w * 0.32, y + 190, x + w * 0.32, y + 190, 8, 4); // base
  const bx1 = x - w * 0.42, bx2 = x + w * 0.42;
  wob(g, bx1, y + 40 + Math.sin(tip) * w * 0.42, bx2, y + 40 - Math.sin(tip) * w * 0.42, 10, 5); // beam
  for (const [sgn, txt] of [[-1, p.left ?? ''], [1, p.right ?? '']]) {
    const ex = x + sgn * w * 0.42, ey = y + 40 - sgn * Math.sin(tip) * w * 0.42;
    wob(g, ex, ey, ex, ey + 70, 4, 6 + sgn);
    g.beginPath(); g.ellipse(ex, ey + 86, 62, 16, 0, 0, Math.PI * 2); g.fillStyle = PAL.paper; g.fill(); g.lineWidth = 6; g.strokeStyle = INK; g.stroke();
    if (txt) label(g, txt, ex, ey + 86, p.size ?? 34, INK, { edge: 0 });
  }
  g.beginPath(); g.arc(x, y + 40, 13, 0, Math.PI * 2); g.fillStyle = INK; g.fill();
  g.restore();
}
function receipt(g, p, t, u) {
  const lines = p.lines ?? [];
  if (!lines.length) return;                 // a receipt with no real lines is not drawn at all
  const w = p.w ?? 300, x = p.x - w / 2, y = p.y;
  const out = clamp(u, 0, 1);
  g.save();
  g.beginPath(); g.rect(x, y, w, 100); g.fillStyle = '#e8e2d2'; g.fill(); g.lineWidth = 7; g.strokeStyle = INK; g.stroke();
  label(g, p.text ?? 'THE BILL', x + w / 2, y + 54, Math.min(p.size ?? 40, 36), INK, { edge: 0 });
  const hh = 60 + 300 * out;
  g.beginPath(); g.rect(x + 18, y + 86, w - 36, hh); g.fillStyle = PAL.paper; g.fill(); g.strokeStyle = INK; g.lineWidth = 5; g.stroke();
  g.font = `${26}px ${HAND}`; g.fillStyle = '#2a2a30'; g.textAlign = 'left'; g.textBaseline = 'top';
  lines.forEach((l, i) => { const yy = y + 100 + i * 40; if (yy < y + 86 + hh - 10) g.fillText(l, x + 34, yy); });
  g.restore();
}
const IMG_CACHE = new Map();
function polaroid(g, p, t, u) {
  // no photo, no polaroid: a blank card reads as a rendering fault, not as a photograph
  if (!p.img) return;
  let im = IMG_CACHE.get(p.img);
  if (!im) { im = new Image(); im.src = p.img; IMG_CACHE.set(p.img, im); }
  if (!im.complete || !im.naturalWidth) return;
  const w = p.w ?? 300, h = w * 1.16, x = p.x - w / 2, y = p.y - h / 2;
  const s = u >= 1 ? 1 : easeOutBack(u), rot = (p.rot ?? -0.06) + Math.sin(t * 2) * 0.005;
  g.save(); g.translate(x + w / 2, y + h / 2); g.rotate(rot); g.scale(s, s); g.translate(-w / 2, -h / 2);
  panel(g, 0, 0, w, h, PAL.paper, 21, { alpha: 1, line: 6 });
  const pw = w - 36, ph = h * 0.68;
  const sc = Math.max(pw / im.naturalWidth, ph / im.naturalHeight);
  const dw = im.naturalWidth * sc, dh = im.naturalHeight * sc;
  g.save(); g.beginPath(); g.rect(18, 18, pw, ph); g.clip();
  g.drawImage(im, 18 + (pw - dw) / 2, 18 + (ph - dh) / 2, dw, dh);
  g.restore();
  g.strokeStyle = INK; g.lineWidth = 4; g.strokeRect(18, 18, pw, ph);
  if (p.caption) { g.font = `${Math.round(w * 0.11)}px ${HAND}`; g.fillStyle = '#20202a'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(p.caption, w / 2, h * 0.84); }
  g.restore();
}
function lowerThird(g, p, t, u) {
  // the box is measured from the text it holds: a fixed width clipped long names mid-word
  const nameSize = p.size ?? 44, subSize = nameSize * 0.55;
  g.save();
  g.font = `${nameSize}px ${HAND}`;
  const wName = p.name ? g.measureText(p.name).width : 0;
  g.font = `${subSize}px ${HAND}`;
  const wSub = p.sub ? g.measureText(p.sub).width : 0;
  g.restore();
  const w = Math.min(1180, Math.max(300, Math.ceil(Math.max(wName, wSub)) + 52));
  const h = 108, x = p.x, y = p.y;
  const k = clamp(u, 0, 1), wipe = p.wipeIn ?? Math.min(1, k * 3);
  g.save(); g.beginPath(); g.rect(x, y, w * easeOut(wipe), h); g.clip();
  panel(g, x, y, w, h, '#1c1a20', 33, { alpha: 0.92, line: 6 });
  if (p.name) label(g, p.name, x + 26, y + 40, nameSize, PAL.gold, { align: 'left', font: HAND });
  if (p.sub) label(g, p.sub, x + 26, y + 80, subSize, PAL.paper, { align: 'left', font: HAND });
  g.restore();
  wob(g, x, y + h, x + w * easeOut(wipe), y + h, 5, 12);
}

function tagCaption(g, p, t, u) {
  // a short caption in a box measured from its own text: the filler for a shot that carries no number
  const size = p.size ?? 64, text = p.text || '';
  if (!text) return;
  g.save(); g.font = `${size}px ${HAND}`;
  const w = Math.min(1240, Math.max(220, Math.ceil(g.measureText(text).width) + 56));
  g.restore();
  panel(g, p.x - w / 2, p.y - 52, w, 104, '#1c1a20', 41, { alpha: 0.92, line: 6 });
  label(g, text, p.x, p.y, size, PAL.paper, { align: 'center', font: HAND });
}
function fmtCompact(v, prefix = '', suffix = '') {
  // a rolling counter must never print raw billions across the frame: the same compact form the
  // label uses, so the number grows into place instead of overflowing
  const a = Math.abs(v);
  if (a >= 1e9) return prefix + (v / 1e9).toFixed(1).replace(/\.0$/, '') + 'B' + suffix;
  if (a >= 1e6) return prefix + (v / 1e6).toFixed(1).replace(/\.0$/, '') + 'M' + suffix;
  return prefix + fmtInt(Math.round(v)) + suffix;
}
export function counterValue(p, u) {
  // A year is not a quantity: it prints at its own value from the first frame it exists, never counting up
  // from a smaller number. A quantity keeps its roll, because the roll is what says "this is a total".
  if (p.plain) return p.to ?? 0;
  return (p.from ?? 0) + ((p.to ?? 1) - (p.from ?? 0)) * easeOut(clamp(u, 0, 1));
}
function counterProp(g, p, t, u) {
  const v = counterValue(p, u);
  const txt = p.plain ? String(Math.round(v)) : fmtCompact(v, p.prefix || '', p.suffix || '');
  label(g, txt, p.x, p.y, p.size ?? 140, p.color || PAL.gold);
  if (p.text) label(g, p.text, p.x, p.y - (p.size ?? 140) * 0.72, (p.size ?? 140) * 0.3, PAL.paper);
}

const DRAW = { gauge, chart, scale, receipt, polaroid, lowerthird: lowerThird, counter: counterProp,
               tagcaption: tagCaption };

// list: [{kind, in, out, x, y, ...}]; T absolute seconds
export function drawProps(g, list, T) {
  if (!list || !list.length) return;
  for (const p of list) {
    if (T < p.in || T > p.out) continue;
    // A number has to arrive early and hold: a counter that is still rolling two thirds of the way through its
    // screen time is a wrong number on screen, whatever it lands on. A fifth of the time, then it sits.
    const anim = p.kind === 'counter' ? Math.min(p.anim ?? 0.2, 0.2) : (p.anim ?? 0.5);
    const u = clamp((T - p.in) / Math.max(0.08, (p.out - p.in) * anim));
    const fn = DRAW[p.kind];
    if (!fn) continue;
    g.save();
    g.globalAlpha = 1;
    fn(g, p, T, u);
    g.restore();
  }
}
export { PAL as PROP_PALETTE };
