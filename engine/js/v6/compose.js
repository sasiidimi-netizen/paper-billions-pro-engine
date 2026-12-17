// v6 COMPOSER: the rules live here, not in the film
//
// Every rule the notes asked for is enforced by this file, so a new topic inherits all six with no topic-specific
// code. The composer takes a scene SPEC (data: a mood, a view, furniture, cast, props, lights, documents) and returns
// a RESOLVED scene graph plus a list of violations. Nothing below knows what the film is about.
//
//   1. Z-ORDER AND PROP ANCHORS. The draw order is fixed: bg -> furniture_back -> characters -> furniture_front ->
//      props. A prop is never positioned by a coordinate a shot author typed: it is anchored either to a furniture
//      surface (`on: 'desk'`, which resolves to that furniture's topY) or to a character's hand socket (`hand: role`,
//      which resolves to handPoint of that figure). A prop with no anchor is a violation and is not drawn.
//   2. HAIR SLOTS. Every hairstyle is a named slot in HAIR_SLOTS, and every one of them is anchored to the top skull
//      arc in scene2d.js (hairline measured above the head centre). A descriptor naming an unknown slot is a
//      violation.
//   3. SOURCE-BOUND LIGHT. A light is a scene object with a type and an anchor. The pass is only run at a position
//      that resolves to a real emitter - a window, a pendant, a lamp, a screen - and the emitter is drawn with the
//      same colour. A light whose anchor does not resolve is a violation and emits nothing, so a pool with no source
//      in the frame cannot be drawn.
//   4. SPLIT PANELS. Sibling panels must differ in mood, in framing and in cast. Duplicate character ids across
//      panels, a repeated mood or a repeated framing are violations. Panel props are always in the props band, which
//      is drawn after the characters, so an oversized prop cannot hide behind a back.
//   5. DEPTH BANDS. A scene must fill three bands: a view or wall feature at the back, midground furniture, and
//      foreground props on a surface or in a hand. An empty room is a violation, not a style.
//   6. DOCUMENTS. A document carries a date, a title, a subtitle and body lines, and a stamp is BOUND to the
//      document's own year: a stamp whose year differs from the card it sits on is refused, which is why BANKRUPT
//      can never land on a 1975 card.

import { PALETTE, drawRoom, drawFigure, handPoint, drawHandOver, grainAndVignette, HAIRLINES } from './scene2d.js';
import { drawProp, PROPS } from './props.js';
import { applyLight, lightEmitter } from './light.js';
import { drawSplitPanels } from './primitives.js';

// ------------------------------------------------------------------ rule vocabulary
export const RULES = ['z-order', 'hair-slot', 'light-source', 'split-distinct', 'depth-bands', 'document'];
export const HAIR_SLOTS = Object.keys(HAIRLINES).concat(['bob', 'long', 'curly', 'ponytail']);

// a mood is a named palette, so "distinct background colour" is a comparison of names, not of hex strings
export const MOODS = {
  amber:  { wall: '#e8cba0', floor: '#96663a', warm: true },
  sepia:  { wall: '#efdfbe', floor: '#b3854c', warm: true },
  paper:  { wall: '#c8bda6', floor: '#8a7a5f', warm: true },
  dusk:   { wall: '#2a3242', floor: '#241d1a', warm: false },
  teal:   { wall: '#3f6b6b', floor: '#2e4a4a', warm: false },
  steel:  { wall: '#cfdde4', floor: '#9aa9b0', warm: false },
  vault:  { wall: '#5c2c28', floor: '#3a1f1d', warm: false },
  ivory:  { wall: '#efe6d2', floor: '#c8b28c', warm: true },
};

// light colours, matched to the source that emits them
export const LIGHT_COLORS = {
  amber: { tint: [255, 196, 118], rig: 'desk-lamp' },
  warm:  { tint: [255, 210, 145], rig: 'ceiling' },
  window: { tint: [255, 226, 170], rig: 'window-left' },
  cyan:  { tint: [150, 205, 255], rig: 'screen' },
  moon:  { tint: [190, 205, 235], rig: 'overcast' },
};

