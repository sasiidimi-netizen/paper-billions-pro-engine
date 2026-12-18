// Flat, outlined, drawn characters on billboard cards placed in the lit 3D sets (references/04-characters-and-mouths.md).
// Round head 32-42% of height, bean body with no neck, single-stroke arms/legs, 3-4 stroke fingers, dot eyes, arc brows,
// no nose. Every ink line goes through the brush renderer (brush.js): bold (0.066 x head radius), swelling and thinning along
// the stroke, tapered at open ends. Shapes are lit from the scene's nearest lamp (litFill: a hard warm rim crescent on the lamp
// side, a soft cool shadow crescent on the far side, a warm glow); the light comes from the cast data or the shot ("light").
// Characters ACT: every frame is drawn from interpolated pose parameters (arms, hands, lean, squash, head tilt), so there are
// in-betweens, not pose swaps. Hands can grip props (mug, drive, papers, phone), sit flat on a head or chest, point, or make fists.
// Reactions are their own drawings: eye kinds (open, wide, pin, side, half, closed, happy), per-brow raise, mouth scale,
// glasses pop, sparkles, surprise marks.
// Mouths: 6 drawn shapes timed to the sounds of the words: X closed, A small open, E wide/teeth, D open, O round, F teeth-on-lip,
// plus rest mouths (smile, flat, frown, bigSmile, OO scream).
// The designs themselves (colours, hair, glasses, arm weight...) are data: template/cast/default.json.
import * as THREE from 'three';
import { brushify } from './brush.js';

// the drawn line, in the card's own texture: #141014 measured 4.6/255 once the grade had run on it, which reads as a
// dark edge rather than ink. The reference's line is essentially pure black, so this is black with the faintest warm cast.
const INK = '#050406';
const hexToRgb = (h) => { h = h.replace('#', ''); return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)); };
const rgbToHex = (c) => '#' + c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
export const mix = (a, b, t) => { const A = hexToRgb(a), B = hexToRgb(b); return rgbToHex(A.map((v, i) => v + (B[i] - v) * t)); };
export const shade = (c, t) => (t >= 0 ? mix(c, '#ffffff', t) : mix(c, '#000000', -t));
// A face smaller than this on screen (projected head height, output pixels) cannot carry spectacles: the lens ring
// and its glare cover most of the eye and read as a googly eyeball. One threshold gates both the lens and the glare.
export const GLASS_MIN_HEAD_PX = 90;

// ------------------------------------------------------------------ primitives
function inkStroke(g, lw) { g.lineWidth = lw; g.strokeStyle = INK; g.lineCap = 'round'; g.lineJoin = 'round'; g.stroke(); }
// Scene lighting on every drawn shape. L = the nearest practical light as seen from the character: direction (x, y in
// -1..1, +x = toward screen right), colour, rim strength, shadow depth. Layers, all clipped to the shape:
//  1. a hard BRIGHT RIM crescent on the lit edge (the shape shifted away from the light leaves it uncovered),
//  2. a soft cool SHADOW crescent on the far side (a blurred copy of the shape pushed toward the light is lit, the rest is shade),
//  3. a warm glow spilling in from the light side.
function litFill(g, path, base, L, box, lw, o = {}) {
  // ONE FLAT TONE PER SHAPE, AND NOTHING ELSE UNLESS THE SET ASKS.
  //
  // This used to paint a rim band, a blurred copy of the shape offset toward the light filled with the lit tone over a
  // shadow tone, and a radial warm glow on top - a lit 3D volume, painted by hand, before the card ever reached the
  // scene. Measured inside one torso that is a luma spread of 24.7/255 on s2 and 41.5 on s19, against 0.8-2.3 on the
  // reference, whose shapes are flat plates. No light change could ever have fixed it: it is paint.
  //
  // So a shape is one colour now. A shape that wants shading asks for exactly one crescent, by number, and gets a hard
  // band of one darker tone - not a gradient, because a crescent with a soft edge is the thing being removed under a
  // different name. Default flat, exception authored.
  const [x0, y0, x1, y1] = box;
  const w = x1 - x0, h = y1 - y0;
  const warm = L.color || '#ffe2b8';
  const lit = shade(mix(base, warm, 0.10), 0.0);
  g.save(); path(); g.clip();
  g.fillStyle = lit; g.fillRect(x0 - 40, y0 - 40, w + 80, h + 80);
  const cr = o.crescent;
  if (cr && typeof cr === 'object') {
    // the field is `edge`, not `side`: `side` already exists in the staging data, accepts "R" and is a hard error on
    // "L", and two fields with one name in different places is a night lost to confusion. Full words, no abbreviations.
    const edge = ['left', 'right', 'top', 'bottom'].includes(cr.edge) ? cr.edge : 'left';
    const depth = Math.max(0.02, Math.min(0.9, cr.depth ?? 0.18));   // how far in from that edge, fraction of the short side
    const along = Math.max(0.05, Math.min(1.0, cr.width ?? 0.35));   // how far along the edge it runs
    const dark = Math.max(0.02, Math.min(0.80, cr.dark ?? 0.22));    // how much darker than the fill
    g.fillStyle = shade(lit, -dark);
    if (edge === 'left' || edge === 'right') {
      const bw = w * depth, bh = h * along;
      g.fillRect(edge === 'left' ? x0 : x1 - bw, y0 + (h - bh) / 2, bw, bh);
    } else {
      const bh = h * depth, bw = w * along;
      g.fillRect(x0 + (w - bw) / 2, edge === 'top' ? y0 : y1 - bh, bw, bh);
    }
  }
  g.restore();
  if (lw > 0) { path(); inkStroke(g, lw); }
}
const circlePath = (g, x, y, r) => () => { g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); };
// a head with a jaw: the sides hold their width down past the cheekbone and then turn in to a chin, instead of running
// an ellipse. jaw 0 is the plain oval; higher pulls the sides in harder at the jaw and squares the chin. A face that
// has to read as one particular man needs this - an oval gives every person the same chin.
function headPath(g, cx, cy, r, jaw) {
  const jw = 1 - 0.20 * jaw;
  return () => {
    g.beginPath();
    g.moveTo(cx, cy - r);
    g.bezierCurveTo(cx + r * 0.56, cy - r, cx + r, cy - r * 0.58, cx + r, cy - r * 0.02);
    g.bezierCurveTo(cx + r * jw, cy + r * 0.34, cx + r * (jw * 0.96), cy + r * (0.58 + 0.06 * jaw), cx + r * (jw * 0.66), cy + r * (0.88 + 0.08 * jaw));
    g.bezierCurveTo(cx + r * (jw * 0.36), cy + r * (1.00 + 0.06 * jaw), cx - r * (jw * 0.36), cy + r * (1.00 + 0.06 * jaw), cx - r * (jw * 0.66), cy + r * (0.88 + 0.08 * jaw));
    g.bezierCurveTo(cx - r * (jw * 0.96), cy + r * (0.58 + 0.06 * jaw), cx - r * jw, cy + r * 0.34, cx - r, cy - r * 0.02);
    g.bezierCurveTo(cx - r, cy - r * 0.58, cx - r * 0.56, cy - r, cx, cy - r);
    g.closePath();
  };
}
// A head that is turning. In cel animation the turn is carried by the outline, not by the features: the far side of
// the skull comes in, the near jaw comes forward and the chin travels toward the turn. `turn` is the sine of the turn
// angle, positive toward the figure's left (the camera's right). At turn 0 this is exactly headPath with the same jaw,
// so a figure that does not turn is drawn by the same curve it was drawn by before.
function headPathTurn(g, cx, cy, r, jaw, turn) {
  const jw = 1 - 0.20 * jaw;
  const t = Math.max(-1, Math.min(1, turn)), a = Math.abs(t);
  const near = 1 + a * 0.12;          // the near side holds its width and comes slightly forward
  const far = 1 - a * 0.58;           // the far cheek comes in: this is the line that makes the turn read
  const R = t >= 0 ? near : far, L = t >= 0 ? far : near;
  const chin = t * r * 0.30;          // the chin travels toward the side the head turns to
  return () => {
    g.beginPath();
    g.moveTo(cx + chin * 0.4, cy - r);
    g.bezierCurveTo(cx + r * 0.56 * R, cy - r, cx + r * R, cy - r * 0.58, cx + r * R, cy - r * 0.02);
    g.bezierCurveTo(cx + r * jw * R, cy + r * 0.34, cx + r * (jw * 0.96) * R, cy + r * (0.58 + 0.06 * jaw), cx + chin + r * (jw * 0.66) * R, cy + r * (0.88 + 0.08 * jaw));
    g.bezierCurveTo(cx + chin + r * (jw * 0.36) * R, cy + r * (1.00 + 0.06 * jaw), cx + chin - r * (jw * 0.36) * L, cy + r * (1.00 + 0.06 * jaw), cx + chin - r * (jw * 0.66) * L, cy + r * (0.88 + 0.08 * jaw));
    g.bezierCurveTo(cx - r * (jw * 0.96) * L, cy + r * (0.58 + 0.06 * jaw), cx - r * jw * L, cy + r * 0.34, cx - r * L, cy - r * 0.02);
    g.bezierCurveTo(cx - r * L, cy - r * 0.58, cx - r * 0.56 * L, cy - r, cx + chin * 0.4, cy - r);
    g.closePath();
  };
}
function beanPath(g, cx, top, bot, w, o = {}) {
  const h = bot - top, sh = o.shoulder ?? 0.42;
  return () => {
    g.beginPath(); g.moveTo(cx, top);
    g.bezierCurveTo(cx + w * sh, top, cx + w * 0.52, top + h * 0.35, cx + w * 0.5, top + h * 0.72);
    g.bezierCurveTo(cx + w * 0.49, bot, cx + w * 0.22, bot, cx, bot);
    g.bezierCurveTo(cx - w * 0.22, bot, cx - w * 0.49, bot, cx - w * 0.5, top + h * 0.72);
    g.bezierCurveTo(cx - w * 0.52, top + h * 0.35, cx - w * sh, top, cx, top);
    g.closePath();
  };
}
function strokeLine(g, pts, lw, color = INK) {
  g.beginPath(); g.moveTo(pts[0][0], pts[0][1]);
  if (pts.length === 3) g.quadraticCurveTo(pts[1][0], pts[1][1], pts[2][0], pts[2][1]);
  else for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]);
  g.lineWidth = lw; g.strokeStyle = color; g.lineCap = 'round'; g.lineJoin = 'round'; g.stroke();
}
// A limb goes through its joint. strokeLine's three-point form draws a quadratic curve pulled toward the middle point,
// which rounds a bend away until the limb reads as a straight rod - that is what an elbow looked like before this.
function strokePoly(g, pts, lw, color = INK) {
  g.beginPath(); g.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]);
  g.lineWidth = lw; g.strokeStyle = color; g.lineCap = 'round'; g.lineJoin = 'round'; g.stroke();
}
// A limb that actually narrows. The brush's own taper only softens the two ends of a stroke, so a long limb drawn in one
// stroke keeps its width from shoulder to wrist however the taper is set - which is why the arm read as a pole. This
// walks the limb and strokes it in short steps whose width follows it.
function polyAt(pts, t) {
  const segs = []; let total = 0;
  for (let i = 1; i < pts.length; i++) { const L = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); segs.push({ a: pts[i - 1], b: pts[i], L, s: total }); total += L; }
  const d = Math.max(0, Math.min(1, t)) * total;
  for (const s of segs) {
    if (d <= s.s + s.L || s === segs[segs.length - 1]) {
      const u = s.L ? Math.min(1, (d - s.s) / s.L) : 0;
      return [s.a[0] + (s.b[0] - s.a[0]) * u, s.a[1] + (s.b[1] - s.a[1]) * u];
    }
  }
  return pts[pts.length - 1];
}
function taperPoly(g, pts, w0, w1, color = INK, steps = 9) {
  g.taper = [0, 0];
  for (let i = 0; i < steps; i++) {
    const a = polyAt(pts, i / steps), b = polyAt(pts, (i + 1) / steps);
    g.lineWidth = Math.max(0.6, w0 + (w1 - w0) * ((i + 0.5) / steps));
    g.strokeStyle = color; g.lineCap = 'round'; g.lineJoin = 'round';
    g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke();
  }
}
// hands: stroke fingers. open = 4 fanned; point = 1 + thumb; fist = dot; flat = 4 parallel fingers laid along `dir` (on a head/chest);
// grip = 3 curled fingers + thumb wrapping something held at the hand point
function hand(g, e, h, lw, kind = 'open', dir = null, col = INK) {
  const a = dir ?? Math.atan2(h[1] - e[1], h[0] - e[0]);
  if (kind === 'fist') { g.beginPath(); g.arc(h[0], h[1], lw * 2.2, 0, Math.PI * 2); g.fillStyle = col; g.fill(); return; }
  if (kind === 'flat') {
    const nx = Math.cos(a + Math.PI / 2), ny = Math.sin(a + Math.PI / 2);
    for (let i = 0; i < 4; i++) { const o = (i - 1.5) * lw * 1.5; const p0 = [h[0] + nx * o, h[1] + ny * o]; g.taper = [0, 0.6]; strokeLine(g, [p0, [p0[0] + Math.cos(a) * lw * 3.8, p0[1] + Math.sin(a) * lw * 3.8]], lw * 1.6, col); }
    return;
  }
  if (kind === 'grip') {
    for (let i = 0; i < 3; i++) { const o = (i - 1) * lw * 1.6; const nx = Math.cos(a + Math.PI / 2), ny = Math.sin(a + Math.PI / 2); const p0 = [h[0] + nx * o, h[1] + ny * o]; const p1 = [p0[0] + Math.cos(a) * lw * 2.4, p0[1] + Math.sin(a) * lw * 2.4]; const p2 = [p1[0] + Math.cos(a + 1.9) * lw * 1.6, p1[1] + Math.sin(a + 1.9) * lw * 1.6]; strokeLine(g, [p0, p1, p2], lw * 1.4, col); }
    strokeLine(g, [h, [h[0] + Math.cos(a - 1.0) * lw * 2.8, h[1] + Math.sin(a - 1.0) * lw * 2.8]], lw * 1.4, col);
    return;
  }
  const n = kind === 'point' ? 1 : 4, spread = kind === 'point' ? 0 : 0.55, len = lw * (kind === 'point' ? 6.5 : 5);
  for (let i = 0; i < n; i++) { const t = n === 1 ? 0 : (i / (n - 1) - 0.5) * 2; const b = a + t * spread; g.taper = [0, 0.7]; strokeLine(g, [h, [h[0] + Math.cos(b) * len, h[1] + Math.sin(b) * len]], lw * 1.75, col); }
  if (kind === 'point') strokeLine(g, [h, [h[0] + Math.cos(a + 1.3) * len * 0.5, h[1] + Math.sin(a + 1.3) * len * 0.5]], lw * 0.9, col);
}

// ------------------------------------------------------------------ props held in a hand (drawn under the gripping fingers)
// label: text printed on the prop (the drive's sticker); comes from the pose (arm.label) or the design (propLabel)
// A sheet of paper with a mark that GROWS with the action: writing is a mark appearing, not a pen waving near a sheet.
function drawSheet(g, sh, lw) {
  const { x, y, w, h } = sh, u = Math.max(0, Math.min(1, sh.u || 0));
  g.save();
  g.translate(x, y); g.rotate(sh.rot || 0);
  g.beginPath(); g.roundRect(-w / 2, -h / 2, w, h, w * 0.03);
  g.fillStyle = '#e6ddc9'; g.fill();
  g.lineWidth = lw * 0.8; g.strokeStyle = INK; g.stroke();
  // ruled lines, then the mark over them, drawn as far as the action has got
  g.strokeStyle = 'rgba(60,55,50,0.30)'; g.lineWidth = Math.max(1, lw * 0.45);
  for (let i = 1; i <= 3; i++) { g.beginPath(); g.moveTo(-w * 0.40, -h * 0.10 + i * h * 0.16); g.lineTo(w * 0.40, -h * 0.10 + i * h * 0.16); g.stroke(); }
  const y0 = -h * 0.10 + h * 0.16;
  g.strokeStyle = INK; g.lineWidth = Math.max(1.5, lw * 0.9); g.lineCap = 'round';
  if (sh.mark === 'tick') {
    const n = Math.floor(u * 5);
    for (let i = 0; i < n; i++) { const px = -w * 0.36 + i * w * 0.14; g.beginPath(); g.moveTo(px, y0 + h * 0.06); g.lineTo(px + w * 0.05, y0 - h * 0.10); g.stroke(); }
  } else if (sh.mark === 'number') {
    g.save(); g.font = `700 ${Math.round(h * 0.30)}px "Helvetica Neue", Arial, sans-serif`;
    g.fillStyle = INK; g.textAlign = 'center'; g.textBaseline = 'middle';
    const word = String(sh.text || '100000').slice(0, Math.ceil(u * String(sh.text || '100000').length));
    g.fillText(word, 0, y0); g.restore();
  } else {
    // a stroke that grows left to right, with a slight wobble so it reads as drawn
    g.beginPath(); g.moveTo(-w * 0.36, y0);
    const steps = 24;
    for (let i = 1; i <= steps; i++) { const p = (i / steps) * u; g.lineTo(-w * 0.36 + p * w * 0.72, y0 + Math.sin(p * 9) * h * 0.05); }
    g.stroke();
  }
  g.restore();
}

function drawProp(g, kind, x, y, r, L, t, lw, label = '', u = 1) {
  if (kind === 'brush') {
    // a loaded brush: a wooden handle, a dark ferrule, a tip that meets the paper
    const len = r * 0.55;
    g.save(); g.translate(x, y); g.rotate(-0.9);
    g.beginPath(); g.moveTo(-len * 0.1, 0); g.lineTo(len * 0.7, -r * 0.05); g.lineWidth = r * 0.07; g.strokeStyle = '#8a5a33'; g.lineCap = 'round'; g.stroke();
    g.beginPath(); g.moveTo(len * 0.62, -r * 0.045); g.lineTo(len * 0.95, -r * 0.05); g.lineWidth = r * 0.075; g.strokeStyle = '#3a3128'; g.stroke();
    g.beginPath(); g.moveTo(len * 0.92, -r * 0.05); g.quadraticCurveTo(len * 1.1, 0, len * 1.02, r * 0.05); g.lineTo(len * 0.9, r * 0.03); g.closePath();
    g.fillStyle = INK; g.fill(); g.restore();
    return;
  }
  if (kind === 'box') {
    const w = r * 0.42, h = r * 0.34;
    litFill(g, () => { g.beginPath(); g.roundRect(x - w / 2, y - h / 2, w, h, r * 0.03); }, '#c9a24a', L, [x - w / 2, y - h / 2, x + w / 2, y + h / 2], lw);
    g.beginPath(); g.moveTo(x - w / 2, y - h * 0.1); g.lineTo(x + w / 2, y - h * 0.1); g.lineWidth = lw * 0.7; g.strokeStyle = INK; g.stroke();
    return;
  }
  if (kind === 'gripper') {
    // a jointed grabber: a body, a hinge, two jaws. u closes the jaws on what it is holding.
    const w = r * 0.30, h = r * 0.20, open = 1 - Math.max(0, Math.min(1, u)) * 0.75;
    g.save(); g.translate(x, y);
    litFill(g, () => { g.beginPath(); g.roundRect(-w * 0.5, -h * 0.5, w * 0.9, h, h * 0.4); }, '#d8b23c', L, [-w * 0.5, -h * 0.5, w * 0.4, h * 0.5], lw);
    for (const sd of [-1, 1]) {
      const ax = w * 0.35, ay = 0;
      const jx = ax + Math.cos(sd * 0.5 * open) * w * 0.55, jy = ay + Math.sin(sd * 0.5 * open) * w * 0.55;
      g.beginPath(); g.moveTo(ax, ay); g.lineTo(jx, jy); g.lineWidth = lw * 1.5; g.strokeStyle = '#d8b23c'; g.lineCap = 'round'; g.stroke();
      g.beginPath(); g.moveTo(jx, jy); g.lineTo(jx + Math.cos(sd * 0.2) * w * 0.35, jy + Math.sin(sd * 0.2) * w * 0.35); g.strokeStyle = '#b8902c'; g.stroke();
    }
    g.beginPath(); g.arc(0, 0, h * 0.22, 0, Math.PI * 2); g.fillStyle = INK; g.fill();
    g.restore();
    return;
  }
  if (kind === 'mug') {
    const w = r * 0.62, h = r * 0.70, mx = x - w * 0.15, my = y - h * 0.1;
    g.beginPath(); g.arc(mx - w * 0.5, my, h * 0.22, Math.PI / 2, Math.PI * 1.5); inkStroke(g, lw * 1.3); // handle on the hand side
    litFill(g, () => { g.beginPath(); g.roundRect(mx - w / 2, my - h / 2, w, h, w * 0.14); }, '#f3efe6', L, [mx - w / 2, my - h / 2, mx + w / 2, my + h / 2], lw);
    g.fillStyle = '#c23b31'; g.fillRect(mx - w / 2 + lw * 0.6, my - h * 0.06, w - lw * 1.2, h * 0.16);
    g.beginPath(); g.ellipse(mx, my - h / 2, w * 0.42, h * 0.07, 0, 0, Math.PI * 2); g.fillStyle = '#4a2a18'; g.fill();
    // steam wisps
    g.save(); g.globalAlpha = 0.55; g.strokeStyle = '#fffaf0'; g.lineWidth = lw * 0.7; g.lineCap = 'round';
    for (let k = 0; k < 2; k++) { g.beginPath(); for (let i = 0; i <= 10; i++) { const yy = my - h / 2 - i * h * 0.12; const xx = mx + (k - 0.5) * w * 0.35 + Math.sin(i * 0.7 + t * 5 + k * 2) * w * 0.12; i ? g.lineTo(xx, yy) : g.moveTo(xx, yy); } g.stroke(); }
    g.restore();
  } else if (kind === 'drive') {
    const w = r * 0.9, h = r * 0.46;
    litFill(g, () => { g.beginPath(); g.roundRect(x - w * 0.2, y - h * 0.5, w, h, r * 0.05); }, '#30343c', L, [x - w * 0.2, y - h * 0.5, x + w * 0.8, y + h * 0.5], lw);
    g.fillStyle = '#ffd34a'; g.fillRect(x - w * 0.05, y - h * 0.3, w * 0.7, h * 0.6);
    if (label) { g.fillStyle = INK; g.font = `${Math.round(h * 0.36)}px Lucky`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(label, x + w * 0.3, y + h * 0.04); }
  } else if (kind === 'papers') {
    for (let i = 0; i < 3; i++) { g.save(); g.translate(x, y); g.rotate(-0.25 + i * 0.12 + Math.sin(t * 6 + i) * 0.05); g.fillStyle = i === 2 ? '#fbf8ef' : '#ece6d6'; g.fillRect(-r * 0.3, -r * 0.4, r * 0.6, r * 0.75); g.strokeStyle = INK; g.lineWidth = lw * 0.8; g.strokeRect(-r * 0.3, -r * 0.4, r * 0.6, r * 0.75); if (i === 2) for (let k = 0; k < 5; k++) { g.fillStyle = '#9aa4b0'; g.fillRect(-r * 0.22, -r * 0.3 + k * r * 0.12, r * 0.44, r * 0.035); } g.restore(); }
  } else if (kind === 'phone') {
    // a desk-phone handset held to the ear (or out in front)
    const w = r * 0.2, h = r * 0.62;
    g.save(); g.translate(x, y); g.rotate(-0.35);
    litFill(g, () => { g.beginPath(); g.roundRect(-w / 2, -h / 2, w, h, w * 0.45); }, '#2a2c33', L, [-w / 2, -h / 2, w / 2, h / 2], lw);
    for (const s of [-1, 1]) { g.beginPath(); g.ellipse(0, s * h * 0.42, w * 0.75, w * 0.42, 0, 0, Math.PI * 2); g.fillStyle = '#2a2c33'; g.fill(); inkStroke(g, lw * 0.9); }
    g.restore();
  }
}