// furniture knows where its own top surface is: the anchor a surface prop attaches to
const FURNITURE = {
  desk:      { prop: 'desk',      top: 0.14, h: 0.32, w: 0.70 },
  workbench: { prop: 'workbench', top: 0.22, h: 0.34, w: 0.42 },
  boardTable: { prop: 'boardTable', top: 0.20, h: 0.26, w: 0.66 },
  counter:   { prop: 'counter',   top: 0.18, h: 0.30, w: 0.60 },
  labBench:  { prop: 'labBench',  top: 0.24, h: 0.32, w: 0.44 },
};
// furniture that is scenery, not a surface
const SCENERY = {
  chair: { prop: 'chair' },
  filingWall: { prop: 'filingWall' },
  shelf: { prop: 'filingWall' },
  vaultDoor: { prop: 'vaultDoor' },
};

const px = (W, H) => ({ x: (v) => v * W, y: (v) => v * H });

// A prop is fitted INSIDE its box keeping its own aspect (that is what drawProp does), so the box is not where the
// furniture actually is. Anchors resolve against the drawn rect: this is why a mug lands on the desk instead of
// beside it.
export function fittedRect(id, box) {
  const spec = PROPS[id];
  if (!spec) return box;
  const s = Math.min(box.w / spec.w, box.h / spec.h);
  const w = spec.w * s, h = spec.h * s;
  return { x: box.x + (box.w - w) / 2, y: box.y + (box.h - h) / 2, w, h };
}