// ------------------------------------------------------------------ faces
function eyes(g, cx, cy, r, S, D) {
  const ex = r * (D.eyeX ?? 0.3), ey = cy + r * (D.eyeY ?? -0.02), lw = r * 0.062;
  const lk = S.look || [0, 0];
  for (const s of [-1, 1]) {
    const x = cx + s * ex + lk[0] * r * 0.06, y = ey + lk[1] * r * 0.05;
    const kind = S.blink ? 'closed' : (S.eyes || 'open');
    if (kind === 'closed') strokeLine(g, [[x - r * 0.08, y], [x, y + r * 0.04], [x + r * 0.08, y]], lw);
    else if (kind === 'happy') strokeLine(g, [[x - r * 0.08, y + r * 0.03], [x, y - r * 0.05], [x + r * 0.08, y + r * 0.03]], lw);
    else if (kind === 'pin') {
      const sc = S.eyeScale || 1.4;
      g.beginPath(); g.ellipse(x, y - r * 0.02, r * 0.135 * sc, r * 0.16 * sc, 0, 0, Math.PI * 2); g.fillStyle = '#fffdf6'; g.fill(); inkStroke(g, lw);
      g.beginPath(); g.arc(x + lk[0] * r * 0.03, y + lk[1] * r * 0.03, r * 0.032, 0, Math.PI * 2); g.fillStyle = INK; g.fill();
    } else if (kind === 'side') {
      g.beginPath(); g.ellipse(x, y + r * 0.02, r * 0.085, r * 0.05, 0, 0, Math.PI * 2); g.fillStyle = '#fbf8f0'; g.fill(); inkStroke(g, lw * 0.8);
      g.beginPath(); g.arc(x + (lk[0] >= 0 ? 1 : -1) * r * 0.045, y + r * 0.025, r * 0.032, 0, Math.PI * 2); g.fillStyle = INK; g.fill();
      strokeLine(g, [[x - r * 0.1, y - r * 0.02], [x + r * 0.1, y - r * 0.02]], lw * 1.1);
    } else if (kind === 'wide') {
      const sc = S.eyeScale || 1;
      g.beginPath(); g.ellipse(x, y, r * 0.12 * sc, r * 0.14 * sc, 0, 0, Math.PI * 2); g.fillStyle = '#fbf8f0'; g.fill(); inkStroke(g, lw * 0.8);
      g.beginPath(); g.ellipse(x + lk[0] * r * 0.035, y + lk[1] * r * 0.035, r * 0.045, r * 0.055, 0, 0, Math.PI * 2); g.fillStyle = INK; g.fill();
    } else if (kind === 'half') {
      g.beginPath(); g.ellipse(x, y + r * 0.02, r * (D.eyeRx ?? 0.05), r * (D.eyeRy ?? 0.068) * 0.55, 0, 0, Math.PI * 2); g.fillStyle = INK; g.fill();
      strokeLine(g, [[x - r * 0.09, y - r * 0.01], [x + r * 0.09, y - r * 0.01]], lw);
    } else {
      g.beginPath(); g.ellipse(x, y, r * (D.eyeRx ?? 0.05), r * (D.eyeRy ?? 0.068), 0, 0, Math.PI * 2); g.fillStyle = INK; g.fill();
      g.beginPath(); g.arc(x - r * 0.015, y - r * 0.025, r * 0.014, 0, Math.PI * 2); g.fillStyle = '#ffffff'; g.fill();
    }
  }
  const by = ey - r * (D.browY ?? 0.24), bw = r * 0.11, br = S.brows || 'neutral';
  const raise = S.browRaise || 0;
  for (const s of [-1, 1]) {
    const x = cx + s * ex;
    const tilt = br === 'worried' ? -0.08 : br === 'angry' ? 0.09 : 0;
    const own = s < 0 ? (S.browL ?? 0) : (S.browR ?? 0);   // per-brow raise: one-brow-up deadpan
    const up = (br === 'up' ? -r * 0.09 : br === 'worried' ? -r * 0.05 : 0) - (raise + own) * r * 0.09;
    g.taper = [0.5, 0.75];
    strokeLine(g, [[x - bw, by + up - tilt * r * s * -1], [x, by + up - r * 0.04], [x + bw, by + up + tilt * r * s * -1]], r * (D.browW ?? 0.04) * 1.45);
  }
}
function mouth(g, cx, my, r0, kind, D, sc = 1) {
  const r = r0 * 1.25 * sc, lw = r0 * 0.06, dark = '#4a1518', tongue = '#e0717a', teeth = '#fbf7ee';
  const k = kind || 'X';
  if (k === 'flat') { g.taper = [0.4, 0.4]; strokeLine(g, [[cx - r * 0.17, my + r * 0.01], [cx + r * 0.17, my + r * 0.01]], lw); }
  else if (k === 'bigSmile') {
    const w = r * 0.24, h = r * 0.22;
    const p = () => { g.beginPath(); g.moveTo(cx - w, my - r * 0.03); g.quadraticCurveTo(cx, my + r * 0.02, cx + w, my - r * 0.03); g.bezierCurveTo(cx + w * 0.9, my + h, cx - w * 0.9, my + h, cx - w, my - r * 0.03); g.closePath(); };
    p(); g.fillStyle = dark; g.fill(); g.save(); p(); g.clip(); g.fillStyle = teeth; g.fillRect(cx - w, my - r * 0.06, 2 * w, r * 0.08);
    g.beginPath(); g.ellipse(cx, my + h * 0.85, w * 0.55, h * 0.38, 0, 0, Math.PI * 2); g.fillStyle = tongue; g.fill(); g.restore(); p(); inkStroke(g, lw);
  } else if (k === 'X' || k === 'smile') strokeLine(g, [[cx - r * 0.13, my - r * 0.01], [cx, my + r * (k === 'smile' ? 0.09 : 0.035)], [cx + r * 0.13, my - r * 0.01]], lw);
  else if (k === 'frown') strokeLine(g, [[cx - r * 0.12, my + r * 0.04], [cx, my - r * 0.03], [cx + r * 0.12, my + r * 0.04]], lw);
  else if (k === 'lip') {
    // THE REST MOUTH. Closed, but with an inside: a dark band between the lips and a lower lip line under it. A single
    // stroke reads as a line printed on an oval; this reads as a mouth, and it is what the reference's people have when
    // they are not talking.
    const w = r * 0.15, h = r * 0.055;
    const p = () => { g.beginPath(); g.moveTo(cx - w, my - h * 0.15); g.quadraticCurveTo(cx, my - h * 1.0, cx + w, my - h * 0.15); g.quadraticCurveTo(cx, my + h * 1.45, cx - w, my - h * 0.15); g.closePath(); };
    p(); g.fillStyle = dark; g.fill(); p(); inkStroke(g, lw * 0.85);
    g.taper = [0.18, 0.18];
    strokeLine(g, [[cx - w * 0.72, my + h * 2.0], [cx, my + h * 2.2], [cx + w * 0.72, my + h * 2.0]], lw * 0.7);
  }
  else if (k === 'A') {
    // AN OPEN MOUTH IS WIDER THAN IT IS TALL. At 1.4 to 1 with a heavy outline the hole read as a round dark oval - surprise
    // or singing rather than speech. A talking mouth is about two and a half to one and shallower, and the outline is
    // lighter, so it reads as a mouth opening rather than a hole in the face.
    g.beginPath(); g.ellipse(cx, my + r * 0.02, r * 0.135, r * 0.052, 0, 0, Math.PI * 2); g.fillStyle = dark; g.fill();
    g.save(); g.clip(); g.beginPath(); g.ellipse(cx, my + r * 0.06, r * 0.09, r * 0.03, 0, 0, Math.PI * 2); g.fillStyle = tongue; g.fill(); g.restore();
    g.beginPath(); g.ellipse(cx, my + r * 0.02, r * 0.135, r * 0.052, 0, 0, Math.PI * 2); inkStroke(g, lw * 0.8);
  } else if (k === 'E') {
    const w = r * 0.19, h = r * 0.085;
    const p = () => { g.beginPath(); g.moveTo(cx - w, my - h * 0.4); g.quadraticCurveTo(cx, my - h * 0.9, cx + w, my - h * 0.4); g.quadraticCurveTo(cx + w * 0.9, my + h * 1.3, cx, my + h * 1.3); g.quadraticCurveTo(cx - w * 0.9, my + h * 1.3, cx - w, my - h * 0.4); g.closePath(); };
    p(); g.fillStyle = dark; g.fill(); g.save(); p(); g.clip(); g.fillStyle = teeth; g.fillRect(cx - w, my - h, 2 * w, h * 1.05); g.fillRect(cx - w, my + h * 0.95, 2 * w, h); g.restore(); p(); inkStroke(g, lw);
  } else if (k === 'F') {
    const w = r * 0.15, h = r * 0.07;
    g.beginPath(); g.roundRect(cx - w, my - h, 2 * w, h * 1.6, h * 0.6); g.fillStyle = dark; g.fill();
    g.fillStyle = teeth; g.fillRect(cx - w * 0.9, my - h, w * 1.8, h * 0.9); inkStroke(g, lw * 0.6);
    strokeLine(g, [[cx - w * 1.05, my + h * 0.55], [cx, my + h * 0.2], [cx + w * 1.05, my + h * 0.55]], lw); // lower lip tucked under the teeth
  } else if (k === 'D') {
    const w = r * 0.23, h = r * 0.13;   // the same rule as A: wide and shallow, not a hole
    const p = () => { g.beginPath(); g.moveTo(cx - w, my - r * 0.03); g.quadraticCurveTo(cx, my - r * 0.06, cx + w, my - r * 0.03); g.bezierCurveTo(cx + w * 0.95, my + h, cx - w * 0.95, my + h, cx - w, my - r * 0.03); g.closePath(); };
    p(); g.fillStyle = dark; g.fill(); g.save(); p(); g.clip();
    g.fillStyle = teeth; g.fillRect(cx - w, my - r * 0.08, 2 * w, r * 0.085);
    g.beginPath(); g.ellipse(cx, my + h * 0.82, w * 0.62, h * 0.4, 0, 0, Math.PI * 2); g.fillStyle = tongue; g.fill(); g.restore(); p(); inkStroke(g, lw);
  } else if (k === 'O' || k === 'OO') {
    const s = k === 'OO' ? 1.6 : 1;
    g.beginPath(); g.ellipse(cx, my + r * 0.04, r * 0.085 * s, r * 0.12 * s, 0, 0, Math.PI * 2); g.fillStyle = dark; g.fill(); inkStroke(g, lw);
    g.save(); g.beginPath(); g.ellipse(cx, my + r * 0.04, r * 0.085 * s, r * 0.12 * s, 0, 0, Math.PI * 2); g.clip(); g.beginPath(); g.ellipse(cx, my + r * 0.14 * s, r * 0.06 * s, r * 0.04 * s, 0, 0, Math.PI * 2); g.fillStyle = tongue; g.fill(); g.restore();
  }
}

// background extras (traders, passers-by): a design generated from an index. front = facing camera with legs and a tie.
export function bgPerson(i, front = false) {
  // THE FIGURE IS THE LIGHT THING IN THE FRAME. Measured on the reference's three frames, no figure fill goes below 126/255
  // anywhere on a torso: their plates sit at 126-151 and their ink at 1/255 has 125-150 units of contrast to sit against on
  // every side. Ours ran to 81 on a brown coat and 38 on the worst frame, which is nine units off the ink and therefore
  // invisible. Dark shapes are the set; light shapes are the people. Three of these eight were below the band (110, 118,
  // 106) and are lifted into it, keeping their hue: 110 -> 132, 118 -> 140, 106 -> 139.
  const shirts = ['#7a8fb8', '#dc6e58', '#e0d6c2', '#6d977e', '#9a7ab0', '#c9a24a', '#d8d2c4', '#6b8fc4'], hairs = ['#2b201b', '#6b4a2f', '#1d1a1a', '#a98c5c', '#3d2b1f', '#8a8a8a'], skins = ['#f0c4a0', '#c98e66', '#8d5a3b', '#f3d0b0', '#e2a77f', '#b97a55'];
  // THE FALLBACK IS NOT A BLANK. Most described figures get this design by accident - a scene that names no cast - so it
  // has to carry the features that make a face read: spectacles, a jaw that turns into a chin, a mouth with an inside
  // and brows. Without them a figure at 200 px of head is an oval with two dots, which is what a whole film shipped as.
  return { headR: 205, headY: 560, skin: skins[i % 6], body: { top: 705, bot: 1330, w: 430, color: shirts[i % 8], style: front ? 'tie' : 'shirt' },
    hair: { style: front ? (i % 3 === 2 ? 'bald' : 'crop') : (i % 3 === 2 ? 'bald' : 'back'), color: hairs[i % 6] },
    face: { jaw: 0.34 }, glasses: front ? '#3a3128' : null, restMouth: 'lip', browY: 0.40, eyeScale: 1.25,
    back: !front, legs: front ? { top: 1300, foot: 1488, shoe: '#2a2220' } : null, eyeX: 0.3 };
}

function drawHairBack(g, cx, cy, r, H, skin) {
  if (H.style === 'back') for (const s of [-1, 1]) { g.beginPath(); g.ellipse(cx + s * r * 0.98, cy + r * 0.12, r * 0.14, r * 0.2, 0, 0, Math.PI * 2); g.fillStyle = shade(skin || '#e8b48c', -0.1); g.fill(); inkStroke(g, r * 0.04); }
  if (H.style === 'bob') {
    g.beginPath(); g.moveTo(cx - r * 1.1, cy + r * 0.62);
    g.bezierCurveTo(cx - r * 1.22, cy - r * 0.6, cx - r * 0.8, cy - r * 1.18, cx, cy - r * 1.12);
    g.bezierCurveTo(cx + r * 0.8, cy - r * 1.18, cx + r * 1.22, cy - r * 0.6, cx + r * 1.1, cy + r * 0.62);
    g.quadraticCurveTo(cx, cy + r * 0.74, cx - r * 1.1, cy + r * 0.62); g.closePath();
    g.fillStyle = H.color; g.fill(); inkStroke(g, r * 0.062);
  }
}
function drawHairFront(g, cx, cy, r, H, L) {
  const lw = r * 0.062;
  if (H.style === 'bob') {
    g.save(); g.beginPath(); g.arc(cx, cy, r * 1.04, 0, Math.PI * 2); g.clip();
    const p = () => { g.beginPath(); g.moveTo(cx - r * 1.1, cy - r * 0.05); g.lineTo(cx - r * 0.95, cy - r * 0.34); g.quadraticCurveTo(cx - r * 0.45, cy - r * 0.42, cx - r * 0.1, cy - r * 0.36); g.quadraticCurveTo(cx + r * 0.5, cy - r * 0.46, cx + r * 0.98, cy - r * 0.3); g.lineTo(cx + r * 1.1, cy - r * 0.05); g.lineTo(cx + r * 1.1, cy - r * 1.2); g.lineTo(cx - r * 1.1, cy - r * 1.2); g.closePath(); };
    p(); g.fillStyle = H.color; g.fill();
    g.globalAlpha = 0.25; g.beginPath(); g.ellipse(cx + (L.x ?? -0.6) * r * 0.45, cy - r * 0.72, r * 0.32, r * 0.1, (L.x ?? -0.6) * 0.4, 0, Math.PI * 2); g.fillStyle = L.color || '#ffe2b8'; g.fill(); g.globalAlpha = 1;
    p(); inkStroke(g, lw); g.restore();
    g.beginPath(); g.arc(cx, cy, r * 1.04, Math.PI * 1.03, Math.PI * 1.97); inkStroke(g, lw);
    strokeLine(g, [[cx - r * 0.1, cy - r * 0.37], [cx - r * 0.05, cy - r * 0.7], [cx + r * 0.05, cy - r * 1.0]], lw * 0.7);
  } else if (H.style === 'bald') {
    g.globalAlpha = 0.35; g.beginPath(); g.ellipse(cx + (L.x ?? -0.6) * r * 0.35, cy - r * 0.62, r * 0.22, r * 0.09, -0.3, 0, Math.PI * 2); g.fillStyle = '#fff6e6'; g.fill(); g.globalAlpha = 1;
    for (const s of [-1, 1]) {
      const p = () => { g.beginPath(); g.moveTo(cx + s * r * 0.86, cy - r * 0.42); g.quadraticCurveTo(cx + s * r * 1.16, cy - r * 0.32, cx + s * r * 1.08, cy - r * 0.08); g.quadraticCurveTo(cx + s * r * 1.18, cy + r * 0.08, cx + s * r * 1.0, cy + r * 0.24); g.quadraticCurveTo(cx + s * r * 0.98, cy, cx + s * r * 0.92, cy - r * 0.2); g.closePath(); };
      p(); g.fillStyle = H.color; g.fill(); inkStroke(g, lw * 0.9);
    }
  } else if (H.style === 'crop') {
    // a short crop: the hairline sits high, the forehead stays open, the sides stop above the ear line. This is the
    // plain short haircut the reference gives its executives, not a helmet.
    g.save(); g.beginPath(); g.arc(cx, cy, r * 1.03, 0, Math.PI * 2); g.clip();
    const sw = (H.sweep || 0) * r;
    // a high hairline with the temples cut back: the boundary runs low at each temple and climbs to a peak that the
    // sweep moves off centre. That peak and the open forehead are what make a crop read as this face, not a cap.
    const p = () => { g.beginPath(); g.moveTo(cx - r * 1.06, cy - r * 0.26);
      g.bezierCurveTo(cx - r * 0.86, cy - r * (0.46 + (H.sweep || 0) * 0.10), cx - r * 0.50, cy - r * 0.70, cx + sw * 0.62, cy - r * 0.70);
      g.bezierCurveTo(cx + r * 0.48, cy - r * 0.70, cx + r * 0.84, cy - r * (0.44 - (H.sweep || 0) * 0.08), cx + r * 1.06, cy - r * 0.22);
      g.lineTo(cx + r * 1.06, cy - r * 1.3); g.lineTo(cx - r * 1.06, cy - r * 1.3); g.closePath(); };
    p(); g.fillStyle = H.color; g.fill(); p(); inkStroke(g, lw); g.restore();
    // the temple hairline: two short strokes, so the crop does not read as a band across the forehead
    for (const sgn of [-1, 1]) strokeLine(g, [[cx + sgn * r * 0.92, cy - r * 0.34], [cx + sgn * r * 0.98, cy - r * 0.02]], lw * 0.55, H.color);
  } else if (H.style === 'short') {
    g.save(); g.beginPath(); g.arc(cx, cy, r * 1.03, 0, Math.PI * 2); g.clip();
    const sw = (H.sweep || 0) * r;   // H.sweep: the hairline lifts on the left and comes down on the right, a combed sweep
    const p = () => { g.beginPath(); g.moveTo(cx - r * 1.1, cy - r * 0.1); g.quadraticCurveTo(cx - r * 0.6, cy - r * (0.55 + (H.sweep || 0) * 0.22), cx + sw * 0.5, cy - r * 0.5 + sw * 0.16); g.quadraticCurveTo(cx + r * 0.6, cy - r * (0.6 - (H.sweep || 0) * 0.1), cx + r * 1.1, cy - r * 0.15); g.lineTo(cx + r * 1.1, cy - r * 1.2); g.lineTo(cx - r * 1.1, cy - r * 1.2); g.closePath(); };
    p(); g.fillStyle = H.color; g.fill(); p(); inkStroke(g, lw); g.restore();
    g.beginPath(); g.arc(cx, cy, r * 1.03, Math.PI * 1.05, Math.PI * 1.95); inkStroke(g, lw);
  } else if (H.style === 'back') {
    const p = () => {
      g.beginPath(); g.moveTo(cx - r * 1.02, cy + r * 0.05);
      g.bezierCurveTo(cx - r * 1.08, cy - r * 0.75, cx - r * 0.55, cy - r * 1.08, cx - r * 0.05, cy - r * 1.06);
      g.lineTo(cx + r * 0.06, cy - r * 1.22); g.lineTo(cx + r * 0.14, cy - r * 1.05); g.lineTo(cx + r * 0.26, cy - r * 1.16); g.lineTo(cx + r * 0.3, cy - r * 1.02);
      g.bezierCurveTo(cx + r * 0.75, cy - r * 0.95, cx + r * 1.1, cy - r * 0.6, cx + r * 1.02, cy + r * 0.05);
      const n = 7; for (let i = 0; i <= n; i++) { const x = cx + r * 1.0 - i * (2 * r / n); const y = cy + r * (0.8 + (i % 2 ? 0.1 : 0) - Math.pow((i / n - 0.5) * 2, 2) * 0.55); g.lineTo(x, y); }
      g.closePath();
    };
    const gr = g.createLinearGradient(cx + (L.x ?? -0.6) * r, cy - r, cx - (L.x ?? -0.6) * r * 0.5, cy + r);
    gr.addColorStop(0, mix(H.color, L.color || '#ffe2b8', 0.45)); gr.addColorStop(0.35, H.color); gr.addColorStop(1, shade(H.color, -0.35));
    p(); g.fillStyle = gr; g.fill(); p(); inkStroke(g, lw);
    g.save(); p(); g.clip();
    for (let i = -2; i <= 2; i++) strokeLine(g, [[cx + i * r * 0.2, cy - r * 0.85], [cx + i * r * 0.27, cy - r * 0.25], [cx + i * r * 0.33, cy + r * 0.3]], lw * 0.4, shade(H.color, -0.5));
    g.restore();
  }
}

// person: def (a cast design) + state S (interpolated pose)

// ------------------------------------------------------------------ hats
// A hat is how a role reads at a glance in a wide shot: a straw brim on a farmer, a hard hat on a
// worker, a helmet on a soldier, a cap on a pilot. Drawn in the same brush ink as the rest of the rig.
function drawHat(g, hx, hy, r, H, L, lw) {
  const c = H.color || '#3a3a44', top = hy - r * 0.92;
  const ink = (w = lw) => { g.lineWidth = w; g.strokeStyle = INK; g.stroke(); };
  g.save();
  if (H.style === 'widebrim') {
    g.beginPath(); g.ellipse(hx, top + r * 0.10, r * 1.34, r * 0.24, 0, 0, Math.PI * 2);
    g.fillStyle = shade(c, -0.10); g.fill(); ink(lw * 1.05);
    g.beginPath(); g.moveTo(hx - r * 0.64, top + r * 0.08);
    g.quadraticCurveTo(hx - r * 0.54, top - r * 0.66, hx, top - r * 0.70);
    g.quadraticCurveTo(hx + r * 0.54, top - r * 0.66, hx + r * 0.64, top + r * 0.08); g.closePath();
    g.fillStyle = c; g.fill(); ink();
    g.beginPath(); g.moveTo(hx - r * 0.63, top - r * 0.06); g.lineTo(hx + r * 0.63, top - r * 0.06);
    g.lineWidth = r * 0.11; g.strokeStyle = shade(c, -0.42); g.stroke();
  } else if (H.style === 'hardhat') {
    g.beginPath(); g.ellipse(hx, top + r * 0.06, r * 1.16, r * 0.19, 0, 0, Math.PI * 2);
    g.fillStyle = shade(c, -0.08); g.fill(); ink(lw);
    g.beginPath(); g.moveTo(hx - r * 0.78, top + r * 0.04);
    g.quadraticCurveTo(hx - r * 0.7, top - r * 0.62, hx, top - r * 0.66);
    g.quadraticCurveTo(hx + r * 0.7, top - r * 0.62, hx + r * 0.78, top + r * 0.04); g.closePath();
    g.fillStyle = c; g.fill(); ink();
    g.beginPath(); g.moveTo(hx, top - r * 0.64); g.lineTo(hx, top + r * 0.02); g.lineWidth = r * 0.07; g.strokeStyle = shade(c, -0.3); g.stroke();
  } else if (H.style === 'helmet') {
    g.beginPath(); g.moveTo(hx - r * 0.86, top + r * 0.12);
    g.quadraticCurveTo(hx - r * 0.92, top - r * 0.5, hx, top - r * 0.6);
    g.quadraticCurveTo(hx + r * 0.92, top - r * 0.5, hx + r * 0.86, top + r * 0.12); g.closePath();
    g.fillStyle = c; g.fill(); ink();
    g.beginPath(); g.ellipse(hx, top + r * 0.14, r * 0.9, r * 0.14, 0, 0, Math.PI); g.fillStyle = shade(c, -0.16); g.fill(); ink(lw * 0.8);
  } else if (H.style === 'cap') {
    g.beginPath(); g.moveTo(hx - r * 0.8, top + r * 0.02);
    g.quadraticCurveTo(hx - r * 0.78, top - r * 0.5, hx, top - r * 0.54);
    g.quadraticCurveTo(hx + r * 0.78, top - r * 0.5, hx + r * 0.8, top + r * 0.02); g.closePath();
    g.fillStyle = c; g.fill(); ink();
    g.beginPath(); g.moveTo(hx - r * 0.84, top + r * 0.02); g.quadraticCurveTo(hx, top + r * 0.3, hx + r * 0.9, top + r * 0.04);
    g.lineTo(hx + r * 0.86, top + r * 0.16); g.quadraticCurveTo(hx, top + r * 0.42, hx - r * 0.9, top + r * 0.14); g.closePath();
    g.fillStyle = shade(c, -0.2); g.fill(); ink(lw * 0.85);
  } else if (H.style === 'tophat') {
    g.beginPath(); g.ellipse(hx, top + r * 0.06, r * 1.1, r * 0.18, 0, 0, Math.PI * 2); g.fillStyle = c; g.fill(); ink();
    g.beginPath(); g.rect(hx - r * 0.58, top - r * 0.86, r * 1.16, r * 0.92); g.fillStyle = c; g.fill(); ink();
    g.beginPath(); g.rect(hx - r * 0.58, top - r * 0.1, r * 1.16, r * 0.16); g.fillStyle = shade(c, 0.35); g.fill();
  }
  g.restore();
}