// ------------------------------------------------------------------ resolve: spec -> scene graph + violations
export function resolveScene(spec, W, H) {
  const P = px(W, H);
  const V = [];
  const bad = (rule, detail) => V.push({ rule, detail });

  const mood = MOODS[spec.mood];
  if (!mood) bad('depth-bands', `unknown mood "${spec.mood}"`);

  // ---- furniture: a box in fractions, resolved to px, with its top surface
  const furn = (spec.furniture || []).map((f) => {
    const kind = FURNITURE[f.id] || SCENERY[f.id];
    if (!kind) { bad('z-order', `unknown furniture "${f.id}"`); return null; }
    const box = { id: f.id, prop: kind.prop, band: f.band === 'back' ? 'furniture_back' : 'furniture_front',
      x: P.x(f.x), y: P.y(f.y), w: P.x(f.w), h: P.y(f.h) };
    const fit = fittedRect(kind.prop, box);
    box.fit = fit;
    box.topY = fit.y + fit.h * (kind.top ?? 0);
    box.surface = !!FURNITURE[f.id];
    return box;
  }).filter(Boolean);
  const surface = (name) => furn.find((f) => f.id === name && f.surface);

  // ---- cast
  const figures = (spec.cast || []).map((c) => {
    // 5-8% headroom: a figure is scaled down until the top of its head clears the frame edge, so a head is never
    // crowding the top of a shot in any topic
    const HEADROOM = 0.06;
    if (!c.design || !c.design.hairStyle) bad('hair-slot', `figure "${c.role}" has no hair slot`);
    else if (!HAIR_SLOTS.includes(c.design.hairStyle)) bad('hair-slot', `figure "${c.role}" hair "${c.design.hairStyle}" is not a slot`);
    const groundY = P.y(c.groundY);
    let h = P.y(c.h);
    if (groundY - h < H * HEADROOM) h = groundY - H * HEADROOM;
    return { role: c.role, design: c.design, x: P.x(c.x), groundY, h, pose: c.pose || {} };
  });

  // ---- props: every prop must be anchored, and its position comes from the anchor, never from the spec
  const props = [];
  for (const pr of (spec.surfaceProps || [])) {
    const f = surface(pr.on);
    if (!f) { bad('z-order', `surface prop "${pr.id}" is anchored to "${pr.on}", which is not a surface in this scene`); continue; }
    const w = P.x(pr.w ?? 0.09), h = P.y(pr.h ?? 0.09);
    props.push({ id: pr.id, band: 'props', x: f.fit.x + f.fit.w * (pr.u ?? 0.5) - w / 2, y: f.topY - h, w, h,
      anchor: `surface:${pr.on}`, rot: pr.rot });
  }
  for (const pr of (spec.handProps || [])) {
    const fig = figures.find((f) => f.role === pr.role);
    if (!fig) { bad('z-order', `hand prop "${pr.id}" is anchored to "${pr.role}", who is not in this scene`); continue; }
    const a = handPoint(fig.x, fig.groundY, fig.h, { hands: 'hold' }, -1);
    const b = handPoint(fig.x, fig.groundY, fig.h, { hands: 'hold' }, 1);
    const cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
    // a held object is wide enough that its outer edges reach the hands, so the hands land on the EDGES of a page
    // rather than over its text, and the arms still meet the object
    const span = Math.abs(b.x - a.x);
    const w = Math.max(fig.h * (pr.w ?? 0.20), span * 1.22), h = fig.h * (pr.h ?? 0.14);
    props.push({ id: pr.id, band: 'props', x: cx - w / 2, y: cy - h / 2, w, h, anchor: `hand:${pr.role}`,
      handOver: { x: fig.x, groundY: fig.groundY, h: fig.h, design: fig.design, edge: true }, rot: pr.rot });
  }
  for (const pr of (spec.wallProps || [])) {
    props.push({ id: pr.id, band: 'furniture_back', x: P.x(pr.x), y: P.y(pr.y), w: P.x(pr.w), h: P.y(pr.h),
      anchor: 'wall', rot: pr.rot });
  }

  // ---- lights: resolved to a real emitter or not drawn at all
  const lights = [];
  for (const L of (spec.lights || [])) {
    const col = LIGHT_COLORS[L.color] || LIGHT_COLORS.amber;
    let x = null, y = null;
    if (L.anchor === 'view') {
      const v = spec.view || {};
      if (v.kind && v.kind !== 'none') {
        x = P.x((v.windowX ?? 0.08) + 0.17); y = P.y(0.22);
      }
    } else if (L.anchor === 'surface') {
      const f = surface(L.on);
      if (f) { x = f.fit.x + f.fit.w / 2; y = f.topY - P.y(0.02); }
    } else if (typeof L.anchor === 'string' && L.anchor.startsWith('prop:')) {
      const id = L.anchor.slice(5);
      const pr = props.find((p) => p.id === id);
      if (pr) { x = pr.x + pr.w * 0.78; y = pr.y + pr.h * 0.22; }
    }
    if (x == null) { bad('light-source', `light "${L.type}" anchored to "${L.anchor}" has no source in the frame`); continue; }
    lights.push({ type: L.type, color: L.color || 'amber', rig: col.rig, tint: col.tint, x, y,
      anchorProp: typeof L.anchor === 'string' && L.anchor.startsWith('prop:') ? L.anchor.slice(5) : null,
      emitter: L.type === 'lamp' || L.type === 'pendant' || L.type === 'screen', strength: L.strength ?? 1 });
  }

  // ---- rule 1b: a prop may not sit inside a figure. The prop slides ALONG its surface to the nearest free span; it
  // is never shrunk to fit and never left overlapping, because a lamp drawn across a torso reads as an error.
  const bodyBox = (f) => ({ x0: f.x - f.h * 0.13, x1: f.x + f.h * 0.13, y0: f.groundY - f.h, y1: f.groundY });
  const hits = (a, b) => a.x < b.x1 && a.x + a.w > b.x0 && a.y < b.y1 && a.y + a.h > b.y0;
  for (const pr of props.filter((p) => p.anchor && p.anchor.startsWith('surface:'))) {
    const f = surface(pr.anchor.slice(8));
    const bodies = figures.map(bodyBox);
    if (!bodies.some((b) => hits(pr, b))) continue;
    const step = f.fit.w * 0.02;
    let placed = false;
    for (let k = 1; k <= 40 && !placed; k++) {
      for (const dir of [-1, 1]) {
        const nx = pr.x + dir * step * k;
        if (nx < f.fit.x || nx + pr.w > f.fit.x + f.fit.w) continue;
        if (!bodies.some((b) => hits({ ...pr, x: nx }, b))) { pr.x = nx; pr.moved = true; placed = true; break; }
      }
    }
    if (!placed) bad('z-order', `surface prop "${pr.id}" cannot be placed clear of the cast on "${f.id}"`);
    for (const L of lights) {
      if (L.anchorProp === pr.id) { L.x = pr.x + pr.w * 0.78; L.y = pr.y + pr.h * 0.22; }
    }
  }

  // ---- documents: stamps bound to the card's own year
  const docs = [];
  for (const d of (spec.docs || [])) {
    if (!d.date || !d.title) bad('document', 'a document needs a date and a title');
    if (!(d.body || []).length) bad('document', `document "${d.title}" has no body lines`);
    if (d.stamp && String(d.stamp.year) !== String(d.date)) {
      bad('document', `stamp "${d.stamp.text} ${d.stamp.year}" cannot sit on a ${d.date} card`);
    }
    const f = d.on ? surface(d.on) : null;
    if (d.on && !f) { bad('document', `document "${d.title}" is anchored to "${d.on}", which is not a surface`); continue; }
    const w = P.x(d.w ?? 0.3), h = w * (d.ratio ?? 1.3);
    docs.push({ ...d, band: 'props', x: f ? f.fit.x + f.fit.w * (d.u ?? 0.5) - w / 2 : P.x(d.x ?? 0.35),
      y: f ? f.topY - h : P.y(d.y ?? 0.2), w, h, anchor: d.on ? `surface:${d.on}` : 'wall' });
  }

  // ---- rule 5a: the depth generator fills a missing foreground band itself. A set with a surface but a shot that
  // names no props is the common case, and "an empty wall with one box on the floor" must be impossible to produce -
  // so the composer puts the set's own ordinary desk objects on the surface rather than failing the shot.
  const DEFAULT_FOREGROUND = ['mug', 'stackPaper'];
  if (!props.some((p) => p.band === 'props') && !docs.length) {
    const f = furn.find((x) => x.surface);
    if (f) {
      DEFAULT_FOREGROUND.forEach((id, i) => {
        const w = P.x(0.055), h = P.y(0.07);
        props.push({ id, band: 'props', x: f.fit.x + f.fit.w * (0.08 + i * 0.84) - w / 2, y: f.topY - h, w, h,
          anchor: `surface:${f.id}`, auto: true });
      });
    }
  }

  // ---- rule 5: three bands, or the scene is a violation
  const hasView = !!(spec.view && spec.view.kind && spec.view.kind !== 'none');
  const backFeature = props.some((p) => p.band === 'furniture_back') || lights.some((l) => l.type === 'pendant');
  const midFurniture = furn.some((f) => f.surface) || (spec.cast || []).length > 0;
  const foreProps = props.some((p) => p.band === 'props') || docs.length > 0;
  if (!hasView && !backFeature) bad('depth-bands', 'no view and no wall feature: the back band is empty');
  if (!midFurniture) bad('depth-bands', 'no furniture and no cast: the midground band is empty');
  if (!foreProps) bad('depth-bands', 'no surface prop, hand prop or document: the foreground band is empty');

  return { id: spec.id, W, H, mood: spec.mood, moodDef: mood, view: spec.view || { kind: 'none' },
    furniture: furn, figures, props, lights, docs, violations: V, bands: { back: hasView || backFeature, mid: midFurniture, fore: foreProps } };
}