// ------------------------------------------------------------------ object with limbs
// A company, a coin, a concept: the same big-face rig on a body that is not a person. It gets the
// rig's own eyes and mouth and two 3 px stick arms, so it can point, shrug and react beside the humans, and a
// story beat never plays with nothing on screen that can act.
export function drawObject(g, D, S) {
  const L = S.light || {};
  const t = S.t || 0, bob = S.bob || 0;
  const cx = 512 + (S.dx || 0);
  const B = D.body || { top: 700, bot: 1320, w: 460, color: '#8a7f6a' };
  const r = D.headR || Math.round((B.w || 460) * 0.34);
  const lw = r * 0.06;
  // the body ends at the hip when the figure has legs: a bean drawn down to the feet buries the legs and
  // leaves a person standing on nothing. Designs with no legs keep their own body length.
  const hip = (D.legs && !S.noLegs) ? Math.min(B.bot, D.legs.top + Math.round(r * 0.45)) : B.bot;
  const top = B.top + bob, bot = hip;
  const kind = D.object || 'box';
  g.save();
  g.translate(cx, 1500); g.rotate(S.lean || 0); g.translate(-cx, -1500);
  const w = B.w, h = bot - top, cy = top + h / 2;
  const lit = (fn, fill) => { g.beginPath(); fn(); g.fillStyle = fill; g.fill(); inkStroke(g, lw); };
  if (kind === 'coin') {
    // A coin is one disc standing on the floor: the milled edge is the outer ellipse, the face sits in it.
    // No second ring inside - a ring inside a disc reads as a plate on a wall, not as money.
    const ry = h * 0.46, ccy = bot - ry;   // a tall standing disc, the height of the rig's torso
    g.beginPath(); g.ellipse(cx, ccy, w * 0.55, ry, 0, 0, Math.PI * 2);
    g.fillStyle = shade(D.body.color || '#d8b03a', -0.22); g.fill(); inkStroke(g, lw);
    g.beginPath(); g.ellipse(cx, ccy, w * 0.48, ry * 0.90, 0, 0, Math.PI * 2);
    g.fillStyle = D.body.color || '#d8b03a'; g.fill();
  } else if (kind === 'logo') {
    // a shopfront sign as a body: a tapered slab standing on a plinth, with its own contact shadow. A slab
    // that starts at the floor with straight sides reads as a headstone, not as an object.
    const pw = w * 1.14, ph = h * 0.09, topW = w * 0.88;
    g.beginPath(); g.ellipse(cx, bot + 2, pw * 0.56, ph * 0.75, 0, 0, Math.PI * 2); g.fillStyle = 'rgba(12,10,8,0.42)'; g.fill();
    lit(() => { g.rect(cx - pw / 2, bot - ph, pw, ph); }, shade(D.body.color || '#5a4a6a', -0.34));
    lit(() => {
      const y0 = top, yb = bot - ph, x0b = cx - w / 2, x0t = cx - topW / 2;
      g.moveTo(x0b, yb); g.lineTo(x0b + (x0t - x0b) * 0.7, y0 + (yb - y0) * 0.24);
      g.quadraticCurveTo(cx, y0 - h * 0.07, x0b + w - (x0b + w - (x0t + topW)) * 0.7, y0 + (yb - y0) * 0.24);
      g.lineTo(x0b + w, yb); g.closePath();
    }, D.body.color || '#5a4a6a');
  } else {
    lit(() => { const x0 = cx - w / 2, y0 = top; g.rect(x0, y0, w, h); }, D.body.color || '#8a7f6a');
    g.beginPath(); g.moveTo(cx - w / 2, top + h * 0.22); g.lineTo(cx + w / 2, top + h * 0.22);
    g.lineWidth = lw * 0.8; g.strokeStyle = shade(D.body.color || '#8a7f6a', -0.35); g.stroke();
  }
  // The face is the rig's own: white sclera with an ink pupil, brows, blush, and the mouth shapes the person
  // rig uses. On a body that is not a head it is drawn larger - an object carries a mascot-sized face - and
  // the eyes sit at about a fifth of the face height, the same ratio the person rig uses.
  const fr = Math.min(w * 0.46, h * 0.40) * (D.faceScale ?? 1.0);
  const hy = D.headY || (top + h * 0.36);
  const st2 = { ...S };
  if (!st2.eyes) st2.eyes = D.eyeStyle || 'wide';
  const eyeD = { eyeX: 0.34, eyeRx: 0.15, eyeRy: 0.19, browY: 0.40, browW: 0.11, eyeY: -0.04, ...D };
  eyes(g, cx, hy, fr, st2, eyeD);
  mouth(g, cx, hy + fr * 0.46, fr, st2.mouth || 'X', D, st2.mouthScale || 1);
  // the name it carries: a logo slab and a coin are labelled, the way a real one is
  if (D.sign) {
    g.save();
    const word = String(D.sign).toUpperCase();
    let fs = Math.round(fr * 0.30);
    const face = '"Helvetica Neue", Arial, sans-serif';
    g.font = `700 ${fs}px ${face}`;
    while (g.measureText(word).width > w * 0.84 && fs > 10) {   // the name fits its plate, never spills over the edge
      fs -= 2;
      g.font = `700 ${fs}px ${face}`;
    }
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = INK;
    g.fillText(word, cx, hy + fr * 1.18);   // on the chest, under the mouth, where a name plate sits
    g.restore();
  }
  // blush: two soft discs, the same warm tone the person rig uses
  for (const sd of [-1, 1]) {
    g.beginPath(); g.ellipse(cx + sd * fr * 0.62, hy + fr * 0.30, fr * 0.17, fr * 0.10, 0, 0, Math.PI * 2);
    g.fillStyle = 'rgba(226,120,96,0.35)'; g.fill();
  }
  // 3 px stick arms: a shoulder point ON the body edge, ink weight matched to the person rig, a hand at the end
  const restArm = (side) => {
    const sx2 = cx + (side === 'L' ? -w / 2 : w / 2), sy2 = top + h * 0.40;
    return { e: [sx2 + (side === 'L' ? -w * 0.20 : w * 0.20), sy2 + h * 0.14],
             h: [sx2 + (side === 'L' ? -w * 0.16 : w * 0.16), sy2 + h * 0.34], hand: 'open' };
  };
  const A = { L: S.armL || D.armL || restArm('L'), R: S.armR || D.armR || restArm('R') };
  for (const side of ['L', 'R']) {
    const a = A[side]; if (!a) continue;
    const sh = [cx + (side === 'L' ? -w / 2 : w / 2), top + h * 0.40];
    g.taper = [0.0, 0.42];
    // the person rig's own limb weight and hand size, so a coin and a person in one frame are drawn by one hand
    strokeLine(g, [sh, a.e, a.h], lw * (S.armW ?? D.armW ?? 2.3));
    hand(g, a.e, a.h, lw * 0.88, a.hand || 'open', a.dir ?? null, D.skin);
  }
  g.restore();
}

export function drawPerson(g, D, S) {
  const L = S.light || {};
  // The brush line's weight follows the framing, not the design: the same figure at 60 px of head and at 400 px is
  // drawn with a different weight, or a wide two-shot is inked like a close-up and reads as a diagram. S.inkScale is
  // set from Card.headPixels() in scene.js; 1 is a medium shot.
  const cx = 512 + (S.dx || 0), r = D.headR, lw = r * 0.066 * (S.inkScale ?? 1); // bold brush line
  const B = D.body, bob = S.bob || 0, t = S.t || 0;
  const sx = S.sx || 1, sy = S.sy || 1;
  g.save();
  // lean pivots at the feet; squash/stretch scales about the feet
  g.translate(cx, 1500); g.rotate(S.lean || 0); g.scale(sx, sy); g.translate(-cx, -1500);
  // a seated figure: the hips drop and the knees come forward, so a person at a desk is sitting rather than standing
  // behind it. The author puts a seat under the hips; this only changes the pose.
  const sitDrop = S.sit ? (S.sitDrop ?? 0) : 0;   // px; scene.js computes it from the seat height
  // legs (walk cycle when S.walk is a phase)
  if (D.legs && !S.noLegs && S.sit) {
    for (const s of [-1, 1]) {
      const hipX = cx + s * B.w * 0.16, hipY = D.legs.top + sitDrop, kneeX = hipX + s * 60 + 26, kneeY = hipY + 66, footX = kneeX + 34, footY2 = D.legs.foot;
      const halfW = Math.max(lw * 0.9, B.w * 0.072), trouser = D.legs.color || shade(B.color, -0.42);
      g.beginPath();
      g.moveTo(hipX - halfW, hipY); g.lineTo(hipX + halfW, hipY);
      g.lineTo(kneeX + halfW * 0.9, kneeY); g.lineTo(footX + halfW * 0.72, footY2);
      g.lineTo(footX - halfW * 0.72, footY2); g.lineTo(kneeX - halfW * 0.9, kneeY); g.closePath();
      g.fillStyle = trouser; g.fill(); inkStroke(g, lw * 0.6);
      g.beginPath(); g.ellipse(footX + 14, footY2 + 2, r * 0.17, r * 0.075, 0, 0, Math.PI * 2); g.fillStyle = D.legs.shoe; g.fill(); inkStroke(g, lw * 0.7);
    }
  } else if (D.legs && !S.noLegs) {
    for (const s of [-1, 1]) {
      const x = cx + s * B.w * 0.16;
      // a figure only walks when the shot sets a walk phase: an absent phase must leave the feet planted, and
      // reading Math.cos(undefined) gives NaN, which silently voids the whole leg path. Guard the phase itself.
      const walking = typeof S.walk === 'number' && isFinite(S.walk);
      const ph = walking ? S.walk * Math.PI * 2 + (s > 0 ? Math.PI : 0) : 0;
      const sw = walking ? Math.sin(ph) : 0;
      const lift = walking ? Math.max(0, -Math.cos(ph)) * 30 : 0;
      const fx = x + sw * 70, fy = D.legs.foot - 6 - lift;
      // legs drawn as filled tapered shapes, not brush strokes: a filled polygon cannot vanish the way a
      // tapered stroke can, and a figure with no legs reads as a torso hovering over the floor
      const halfW = Math.max(lw * 0.9, B.w * 0.072);
      const trouser = D.legs.color || shade(B.color, -0.42);
      g.beginPath();
      g.moveTo(x - halfW, D.legs.top); g.lineTo(x + halfW, D.legs.top);
      g.lineTo(fx + halfW * 0.74, fy); g.lineTo(fx - halfW * 0.74, fy); g.closePath();
      g.fillStyle = trouser; g.fill(); inkStroke(g, lw * 0.6);
      g.beginPath(); g.ellipse(fx + s * 18, fy + 2, r * 0.17, r * 0.075, 0, 0, Math.PI * 2); g.fillStyle = D.legs.shoe; g.fill(); inkStroke(g, lw * 0.7);
    }
  }
  const top = B.top + bob + sitDrop, bot = B.bot + sitDrop;
  const shL = [cx - B.w * 0.36, top + (bot - top) * 0.2 + (S.shrug || 0) * -40], shR = [cx + B.w * 0.36, top + (bot - top) * 0.2 + (S.shrug || 0) * -40];
  const front = S.armsFront;
  // arms are thick brush strokes (full at the shoulder, thinning toward the wrist), weight S.armW (per shot) or D.armW (design);
  // fingers are bold tapered strokes
  const hu = r * 0.052;
  const fullArm = (A, sh) => {
    if (!A) return;
    // an arm is a form, not a line: an ink stroke a hair wider than the sleeve, then the sleeve colour over it, so the
    // limb reads at a wide framing instead of looking like a dark stripe painted on the body
    // A LIMB IS A TAPER, NOT A ROD. Three things make an arm read as drawn rather than extruded: it narrows from
    // shoulder to wrist, it bends at the elbow instead of running straight through it, and the sleeve is a value of
    // its own so the upper arm does not merge into the coat behind it. The widths below are chosen so the forearm
    // starts exactly where the sleeve ends - a step at the elbow is the other way a limb reads as two sticks.
    const aw = lw * (S.armW ?? D.armW ?? 2.3);
    const sleeveW = Math.max(lw * 0.5, aw - lw * 0.12);
    const elbowW = sleeveW * 0.72;                     // the sleeve narrows hard toward the elbow
    const wristW = Math.max(lw * 0.42, aw * 0.50);     // and the forearm keeps narrowing all the way to the wrist
    taperPoly(g, [sh, A.e, A.h], aw + lw * 0.55, aw * 0.55);          // the ink form, narrowing through the bend
    // one colour change, no drawn cuff: a line at the same seam as a value change is two cues for one edge and reads as
    // a cut. The forearm's round cap at the elbow is the same width as the sleeve's end, so the two meet without a wedge.
    taperPoly(g, [sh, A.e], sleeveW, elbowW, shade(B.color || '#888', -0.26));
    taperPoly(g, [A.e, A.h], elbowW, wristW, D.skin || '#e8b98f', 14);
    if (A.prop) {
      // a held object turns in the hand: an action can rotate it (turning a toy over to look at it)
      const pr = A.propRot || 0;
      if (pr) { g.save(); g.translate(A.h[0], A.h[1]); g.rotate(pr); g.translate(-A.h[0], -A.h[1]); }
      drawProp(g, A.prop, A.h[0], A.h[1], r, L, t, lw, A.label ?? D.propLabel ?? '');
      if (pr) g.restore();
      hand(g, A.e, A.h, hu, 'grip', A.dir ?? null, D.skin);
    }
    else hand(g, A.e, A.h, hu, A.hand || 'open', A.dir ?? null, D.skin);
  };
  if (S.armBehind === 'L') fullArm(S.armL, shL);
  if (S.armBehind === 'R') fullArm(S.armR, shR);
  const bp = beanPath(g, cx, top, bot, B.w);
  litFill(g, bp, B.color, L, [cx - B.w / 2, top, cx + B.w / 2, bot], lw, { crescent: S.crescent });
  g.save(); bp(); g.clip();
  if (B.style === 'cardigan') {
    g.beginPath(); g.moveTo(cx - r * 0.42, top - 4); g.lineTo(cx, top + r * 0.55); g.lineTo(cx + r * 0.42, top - 4); g.closePath(); g.fillStyle = '#f6f1e6'; g.fill(); inkStroke(g, lw * 0.8);
    g.beginPath(); g.moveTo(cx - r * 0.06, top + r * 0.5); g.lineTo(cx - r * 0.06, bot); g.moveTo(cx + r * 0.06, top + r * 0.5); g.lineTo(cx + r * 0.06, bot); inkStroke(g, lw * 0.6);
    for (let i = 0; i < 4; i++) { g.beginPath(); g.arc(cx + r * 0.16, top + r * 0.8 + i * r * 0.5, r * 0.035, 0, Math.PI * 2); g.fillStyle = shade(B.color, -0.45); g.fill(); }
    g.beginPath(); g.roundRect(cx - r * 0.75, top + r * 1.6, r * 0.42, r * 0.3, 8); g.fillStyle = shade(B.color, -0.12); g.fill(); inkStroke(g, lw * 0.5); // pocket
  } else if (B.style === 'braces') {
    g.beginPath(); g.moveTo(cx - r * 0.36, top); g.lineTo(cx, top + r * 0.42); g.lineTo(cx + r * 0.36, top); g.closePath(); g.fillStyle = shade(B.color, 0.55); g.fill(); inkStroke(g, lw * 0.7);
    // braces run over the shirt and stop at the waistband: drawn to the hem they read as two red stripes
    // painted on the body, which is a drawing error, not clothing
    const belt = bot - (bot - top) * 0.2;
    for (const s of [-1, 1]) { g.beginPath(); g.moveTo(cx + s * r * 0.52, top + 6); g.lineTo(cx + s * r * 0.42, belt); g.lineWidth = r * 0.11; g.strokeStyle = '#b8322c'; g.stroke(); g.lineWidth = lw * 0.5; g.strokeStyle = INK; g.stroke(); }
    // tie
    g.beginPath(); g.moveTo(cx - r * 0.08, top + r * 0.38); g.lineTo(cx + r * 0.08, top + r * 0.38); g.lineTo(cx + r * 0.12, top + r * 1.5); g.lineTo(cx, top + r * 1.7); g.lineTo(cx - r * 0.12, top + r * 1.5); g.closePath(); g.fillStyle = '#2b3550'; g.fill(); inkStroke(g, lw * 0.6);
    g.fillStyle = '#2a1e18'; g.fillRect(cx - B.w, bot - (bot - top) * 0.2, B.w * 2, r * 0.12);
    // pen in the shirt pocket
    g.fillStyle = '#e8e2d4'; g.fillRect(cx + r * 0.55, top + r * 0.7, r * 0.34, r * 0.3); g.strokeStyle = INK; g.lineWidth = lw * 0.5; g.strokeRect(cx + r * 0.55, top + r * 0.7, r * 0.34, r * 0.3);
    g.fillStyle = '#1d4a9a'; g.fillRect(cx + r * 0.62, top + r * 0.55, r * 0.05, r * 0.25);
  } else if (B.style === 'hoodie') {
    g.beginPath(); g.ellipse(cx, top + r * 0.12, r * 0.62, r * 0.3, 0, 0, Math.PI * 2); g.fillStyle = shade(B.color, -0.12); g.fill(); inkStroke(g, lw * 0.8);
    strokeLine(g, [[cx, top + r * 0.42], [cx, bot]], lw * 0.5, shade(B.color, -0.4));
  } else if (B.style === 'tie') {
    g.beginPath(); g.moveTo(cx - r * 0.3, top); g.lineTo(cx, top + r * 0.35); g.lineTo(cx + r * 0.3, top); g.fillStyle = '#ffffff'; g.fill();
    g.beginPath(); g.moveTo(cx - r * 0.07, top + r * 0.3); g.lineTo(cx + r * 0.07, top + r * 0.3); g.lineTo(cx + r * 0.1, top + r * 1.3); g.lineTo(cx, top + r * 1.45); g.lineTo(cx - r * 0.1, top + r * 1.3); g.closePath(); g.fillStyle = '#a8322c'; g.fill(); inkStroke(g, lw * 0.6);
  } else if (B.style === 'suit') {
    // dark jacket seen from behind: a centre vent and a collar band
    g.fillStyle = shade(B.color, -0.18); g.fillRect(cx - B.w, top, B.w * 2, r * 0.22);
    strokeLine(g, [[cx, bot - (bot - top) * 0.35], [cx, bot]], lw * 0.6, shade(B.color, -0.45));
  }
  g.restore();
  // the sheet is under the hands, not over them: a paper drawn after the arms swallows the writing hand and the brush,
  // and the action reads as a mark appearing on a card that nobody is holding
  if (S.sheet) drawSheet(g, S.sheet, lw);
  if (!front && S.armBehind !== 'L') fullArm(S.armL, shL);
  // head
  const hx = cx + (S.headDx || 0), hy = D.headY + bob + sitDrop + (S.headDy || 0);
  // ---- HEAD TURN: the head turns inside the card and the shoulders do not move. This is not "facing", which turns
  // the whole body toward someone; a head turn is drawn the way a cel head turns. The skull keeps its silhouette, the
  // features slide toward the side the head turns to, and their spacing closes by cos(turn) so the far side of the face
  // compresses. The skull is never rotated in 3D for this: a rotated plane shears the flat fill and puts the ink
  // outline on a diagonal, which fights the style law. Past about 35 degrees a drawn turn stops reading (the far eye
  // would have to leave the skull), so the pose gate refuses a larger value instead of drawing something wrong.
  const turnRad = (S.headTurn || 0) * Math.PI / 180;
  const turnSin = Math.sin(turnRad), turnSquash = Math.max(0.34, Math.cos(turnRad));
  const faceShift = turnSin * r * 0.42;   // the face travels toward the turn side
  const hairShift = turnSin * r * 0.10;   // the hairline drifts with the turn; travel it further and the near temple opens up
  g.save(); g.translate(hx, hy); g.rotate(S.tilt || 0);
  // D.face.sy stretches the head vertically (a long face) and keeps every feature on the skull: the whole head group
  // scales about the head centre, so hair, eyes and mouth move with it rather than drifting off it
  g.scale(S.headS || 1, (S.headS || 1) * ((D.face && D.face.sy) || 1)); g.translate(-hx, -hy);
  drawHairBack(g, hx, hy, r, D.hair, D.skin);
  const turning = Math.abs(turnSin) > 0.001;
  const hp = turning ? headPathTurn(g, hx, hy, r, (D.face && D.face.jaw) || 0, turnSin)
                     : ((D.face && D.face.jaw) ? headPath(g, hx, hy, r, D.face.jaw) : circlePath(g, hx, hy, r));
  litFill(g, hp, D.skin, L, [hx - r, hy - r, hx + r, hy + r], lw, { crescent: S.headCrescent });
  if (!D.back) {
    // everything the turn moves: blush, eyes, glasses, mouth, and the marks beside the face. Wrapping the whole block
    // keeps a feature from being left behind at the old position, which is what a turn drawn feature by feature does.
    g.save(); g.translate(faceShift, 0); g.translate(hx, hy); g.scale(turnSquash, 1); g.translate(-hx, -hy);
    if (!D.noBlush) for (const s of [-1, 1]) { g.globalAlpha = 0.2 + (S.blush || 0) * 0.4; g.beginPath(); g.ellipse(hx + s * r * 0.52, hy + r * 0.28, r * 0.13, r * 0.08, 0, 0, Math.PI * 2); g.fillStyle = '#e0605a'; g.fill(); g.globalAlpha = 1; }
    eyes(g, hx, hy, r, S, D);
    if (D.glasses && !S.smallHead) {
      for (const s of [-1, 1]) {
        const x = hx + s * r * (D.eyeX ?? 0.3) + (S.look?.[0] || 0) * r * 0.03, y = hy - r * 0.02 - (S.glassesUp || 0) * r * 0.2;
        g.beginPath(); g.arc(x, y, r * 0.25, 0, Math.PI * 2); g.fillStyle = 'rgba(255,255,255,0.10)'; g.fill();
        const rim = (D.glassRim ?? 1);
        g.lineWidth = r * 0.085 * rim; g.strokeStyle = INK; g.stroke(); g.lineWidth = r * 0.055 * rim; g.strokeStyle = D.glasses; g.stroke();
        g.save(); g.globalAlpha = 0.6; strokeLine(g, [[x - r * 0.12, y - r * 0.08], [x - r * 0.05, y - r * 0.15]], r * 0.025, '#ffffff'); g.restore();
      }
      { const gy = -(S.glassesUp || 0) * r * 0.2; strokeLine(g, [[hx - r * 0.06, hy - r * 0.05 + gy], [hx, hy - r * 0.08 + gy], [hx + r * 0.06, hy - r * 0.05 + gy]], r * 0.05, D.glasses); }
      // the far arm of the spectacles comes into view as the head turns: on the turned side you see the arm running back
      // from the far lens toward the far ear, and it is one of the lines that carries a turn
      if (Math.abs(turnSin) > 0.06) {
        const fs = turnSin > 0 ? -1 : 1, fa = Math.abs(turnSin);
        const lx = hx + fs * r * (D.eyeX ?? 0.3), ly = hy - r * 0.02 - (S.glassesUp || 0) * r * 0.2;
        strokeLine(g, [[lx + fs * r * 0.24, ly - r * 0.01], [lx + fs * (r * 0.24 + r * 0.20 * fa), ly - r * 0.14 * fa]], r * 0.045, D.glasses);
      }
    }
    if (D.moustache) {
      mouth(g, hx, hy + r * 0.54, r, S.mouth, D, S.mouthScale || 1);
      const lift = ['A', 'E', 'D', 'O', 'F'].includes(S.mouth) ? -r * 0.03 : 0;
      const p = () => { g.beginPath(); g.moveTo(hx, hy + r * 0.24 + lift); g.bezierCurveTo(hx + r * 0.28, hy + r * 0.14 + lift, hx + r * 0.5, hy + r * 0.3, hx + r * 0.46, hy + r * 0.5); g.quadraticCurveTo(hx + r * 0.3, hy + r * 0.42 + lift, hx + r * 0.2, hy + r * 0.47 + lift); g.quadraticCurveTo(hx + r * 0.08, hy + r * 0.4 + lift, hx, hy + r * 0.44 + lift); g.quadraticCurveTo(hx - r * 0.08, hy + r * 0.4 + lift, hx - r * 0.2, hy + r * 0.47 + lift); g.quadraticCurveTo(hx - r * 0.3, hy + r * 0.42 + lift, hx - r * 0.46, hy + r * 0.5); g.bezierCurveTo(hx - r * 0.5, hy + r * 0.3, hx - r * 0.28, hy + r * 0.14 + lift, hx, hy + r * 0.24 + lift); g.closePath(); };
      litFill(g, p, D.moustache, L, [hx - r * 0.5, hy + r * 0.14, hx + r * 0.5, hy + r * 0.5], lw);
      for (const s of [-1, 1]) strokeLine(g, [[hx + s * r * 0.12, hy + r * 0.3 + lift], [hx + s * r * 0.2, hy + r * 0.4 + lift]], lw * 0.5, shade(D.moustache, -0.35));
    } else mouth(g, hx, hy + r * 0.44, r, S.mouth, D, S.mouthScale || 1);
    if (S.sweat) { const sy2 = (S.sweat > 1 ? 0 : 0) + ((t * 1.5) % 1) * r * 0.25; const p = () => { g.beginPath(); g.moveTo(hx + r * 0.78, hy - r * 0.55 + sy2); g.quadraticCurveTo(hx + r * 0.92, hy - r * 0.3 + sy2, hx + r * 0.84, hy - r * 0.22 + sy2); g.arc(hx + r * 0.78, hy - r * 0.26 + sy2, r * 0.07, 0, Math.PI, false); g.closePath(); }; p(); g.fillStyle = '#9fd6ff'; g.fill(); inkStroke(g, lw * 0.6); }
    if (S.shock > 0.05) { for (const side of [-1, 1]) for (let i = 0; i < 3; i++) { const a = -Math.PI / 2 + side * (0.95 + i * 0.32); g.taper = [0.25, 0.85]; strokeLine(g, [[hx + Math.cos(a) * r * 1.42, hy + Math.sin(a) * r * 1.42], [hx + Math.cos(a) * r * (1.56 + S.shock * 0.3), hy + Math.sin(a) * r * (1.56 + S.shock * 0.3)]], lw * 1.6); } } // surprise marks beside the head, clear of the hair
    if (S.sparkle) { for (const [ax, ay, k] of [[0.95, -0.75, 1], [1.15, -0.35, 0.6], [-1.05, -0.6, 0.7]]) { const sx2 = hx + ax * r, sy2 = hy + ay * r, q = r * 0.12 * k * S.sparkle; g.beginPath(); g.moveTo(sx2, sy2 - q); g.quadraticCurveTo(sx2, sy2, sx2 + q, sy2); g.quadraticCurveTo(sx2, sy2, sx2, sy2 + q); g.quadraticCurveTo(sx2, sy2, sx2 - q, sy2); g.quadraticCurveTo(sx2, sy2, sx2, sy2 - q); g.fillStyle = '#fff4c2'; g.fill(); inkStroke(g, lw * 0.6); } }
    g.restore();
  } else if (S.shock) {
    // seen from behind: shock lines still read above the head
    for (let i = 0; i < 5; i++) { const a = -Math.PI / 2 + (i - 2) * 0.35; strokeLine(g, [[hx + Math.cos(a) * r * 1.2, hy + Math.sin(a) * r * 1.2], [hx + Math.cos(a) * r * (1.38 + S.shock * 0.12), hy + Math.sin(a) * r * (1.38 + S.shock * 0.12)]], lw * 1.1); }
  }
  g.save(); g.translate(hairShift, 0);
  // the hairline is drawn inside the skull it belongs to: with the far side of the head pulled in, an unclipped fringe
  // hangs past the cheek and leaves a detached sliver at the temple. The clip is the turned skull itself, a hair larger.
  if (turning) { const hclip = headPathTurn(g, hx, hy, r * 1.04, (D.face && D.face.jaw) || 0, turnSin); hclip(); g.clip(); }
  drawHairFront(g, hx, hy, r, D.hair, L);
  g.restore();
  if (D.hat && D.hat.style) drawHat(g, hx, hy, r, D.hat, L, lw);
  if (S.hairUp > 0.05 && D.hair.style === 'bob') { for (const k of [-1, 0, 1]) { const bx = hx + k * r * 0.28, by = hy - r * 1.08; const p = () => { g.beginPath(); g.moveTo(bx - r * 0.07, by + r * 0.08); g.quadraticCurveTo(bx + k * r * 0.12, by - r * 0.3 * S.hairUp, bx + k * r * 0.2 + r * 0.03, by - r * 0.36 * S.hairUp); g.quadraticCurveTo(bx + k * r * 0.05, by - r * 0.12 * S.hairUp, bx + r * 0.07, by + r * 0.08); g.closePath(); }; p(); g.fillStyle = D.hair.color; g.fill(); inkStroke(g, lw * 0.8); } }
  g.restore();
  // front arms (hands on the head, a mug raised to the mouth) go over the head; the right arm always comes last
  if (front && S.armBehind !== 'L') fullArm(S.armL, shL);
  if (S.armBehind !== 'R') fullArm(S.armR, shR);
  g.restore();
}