// ------------------------------------------------------------------ panels: rule 4
const LAYOUT_PANEL = { 'three-columns': [1 / 3, 1], 'two-columns': [1 / 2, 1], 'four-grid': [1 / 2, 1 / 2], 'two-rows': [1, 1 / 2] };
export function resolvePanels(spec, W, H) {
  const V = [];
  const [fw, fh] = LAYOUT_PANEL[spec.layout || 'three-columns'] || [1 / 3, 1];
  const PW = W * fw, PH = H * fh;
  const panels = (spec.panels || []).map((pn, i) => {
    const R = resolveScene({ ...pn, id: `${spec.id}:p${i}` }, PW, PH);
    R.framing = pn.framing || 'wide';
    return R;
  });
  const moods = panels.map((p) => p.mood);
  const framings = (spec.panels || []).map((p) => p.framing || 'wide');
  const roles = panels.map((p) => p.figures.map((f) => f.role).join('+'));
  for (let i = 0; i < panels.length; i++) {
    if (moods.indexOf(moods[i]) !== i) V.push({ rule: 'split-distinct', detail: `panel ${i + 1} repeats mood "${moods[i]}"` });
    if (framings.indexOf(framings[i]) !== i) V.push({ rule: 'split-distinct', detail: `panel ${i + 1} repeats framing "${framings[i]}"` });
    if (roles[i] && roles.indexOf(roles[i]) !== i) V.push({ rule: 'split-distinct', detail: `panel ${i + 1} repeats cast "${roles[i]}"` });
    for (const pr of panels[i].props) {
      if (pr.band !== 'props') V.push({ rule: 'split-distinct', detail: `panel ${i + 1} prop "${pr.id}" is not in the props band` });
    }
  }
  return { id: spec.id, panels, violations: V, layout: spec.layout || 'three-columns', style: spec.style || 'ink' };
}