// ------------------------------------------------------------------ "the old code": an old beige computer creature (S.label = sticker)
export function drawPeg(g, _def, S) {
  const L = S.light || { x: 0.6, color: '#ff5a4a', rim: 0.5 };
  const lw = 9, t = S.t || 0;
  const cx = 512, base = 960;
  const sq = S.squash || 0; // + squashes, - stretches
  g.save(); g.translate(cx + (S.shake || 0) * 8, base - (S.jump || 0)); g.scale(1 + sq * 0.12, 1 - sq * 0.12); g.translate(-cx, -base);
  const w = 470, h = 380, x0 = cx - w / 2, y0 = base - 120 - h;
  for (const s of [-1, 1]) { const kick = S.arms === 'pump' ? Math.sin(t * 28 + (s > 0 ? Math.PI : 0)) * 26 : 0; strokeLine(g, [[cx + s * 120, base - 125], [cx + s * 130 + kick, base - 12]], lw * 1.3); g.beginPath(); g.ellipse(cx + s * 146 + kick, base - 10, 38, 16, 0, 0, Math.PI * 2); g.fillStyle = '#2a2420'; g.fill(); inkStroke(g, lw * 0.8); }
  const sh = [[x0 + 10, y0 + h * 0.62], [x0 + w - 10, y0 + h * 0.62]];
  const armA = S.arms || 'rest';
  const pumpV = Math.sin(t * 30);
  const hands = armA === 'up' ? [[x0 - 120, y0 - 60 + Math.sin(t * 20) * 20], [x0 + w + 120, y0 - 60 - Math.sin(t * 20) * 20]] : armA === 'pump' ? [[x0 - 140, y0 + h * 0.25 + pumpV * 90], [x0 + w + 140, y0 + h * 0.25 - pumpV * 90]] : [[x0 - 50, y0 + h + 30 + Math.sin(t * 2) * 6], [x0 + w + 50, y0 + h + 30 - Math.sin(t * 2) * 6]];
  for (let i = 0; i < 2; i++) { const e = [(sh[i][0] + hands[i][0]) / 2 + (i ? 34 : -34), (sh[i][1] + hands[i][1]) / 2 + 24]; strokeLine(g, [sh[i], e, hands[i]], lw * 1.25); hand(g, e, hands[i], lw, armA === 'rest' ? 'open' : 'open'); }
  const d = 70;
  g.beginPath(); g.moveTo(x0, y0); g.lineTo(x0 + d, y0 - d * 0.7); g.lineTo(x0 + w + d, y0 - d * 0.7); g.lineTo(x0 + w, y0); g.closePath(); g.fillStyle = '#e9e1c8'; g.fill(); inkStroke(g, lw);
  g.beginPath(); g.moveTo(x0 + w, y0); g.lineTo(x0 + w + d, y0 - d * 0.7); g.lineTo(x0 + w + d, y0 + h - d * 0.7); g.lineTo(x0 + w, y0 + h); g.closePath(); g.fillStyle = '#a99f84'; g.fill(); inkStroke(g, lw);
  litFill(g, () => { g.beginPath(); g.roundRect(x0, y0, w, h, 22); }, '#d6ccb0', L, [x0, y0, x0 + w, y0 + h], lw);
  // dust, scuffs, a peeling sticker
  g.save(); g.beginPath(); g.roundRect(x0, y0, w, h, 22); g.clip();
  g.globalAlpha = 0.22; g.fillStyle = '#8a7a50'; g.fillRect(x0, y0 + h * 0.82, w, h * 0.18);
  g.globalAlpha = 0.35; g.fillStyle = '#9a8c66'; for (let i = 0; i < 40; i++) { const a = (i * 97) % w, b = (i * 53) % h; g.fillRect(x0 + a, y0 + b, 3, 3); }
  g.globalAlpha = 1; g.restore();
  g.save(); g.translate(x0 + w - 110, y0 + h - 70); g.rotate(-0.12); g.fillStyle = '#f0e6b0'; g.fillRect(-40, -18, 84, 36); g.strokeStyle = INK; g.lineWidth = 4; g.strokeRect(-40, -18, 84, 36); g.fillStyle = '#5a4a2a'; g.font = '22px Lucky'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(S.label ?? 'v1', 2, 2); g.restore();
  const sx = x0 + 45, sy = y0 + 40, sw = w - 90, shh = h * 0.56;
  g.beginPath(); g.roundRect(sx - 14, sy - 14, sw + 28, shh + 28, 26); g.fillStyle = '#bfb496'; g.fill(); inkStroke(g, lw * 0.8);
  const awake = S.awake || 0;
  const flick = awake ? (0.85 + 0.15 * Math.sin(t * 47)) : (0.8 + 0.2 * Math.sin(t * 3));
  g.beginPath(); g.roundRect(sx, sy, sw, shh, 30); g.fillStyle = awake ? mix('#1a0d0d', '#6a1010', awake * flick) : mix('#0e1812', '#16281e', flick); g.fill(); inkStroke(g, lw * 0.8);
  const fc = awake ? '#ff5444' : '#6fdc8c', fx = sx + sw / 2, fy = sy + shh / 2;
  g.save(); g.shadowColor = fc; g.shadowBlur = awake ? 34 : 14; g.strokeStyle = fc; g.fillStyle = fc; g.lineCap = 'round'; g.lineWidth = 12;
  if (!awake) {
    const br = Math.sin(t * 2.2);
    for (const s of [-1, 1]) { g.beginPath(); g.arc(fx + s * 70, fy - 14, 28, 0.15 * Math.PI, 0.85 * Math.PI); g.stroke(); }
    g.beginPath(); g.ellipse(fx, fy + 40, 14 + br * 4, 16 + br * 6, 0, 0, Math.PI * 2); g.lineWidth = 8; g.stroke();
  } else {
    const ew = 34 + 12 * awake * (S.eyePop || 1);
    for (const s of [-1, 1]) { g.beginPath(); g.ellipse(fx + s * 72, fy - 18, ew, ew * 1.1, 0, 0, Math.PI * 2); g.fill(); g.fillStyle = '#2a0606'; g.beginPath(); g.arc(fx + s * 66 + (S.lookX || 0) * 12, fy - 14, 13, 0, Math.PI * 2); g.fill(); g.fillStyle = fc; }
    g.lineWidth = 12; for (const s of [-1, 1]) { g.beginPath(); g.moveTo(fx + s * 115, fy - 78); g.lineTo(fx + s * 35, fy - 52); g.stroke(); }
    g.beginPath(); g.moveTo(fx - 85, fy + 42); for (let i = 0; i <= 8; i++) g.lineTo(fx - 85 + i * 21.25, fy + (i % 2 ? 62 : 42)); g.lineWidth = 8; g.stroke();
    g.beginPath(); g.moveTo(fx - 90, fy + 38); g.quadraticCurveTo(fx, fy + 100, fx + 90, fy + 38); g.stroke();
  }
  g.restore();
  g.save(); g.beginPath(); g.roundRect(sx, sy, sw, shh, 30); g.clip(); g.globalAlpha = 0.13; g.fillStyle = '#000'; const so = (t * 60) % 8; for (let y = sy - 8 + so; y < sy + shh; y += 8) g.fillRect(sx, y, sw, 3); g.globalAlpha = 0.18; g.fillStyle = '#fff'; g.beginPath(); g.ellipse(sx + sw * 0.28, sy + shh * 0.22, sw * 0.22, shh * 0.1, -0.3, 0, Math.PI * 2); g.fill(); g.restore();
  const fy0 = y0 + h * 0.8;
  g.beginPath(); g.roundRect(x0 + 60, fy0, 180, 22, 6); g.fillStyle = '#3a342a'; g.fill(); inkStroke(g, lw * 0.6);
  for (let i = 0; i < 5; i++) { g.beginPath(); g.moveTo(x0 + 290 + i * 24, fy0 - 6); g.lineTo(x0 + 290 + i * 24, fy0 + 34); inkStroke(g, lw * 0.5); }
  const led = awake ? (Math.sin(t * 25) > 0 ? '#ff3a2a' : '#7a1a10') : (Math.sin(t * 3) > 0 ? '#3fbf6a' : '#1f5a32');
  g.beginPath(); g.arc(x0 + w - 44, fy0 + 12, 13, 0, Math.PI * 2); g.fillStyle = led; g.fill(); inkStroke(g, lw * 0.5);
  // the "peg": a plug sticking out of the top, wobbling
  const px = x0 + w * 0.62 + d * 0.5, py = y0 - d * 0.35, wob = Math.sin(t * (awake ? 18 : 2)) * (awake ? 0.25 : 0.06);
  g.save(); g.translate(px, py); g.rotate(wob); g.translate(-px, -py);
  strokeLine(g, [[px, py], [px - 10, py - 70], [px + 20, py - 130]], lw * 1.6, '#2c2c30');
  g.save(); g.translate(px + 20, py - 150); g.rotate(0.25);
  g.beginPath(); g.roundRect(-34, -30, 68, 60, 10); g.fillStyle = '#2c2c30'; g.fill(); inkStroke(g, lw * 0.7);
  for (const s of [-1, 1]) { g.fillStyle = '#d8c46a'; g.fillRect(s * 16 - 5, -62, 10, 34); g.strokeStyle = INK; g.lineWidth = 4; g.strokeRect(s * 16 - 5, -62, 10, 34); }
  if (awake) { g.strokeStyle = '#ffe36a'; g.lineWidth = 6; for (let i = 0; i < 4; i++) { const a = -Math.PI / 2 + (i - 1.5) * 0.5 + Math.sin(t * 40 + i) * 0.2; g.beginPath(); g.moveTo(Math.cos(a) * 70, -40 + Math.sin(a) * 70); g.lineTo(Math.cos(a + 0.2) * 95, -40 + Math.sin(a + 0.2) * 95); g.lineTo(Math.cos(a - 0.1) * 120, -40 + Math.sin(a - 0.1) * 120); g.stroke(); } }
  g.restore(); g.restore();
  if (!awake) {
    g.save(); g.globalAlpha = 0.75; g.strokeStyle = '#e8e8e8'; g.lineWidth = 3;
    const ox = x0 + 6, oy = y0 + 6;
    for (let i = 0; i < 6; i++) { const a = (i / 5) * Math.PI / 2; g.beginPath(); g.moveTo(ox, oy); g.lineTo(ox + Math.cos(a) * 150, oy + Math.sin(a) * 150); g.stroke(); }
    for (let k = 1; k <= 4; k++) { g.beginPath(); for (let i = 0; i <= 5; i++) { const a = (i / 5) * Math.PI / 2, rr = k * 34 + (i % 2) * 6; const X = ox + Math.cos(a) * rr, Y = oy + Math.sin(a) * rr; i ? g.quadraticCurveTo(ox + Math.cos(a - 0.15) * rr * 0.85, oy + Math.sin(a - 0.15) * rr * 0.85, X, Y) : g.moveTo(X, Y); } g.stroke(); }
    g.restore();
    // floating Zzz
    for (let k = 0; k < 3; k++) { const u = ((t * 0.55 + k / 3) % 1); g.save(); g.globalAlpha = Math.sin(u * Math.PI); g.font = `${Math.round(50 + u * 40)}px Lucky`; g.lineWidth = 8; g.strokeStyle = INK; g.fillStyle = '#e8fff0'; g.textAlign = 'center'; const zx = x0 + w + 40 + u * 130 + Math.sin(u * 8) * 20, zy = y0 - 40 - u * 260; g.strokeText('Z', zx, zy); g.fillText('Z', zx, zy); g.restore(); }
  }
  g.restore();
}