// ------------------------------------------------------------------ draw: the layer order is fixed here
function drawFurniture(ctx, R, band) {
  for (const f of R.furniture.filter((f) => f.band === band)) drawProp(ctx, f.prop, f.x, f.y, f.w, f.h, {});
  // wall props (a pendant, a clock) are scenery and belong to the same band: without this a pendant that lights the
  // room would be missing from the frame, which is exactly the source-less glow the rules forbid
  for (const pr of R.props.filter((p) => p.band === band)) drawProp(ctx, pr.id, pr.x, pr.y, pr.w, pr.h, { rot: pr.rot });
}
function drawProps(ctx, R) {
  for (const pr of R.props.filter((p) => p.band === 'props')) {
    drawProp(ctx, pr.id, pr.x, pr.y, pr.w, pr.h, { rot: pr.rot });
    if (pr.handOver) {
      const ho = pr.handOver;
      if (ho.edge) {
        // hands at the left and right outer edges of the object, a little smaller than a free hand, so the text on a
        // held page is never covered
        for (const side of [-1, 1]) {
          const hx = side < 0 ? pr.x + pr.w * 0.06 : pr.x + pr.w * 0.94;
          drawHandOver(ctx, hx, pr.y + pr.h * 0.52, ho.h * 0.78, ho.design);
        }
      } else {
        for (const side of [-1, 1]) {
          const hp = handPoint(ho.x, ho.groundY, ho.h, { hands: 'hold' }, side);
          drawHandOver(ctx, hp.x, hp.y + ho.h * 0.012, ho.h, ho.design);
        }
      }
    }
  }
}

export function drawDoc(ctx, doc) {
  const { x, y, w, h } = doc;
  ctx.save();
  ctx.shadowColor = 'rgba(24,16,8,0.38)'; ctx.shadowBlur = w * 0.10; ctx.shadowOffsetY = h * 0.02;
  ctx.fillStyle = '#fdf8ec'; ctx.fillRect(x, y, w, h);
  ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
  ctx.strokeStyle = PALETTE.ink; ctx.lineWidth = Math.max(2, w * 0.006); ctx.strokeRect(x, y, w, h);
  ctx.fillStyle = '#efe2c6'; ctx.fillRect(x, y, w, h * 0.11);
  ctx.strokeRect(x, y, w, h * 0.11);
  ctx.fillStyle = '#1a1612'; ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.font = `bold ${Math.round(w * 0.045)}px Arial`;
  if (doc.kicker) ctx.fillText(doc.kicker, x + w * 0.06, y + h * 0.055);
  ctx.textAlign = 'right';
  ctx.font = `bold ${Math.round(w * 0.05)}px Arial`;
  ctx.fillText(String(doc.date), x + w * 0.94, y + h * 0.055);
  ctx.textAlign = 'center';
  ctx.font = `bold ${Math.round(w * 0.12)}px "Arial Black", Arial`;
  ctx.fillText(doc.title, x + w * 0.5, y + h * 0.20);
  if (doc.subtitle) {
    ctx.font = `bold ${Math.round(w * 0.065)}px "Arial Black", Arial`;
    ctx.fillText(doc.subtitle, x + w * 0.5, y + h * 0.29);
  }
  ctx.strokeStyle = '#1a1612'; ctx.lineWidth = Math.max(1.5, w * 0.004);
  ctx.beginPath(); ctx.moveTo(x + w * 0.08, y + h * 0.345); ctx.lineTo(x + w * 0.92, y + h * 0.345); ctx.stroke();
  ctx.textAlign = 'left';
  ctx.font = `${Math.round(w * 0.034)}px Arial`;
  ctx.fillStyle = 'rgba(26,22,18,0.88)';
  (doc.body || []).forEach((line, i) => ctx.fillText(line, x + w * 0.08, y + h * (0.41 + i * 0.062)));
  if (doc.fine) {
    ctx.font = `${Math.round(w * 0.026)}px Arial`;
    ctx.fillStyle = 'rgba(26,22,18,0.62)';
    (doc.fine || []).forEach((line, i) => ctx.fillText(line, x + w * 0.08, y + h * (0.78 + i * 0.05)));
  }
  if (doc.stamp) {
    // the stamp is bound to this card's own year, checked in resolveScene
    ctx.save();
    ctx.translate(x + w * 0.5, y + h * 0.93);
    ctx.rotate(-0.03);
    ctx.strokeStyle = '#b3312a'; ctx.lineWidth = Math.max(4, w * 0.014);
    ctx.strokeRect(-w * 0.34, -h * 0.035, w * 0.68, h * 0.07);
    ctx.fillStyle = '#b3312a';
    ctx.textAlign = 'center';
    ctx.font = `bold ${Math.round(w * 0.075)}px "Arial Black", Arial`;
    ctx.fillText(doc.stamp.text, 0, 0);
    ctx.restore();
  }
  ctx.restore();
}