// ------------------------------------------------------------------ card: a character drawn into a canvas texture on a plane
export class Card {
  constructor(drawFn, def, { worldH = 1.5, cw = 1024, ch = 1536, footY = 1500 } = {}) {
    this.drawFn = drawFn; this.def = def;
    this.canvas = document.createElement('canvas'); this.canvas.width = cw; this.canvas.height = ch;
    this.g = brushify(this.canvas.getContext('2d'));
    this.tex = new THREE.CanvasTexture(this.canvas); this.tex.colorSpace = THREE.SRGBColorSpace; this.tex.anisotropy = 8;
    const worldW = worldH * cw / ch;
    const geo = new THREE.PlaneGeometry(worldW, worldH); geo.translate(0, worldH / 2 - worldH * (1 - footY / ch), 0);
    this.mat = new THREE.MeshBasicMaterial({ map: this.tex, transparent: false, alphaTest: 0.5, alphaToCoverage: true, side: THREE.DoubleSide, toneMapped: false });
    this.mesh = new THREE.Mesh(geo, this.mat);
    this.group = new THREE.Group(); this.group.add(this.mesh);
    const sc = document.createElement('canvas'); sc.width = sc.height = 128; const sg = sc.getContext('2d');
    const gr = sg.createRadialGradient(64, 64, 4, 64, 64, 64); gr.addColorStop(0, 'rgba(0,0,0,0.6)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); sg.fillStyle = gr; sg.fillRect(0, 0, 128, 128);
    this.shadow = new THREE.Mesh(new THREE.PlaneGeometry(worldW * 0.75, worldW * 0.22), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(sc), transparent: true, depthWrite: false, toneMapped: false }));
    this.shadow.rotation.x = -Math.PI / 2; this.shadow.position.y = 0.004;
    // OFF unless the set asks for a contact pool. A figure's feet need to answer "what is this standing on", and this
    // mesh was that answer - but it is a black ellipse under every card, ungraded, and the reference stands its figures
    // on the floor with a line and nothing else. The ground line and the ink do that job; a pool is opt-in.
    this.shadow.visible = false;
    this.group.add(this.shadow);
    this.key = null;
    this.headY = def && def.headY ? worldH * (footY - def.headY) / ch : worldH * 0.55;
  }
  // the head's height in output pixels for this camera: what decides whether fine face detail can be drawn at all
  headPixels(camera, screenH) {
    const worldH = this.mesh.geometry.parameters.height;
    const r = worldH * ((this.def?.headR ?? 205) / this.canvas.height);
    const base = new THREE.Vector3(); this.group.getWorldPosition(base);
    const cy = base.y + (this.headY ?? worldH * 0.55);
    const a = new THREE.Vector3(base.x, cy + r, base.z).project(camera);
    const b = new THREE.Vector3(base.x, cy - r, base.z).project(camera);
    return Math.abs(a.y - b.y) / 2 * screenH;
  }
  set(state, tint = 1) {
    const key = JSON.stringify(state);
    if (key !== this.key) {
      this.key = key;
      // reset the whole 2d state, not just the pixels: a clip left set by the previous draw (the body clip in
      // drawPerson) would otherwise survive and swallow everything drawn outside it on the next frame - which
      // is how a figure loses its legs while the draw path runs perfectly
      const g = this.g;
      if (typeof g.reset === 'function') g.reset();
      else { g.setTransform(1, 0, 0, 1, 0, 0); }
      g.clearRect(0, 0, this.canvas.width, this.canvas.height);
      this.drawFn(g, this.def, state);
      this.tex.needsUpdate = true;
    }
    this.mat.color.setScalar(tint);
  }
  face(camera) {
    const p = new THREE.Vector3(); this.group.getWorldPosition(p);
    this.mesh.rotation.y = Math.atan2(camera.position.x - p.x, camera.position.z - p.z) - this.group.rotation.y;
  }
  // faceTo: what the card's own "facing" field means. 'camera' or nothing is the lens; a number is a world yaw in
  // radians; a string is another figure's id or a named item, resolved through the set, so a description can say
  // "facing": "mara" and mean it. Everything is applied to the mesh, not the group, so the group keeps the figure's
  // place and a walk still moves it.
  faceTo(camera, resolve) {
    const spec = this.facingSpec;
    if (spec === undefined || spec === null || spec === 'camera') { this.face(camera); return; }
    if (typeof spec === 'number') { this.mesh.rotation.y = spec - this.group.rotation.y; return; }
    const p = new THREE.Vector3(); this.group.getWorldPosition(p);
    const t = resolve ? resolve(spec) : null;
    if (!t) {
      // an unresolvable target is not a reason to silently stare at the lens: keep the figure where it was told to look
      // only when there is nothing to resolve, and let the gate in main.js report the name that did not resolve.
      this.face(camera); return;
    }
    // A CARD STOPS READING AS A BODY PAST ABOUT FIFTY-FIVE DEGREES. At ninety it is a vertical sliver: a head, a strip
    // of coat and a line. Correct, silent and unusable, so the resolved turn is clamped to the limit and the clamp is
    // reported. An author who declares a number past the limit instead is refused at startup, because a number is a
    // statement of intent and a name is a request.
    const want = Math.atan2(t.x - p.x, t.z - p.z);
    const camYaw = Math.atan2(camera.position.x - p.x, camera.position.z - p.z);
    let d = want - camYaw;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    const LIMIT = (this.yawLimit ?? 55) * Math.PI / 180;
    if (Math.abs(d) > LIMIT) {
      const was = Math.round(Math.abs(d) * 180 / Math.PI);
      d = Math.sign(d) * LIMIT;
      if (typeof window !== 'undefined') (window.__faceClamp = window.__faceClamp || []).push(`${this.figName || 'figure'}: turned to "${spec}" would be ${was} deg off the lens, clamped to ${this.yawLimit ?? 55} deg`);
    }
    this.mesh.rotation.y = camYaw + d - this.group.rotation.y;
  }
}