function drawLightPass(ctx, R, mode = 'all') {
  if (mode !== 'ambient') {
    for (const L of R.lights) {
      if (L.emitter) lightEmitter(ctx, L.x, L.y, R.H * 0.11, L.tint, 0.55);
    }
  }
  if (R.lights.length) {
    const L = R.lights[0];
    applyLight(ctx, R.W, R.H, L.rig, { x: L.x / R.W, y: L.y / R.H, strength: L.strength, coreTint: L.tint, mode });
    for (const L2 of R.lights.slice(1)) {
      applyLight(ctx, R.W, R.H, L2.rig, { x: L2.x / R.W, y: L2.y / R.H, strength: L2.strength * 0.6, coreTint: L2.tint, coreSize: 0.06, mode });
    }
  }
}

export function drawSceneGraph(ctx, R) {
  const m = R.moodDef || MOODS.amber;
  // 1. bg
  drawRoom(ctx, R.W, R.H, { warm: m.warm, wall: m.wall, floor: m.floor, window: (R.view.kind || 'none') !== 'none',
    windowX: R.view.windowX ?? 0.08, skyline: R.view.kind === 'skyline', reflect: !!R.view.reflect,
    picture: R.view.picture ?? false });
  // 2. furniture_back
  drawFurniture(ctx, R, 'furniture_back');
  // 2b. the light pool lands on the room before anyone stands in it
  drawLightPass(ctx, R, 'pool');
  // 3. characters
  for (const f of R.figures) drawFigure(ctx, f.x, f.groundY, f.h, f.design, { ...f.pose, bodyType: f.design.silhouette });
  // 4. furniture_front
  drawFurniture(ctx, R, 'furniture_front');
  // 5. props (on a surface or in a hand, both anchored) then documents on a surface
  drawProps(ctx, R);
  for (const d of R.docs) drawDoc(ctx, d);
  // 6. ambient falloff over the cast too, then grain
  drawLightPass(ctx, R, 'ambient');
  grainAndVignette(ctx, R.W, R.H, 0.035);
}

export function drawPanelScene(ctx, panel, p, W, H) {
  const m = panel.moodDef || MOODS.amber;
  const cam = panel.framing || 'wide';
  ctx.save();
  // a framing is a camera, not a label: it moves the same drawing
  const fz = cam === 'push' ? 1.20 : cam === 'low' ? 1.06 : 1.0;
  const dy = cam === 'low' ? 0.06 : cam === 'push' ? -0.02 : 0;
  // the panel was resolved at its own logical size; scale it into the rect the split primitive actually gives, so
  // panel content cannot drift out of its frame
  const sx = p.w / (panel.W || p.w), sy = p.h / (panel.H || p.h);
  ctx.scale(sx, sy);
  const PWp = panel.W || p.w, PHp = panel.H || p.h;
  ctx.translate(PWp * 0.5, PHp * 0.5);
  ctx.scale(fz, fz);
  ctx.translate(-PWp * 0.5, -PHp * (0.5 + dy));
  const R = { ...panel, W: PWp, H: PHp, moodDef: m };
  drawRoom(ctx, PWp, PHp, { warm: m.warm, wall: m.wall, floor: m.floor, window: (panel.view.kind || 'none') !== 'none',
    windowX: panel.view.windowX ?? 0.08, skyline: panel.view.kind === 'skyline', reflect: !!panel.view.reflect, picture: false });
  drawFurniture(ctx, R, 'furniture_back');
  ctx.save(); ctx.beginPath(); ctx.rect(0, 0, PWp, PHp); ctx.clip(); drawLightPass(ctx, R, 'pool'); ctx.restore();
  for (const f of panel.figures) drawFigure(ctx, f.x, f.groundY, f.h, f.design, { ...f.pose, bodyType: f.design.silhouette });
  drawFurniture(ctx, R, 'furniture_front');
  drawProps(ctx, R);
  for (const d of panel.docs) drawDoc(ctx, d);
  ctx.save();
  ctx.beginPath(); ctx.rect(0, 0, PWp, PHp); ctx.clip();
  drawLightPass(ctx, R, 'ambient');
  ctx.restore();
  ctx.restore();
}
