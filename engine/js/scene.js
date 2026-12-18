// A SCENE IS DATA. This module reads a scene description and builds the three.js scene from it: it chooses nothing.
// There is no list of rooms, no set library, no nearest match. A description declares the ground and how far it runs,
// the walls and where they meet the floor, every piece of furniture with its size and position, the camera, and every
// light with its colour and direction. If the description does not say it, it is not in the frame.
//
// Colour may only be a harvested palette role: "wall:0" means role "wall", colour 0 of 6. A literal hex in a scene
// description throws, because a hand-picked colour is a style decision and style is locked at the engine.
import * as THREE from 'three';
import { mat, box, cyl, plane, floorPlane, glow, pointLight, basic, canvasTex, inkMat, liftFace, contactShadow, surfaceTex } from './toon.js';
import { Card, bgPerson, drawPerson } from './chars.js';
import * as OV from './overlay.js';
import { rng } from './util.js';

const HEX6 = /^#?[0-9a-fA-F]{6}$/;

// PER-ACT PALETTE. A description may shift the harvested palette as a whole - rotate its hue, push its saturation,
// lift or drop its value - so an act can be cold and the next warm without any description ever naming a colour.
// `palette: { shift: { hue: 0.06, sat: 1.08, value: 0.94 } }` at the top of a description. hue is a fraction of the
// wheel, sat and value are multipliers.
function shiftRgb(rgb, sh) {
  if (!sh) return rgb;
  let r = ((rgb >> 16) & 255) / 255, g = ((rgb >> 8) & 255) / 255, b = (rgb & 255) / 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  let h = 0, sat = 0;
  if (d > 1e-6) {
    sat = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
    if (mx === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
    else if (mx === g) h = ((b - r) / d + 2) / 6;
    else h = ((r - g) / d + 4) / 6;
  }
  h = (h + (sh.hue || 0) + 1) % 1;
  sat = Math.max(0, Math.min(1, sat * (sh.sat ?? 1)));
  const l2 = Math.max(0, Math.min(1, l * (sh.value ?? 1)));
  const q = l2 < 0.5 ? l2 * (1 + sat) : l2 + sat - l2 * sat, pp = 2 * l2 - q;
  const f = (t) => { t = (t + 1) % 1; return t < 1 / 6 ? pp + (q - pp) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? pp + (q - pp) * (2 / 3 - t) * 6 : pp; };
  const to = (v) => Math.round(Math.max(0, Math.min(1, v)) * 255);
  return (to(f(h + 1 / 3)) << 16) | (to(f(h)) << 8) | to(f(h - 1 / 3));
}

// A palette shift moves the ROOM, not the people and not the light. Skin and ink stay put, and so do the light
// source roles: a warm practical against a cool room is the most reliable device in the reference, and rotating the
// lamp with the walls is what turned it cyan. A description that really wants cold light passes its own `keep`.
const SHIFT_KEEP = ['skin', 'ink', 'practical', 'window', 'highlight'];
export function makeResolver(palette, shift) {
  return function colour(spec, what) {
    if (typeof spec !== 'string') throw new Error(`scene: ${what} needs a palette reference like "wood:2", got ${JSON.stringify(spec)}`);
    if (HEX6.test(spec)) throw new Error(`scene: ${what} uses the literal colour ${spec}. A scene may only name a harvested palette role (config/style_tokens.json scene_palette), never a colour of its own.`);
    const m = /^([a-z_]+)(?::(\d+))?$/.exec(spec);
    if (!m) throw new Error(`scene: ${what} colour ${JSON.stringify(spec)} is not "role" or "role:index"`);
    const list = palette[m[1]];
    if (!list || !list.length) throw new Error(`scene: ${what} names palette role "${m[1]}", which the palette does not have (roles: ${Object.keys(palette).join(', ')})`);
    const i = m[2] === undefined ? 0 : parseInt(m[2], 10);
    if (i >= list.length) throw new Error(`scene: ${what} names ${spec}, but role "${m[1]}" has ${list.length} colours`);
    const keep = (shift && Array.isArray(shift.keep) ? shift.keep : SHIFT_KEEP).includes(m[1]);
    return shiftRgb(parseInt(list[i], 16), keep ? null : shift);
  };
}

// a ground or a walkway that is one flat tone reads as paper. A pattern is declared as a repeat: joints where slabs
// meet, tiles, or stripes, at a declared spacing in metres and in palette tones. It is a texture, so it costs the
// description two lines and costs the renderer nothing. The base tone is painted into the texture, so a lit pattern
// keeps the same palette role as an unpatterned floor.
// THE SEAM IS A LINE IN THE FLOOR, NOT A GRID DRAWN ON IT. The reference's floor seams measure 3-6/255 against their
// floor - a line you read as a joint, not as a bright grid. Our engine's own dark fixture already lands at 4. The old
// default here was a separate palette tone (skirting:3), which on a floor at 75 landed the seam at rgb 176 137 97: a
// contrast of 57 against a target of 3-6, and the brightest thing in the lower half of the frame. So a set that names no
// pattern tone now gets its own floor tone shifted by a few units, and a bright grid is something a set asks for by name.
// This re-tones every existing floor, which is normally the kind of thing not to do at seven in the morning - the reason
// it is right is that the direction is not arbitrary: the quiet seam is correct in every set and the bright one was
// never right anywhere.
const SEAM_SHIFT = 7;
function seamTone(baseHex, delta = SEAM_SHIFT) {
  const r = (baseHex >> 16) & 255, g = (baseHex >> 8) & 255, b = baseHex & 255;
  const sh = (v) => Math.max(0, Math.min(255, Math.round(v + delta)));
  return (sh(r) << 16) | (sh(g) << 8) | sh(b);
}

function patternTex(p, baseHex, lineHex, w, d) {
  const S = 256, lw = Math.max(1, Math.round(S * (p.width ?? 0.05))), step = p.step || 2.5;
  const hx = (n) => '#' + n.toString(16).padStart(6, '0');
  return canvasTex(S, S, (g, ww, hh) => {
    g.fillStyle = hx(baseHex); g.fillRect(0, 0, ww, hh);
    g.strokeStyle = hx(lineHex); g.lineWidth = lw; g.beginPath();
    if (p.kind === 'stripes') { g.moveTo(0, hh / 2); g.lineTo(ww, hh / 2); }
    else { g.moveTo(lw / 2, 0); g.lineTo(lw / 2, hh); g.moveTo(0, lw / 2); g.lineTo(ww, lw / 2); }
    g.stroke();
  }, { repeat: [w / step, d / step] });
}

// ---- one shelf unit: uprights, a back panel, boards at declared heights, goods declared per board -----------------
function buildRack(it, C, rand) {
  const g = new THREE.Group();
  const len = it.len, dep = it.dep, h = it.h, tone = C(it.tone, 'rack tone');
  const board = C(it.board_tone || it.tone, 'rack board');
  const t = 0.05;
  g.add(box(dep, h, t, tone, [0, 0, -len / 2 + t / 2], { center: true, outline: 0.008 }));
  g.add(box(dep, h, t, tone, [0, 0, len / 2 - t / 2], { center: true, outline: 0.008 }));
  // back panel on the side away from the aisle
  const back = box(t, h, len, mat(board), [it.back_side * dep / 2, 0, 0], { center: true, outline: 0.008 });
  g.add(back);
  for (const y of it.boards) g.add(box(dep, 0.045, len, mat(board), [0, y, 0], { center: true, outline: 0.006 }));
  for (const y of it.boards) {
    const rows = Math.max(1, Math.floor((len - 0.2) / (it.goods.step || 0.34)));
    const cols = Math.max(1, it.goods.deep || 2);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (rand() < (it.goods.gap ?? 0.06)) continue;
        const sz = it.goods.size, j = it.goods.jitter ?? 0.04;
        const w = sz[0] * (1 - j + rand() * j * 2), hh = sz[1] * (1 - j + rand() * j * 2), dd = sz[2] * (1 - j + rand() * j * 2);
        const z = -len / 2 + 0.18 + r * ((len - 0.36) / Math.max(1, rows - 1 || 1));
        const x = cols === 1 ? 0 : -dep / 2 + 0.24 + c * ((dep - 0.48) / (cols - 1));
        const tone2 = it.goods.tones[Math.floor(rand() * it.goods.tones.length)];
        const col = C(tone2, 'goods tone');
        const shape = it.goods.shape && it.goods.shape[Math.floor(rand() * it.goods.shape.length)];
        const y0 = y + 0.022;
        if (shape === 'ball') g.add(cyl(w / 2, w / 2, hh, mat(col), [x, y0, z], { outline: 0.006, seg: 14 }));
        else if (shape === 'box-lie') g.add(box(w, dd * 0.7, dd, mat(col), [x, y0, z], { outline: 0.006 }));
        else g.add(box(w, hh, dd, mat(col), [x, y0, z], { outline: 0.006 }));
      }
    }
  }
  return g;
}

// ---- a dump bin: a low open box with goods heaped above its rim, at a child's height -----------------------------
function buildBin(it, C, rand) {
  const g = new THREE.Group();
  const w = it.w, d = it.d, h = it.h, tone = C(it.tone, 'bin tone');
  const t = 0.05;
  g.add(box(w, h, t, tone, [0, 0, d / 2], { outline: 0.008 }));
  g.add(box(w, h, t, tone, [0, 0, -d / 2], { outline: 0.008 }));
  g.add(box(t, h, d, tone, [-w / 2, 0, 0], { outline: 0.008 }));
  g.add(box(t, h, d, tone, [w / 2, 0, 0], { outline: 0.008 }));
  const n = it.goods.count || 18;
  for (let i = 0; i < n; i++) {
    const sz = it.goods.size;
    const s = sz * (0.7 + rand() * 0.7);
    const x = (rand() - 0.5) * (w - 0.24), z = (rand() - 0.5) * (d - 0.24);
    const y = h * 0.55 + rand() * (h * 0.75);
    const col = C(it.goods.tones[Math.floor(rand() * it.goods.tones.length)], 'bin goods');
    if (rand() < 0.35) g.add(cyl(s / 2, s / 2, s, mat(col), [x, y, z], { outline: 0.006, seg: 14 }));
    else g.add(box(s, s, s, mat(col), [x, y, z], { outline: 0.006 }));
  }
  return g;
}

// ---- A DECLARED SILHOUETTE. What makes a prop read as the thing it is, is its outline: a rocket without fins is a
// pencil, a toy that is a cube is a box. points are a unit square with y up (0..1); the silhouette is w by h metres and
// d thick. Optional bands are horizontal strips in palette tones, cut to the silhouette's own width at that height, so a
// band never sticks out past the outline.
function shapeGeom(points, w, h, d, grow = 0) {
  let pts = points.map(([x, y]) => [(x - 0.5) * w, y * h]);
  if (grow) {
    const cx = pts.reduce((a, p) => a + p[0], 0) / pts.length, cy = pts.reduce((a, p) => a + p[1], 0) / pts.length;
    pts = pts.map(([x, y]) => { const dx = x - cx, dy = y - cy, l = Math.hypot(dx, dy) || 1; return [x + (dx / l) * grow, y + (dy / l) * grow]; });
  }
  const geo = new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y))), { depth: d, bevelEnabled: false, curveSegments: 4 });
  geo.translate(0, 0, -d / 2);
  return geo;
}
// the silhouette's own width at one height: the span of the polygon's crossings with that horizontal line
function spanAt(points, w, h, y) {
  const pts = points.map(([x, yy]) => [(x - 0.5) * w, yy * h]);
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < pts.length; i++) {
    const [x0, y0] = pts[i], [x1, y1] = pts[(i + 1) % pts.length];
    if ((y0 <= y && y1 >= y) || (y1 <= y && y0 >= y)) {
      if (Math.abs(y1 - y0) < 1e-9) { lo = Math.min(lo, x0, x1); hi = Math.max(hi, x0, x1); }
      else { const x = x0 + (y - y0) * (x1 - x0) / (y1 - y0); lo = Math.min(lo, x); hi = Math.max(hi, x); }
    }
  }
  return [lo, hi];
}
function buildShape(it, C) {
  const g = new THREE.Group();
  const d = it.d ?? 0.16, t = (it.outline ?? 0.008) * 1.5;
  g.add(new THREE.Mesh(shapeGeom(it.points, it.w, it.h, d), mat(C(it.tone, 'shape tone'))));
  if (t > 0) { const hull = new THREE.Mesh(shapeGeom(it.points, it.w, it.h, d, t), inkMat); hull.userData.hull = true; g.add(hull); }
  for (const b of it.bands || []) {
    let lo = Infinity, hi = -Infinity;
    for (let k = 0; k <= 10; k++) { const [a, c] = spanAt(it.points, it.w, it.h, (b.y0 + (b.y1 - b.y0) * k / 10) * it.h); lo = Math.min(lo, a); hi = Math.max(hi, c); }
    if (!isFinite(lo) || hi <= lo) continue;
    const band = box(hi - lo, (b.y1 - b.y0) * it.h, d * 1.06, mat(C(b.tone, 'shape band')), [(lo + hi) / 2, b.y0 * it.h, 0], { outline: 0 });
    g.add(band);
  }
  return g;
}
// ---- a beam between two declared points. A structure that does not meet itself reads as two objects near each other,
// so a connector is declared by its two ends and the builder orients it between them.
function buildBeam(it, C) {
  const a = new THREE.Vector3(...it.from), b = new THREE.Vector3(...it.to);
  const len = a.distanceTo(b);
  const g = new THREE.Group();
  g.add(box(it.w, it.h, len, mat(C(it.tone, 'beam')), [0, 0, 0], { center: true, outline: it.outline ?? 0.008 }));
  g.position.copy(a.clone().add(b).multiplyScalar(0.5));
  g.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), b.clone().sub(a).normalize());
  g.userData.placed = true;
  return g;
}
// ---- a lathe: a body whose radius changes along its height, so a taper can change partway instead of running straight
function buildLathe(it, C) {
  const g = new THREE.Group();
  const t = (it.outline ?? 0.01) * 1.5;
  const prof = it.profile.map(([r, y]) => new THREE.Vector2(r, y));
  g.add(new THREE.Mesh(new THREE.LatheGeometry(prof, it.seg ?? 40), mat(C(it.tone, 'lathe tone'))));
  if (t > 0) {
    const outer = it.profile.map(([r, y], i) => new THREE.Vector2(r + t, i === 0 ? y - t : (i === it.profile.length - 1 ? y + t : y)));
    const hull = new THREE.Mesh(new THREE.LatheGeometry(outer, it.seg ?? 40), inkMat); hull.userData.hull = true; g.add(hull);
  }
  return g;
}

// ---- a sign board: a slab with text painted on its face, drawn with the film's own brush font --------------------
function buildSign(it, C, fonts) {
  const g = new THREE.Group();
  const tone = C(it.tone, 'sign board');
  // `at` is the board's BOTTOM, like every other item; the box is centred, so it lifts by half its height. Without
  // this the board hangs half below the floor and the lettering lands on the floor line.
  g.add(box(it.w, it.h, it.t, mat(tone), [0, it.h / 2, 0], { center: true, outline: 0.01 }));
  const inkHex = '#' + C(it.ink, 'sign ink').toString(16).padStart(6, '0');
  // the face is an unlit texture, so it is filled with the same lifted tone the lit box faces get; filled with the raw
  // palette role it read as a dark panel inside a bright frame.
  const boardHex = '#' + liftFace(tone).toString(16).padStart(6, '0');
  const ch = Math.round(1024 * it.h / it.w);
  // the board is the fixed width here and the lettering flexes: measure the string in the brush alphabet, shrink it
  // to sit inside the board with its margin, and throw rather than draw a word that runs off the edge.
  const asked = ch * (it.text_fill || 0.55);
  const fit = OV.fitBrushText(it.text ?? '', asked, 1024, {
    field: `a sign board ${it.w}x${it.h} m (${1024}x${ch} px face)`,
  });
  const size = fit.size;
  const wpx = OV.brushTextWidth(it.text ?? '', size);
  const word = String(it.text ?? '');
  // `shown` is how much of the board's own word is painted: the whole word unless a write action is revealing it, in
  // which case the reveal is a window over lettering drawn at its own size and place, so nothing reflows.
  const draw = (c, cw, chh, shown) => {
    c.fillStyle = boardHex; c.fillRect(0, 0, cw, chh);
    // hand lettering, not a font: the same brush alphabet the film's titles use, so the board is part of the drawing
    OV.brushWord(c, shown, (cw - wpx) / 2, chh * 0.78, size, inkHex, { shadow: false });
    if (it.underline !== false) {
      const y = chh * 0.90, pad = size * 0.10;
      c.save(); c.strokeStyle = inkHex; c.lineCap = 'round';
      for (const [k, wd] of [[0, 0.030], [1, 0.016]]) {
        c.lineWidth = chh * wd; c.beginPath();
        for (let i = 0; i <= 24; i++) { const x = (cw - wpx) / 2 - pad + (wpx + pad * 2) * i / 24; const yy = y + k * chh * 0.05 + Math.sin(i * 0.7 + k) * chh * 0.004; i ? c.lineTo(x, yy) : c.moveTo(x, yy); }
        c.stroke();
      }
      c.restore();
    }
  };
  const ct = canvasTex(1024, ch, (c, cw, chh) => draw(c, cw, chh, word));
  // the reveal a write action drives: u of 0 is a blank board, 1 is the finished word
  g.userData.reveal = (u) => {
    const cut = Math.round(Math.max(0, Math.min(1, u)) * [...word].length);
    const shown = [...word].slice(0, cut).join('');
    ct.draw((c, cw, chh) => draw(c, cw, chh, shown));
  };
  const face = new THREE.Mesh(new THREE.PlaneGeometry(it.w * 0.96, it.h * 0.9), basic(0xffffff, { map: ct.tex }));
  face.position.set(0, it.h / 2, it.t / 2 + 0.004);
  g.add(face);
  return g;
}

function buildFigure(f, C, camera, opt) {
  const def = bgPerson(f.variant ?? 0, f.front !== false);
  // a design descriptor adjusts the cast construction - hair style and colour, the body colour, the skin - so a figure
  // can read as a particular kind of person (a plain jacket, short dark hair) without a new drawing path or a portrait
  if (f.design) {
    const D = f.design;
    if (D.headR) def.headR = D.headR;
    if (D.face) def.face = { ...(def.face || {}), ...D.face };
    if (D.browY !== undefined) def.browY = D.browY;
    if (D.noBlush) def.noBlush = true;
    if (D.hair) { if (D.hair.style) def.hair = { ...def.hair, style: D.hair.style }; if (D.hair.sweep !== undefined) def.hair = { ...def.hair, sweep: D.hair.sweep }; if (D.hair.tone) def.hair = { ...def.hair, color: '#' + C(D.hair.tone, 'figure hair').toString(16).padStart(6, '0') }; }
    if (D.body) { if (D.body.tone) def.body = { ...def.body, color: '#' + C(D.body.tone, 'figure body').toString(16).padStart(6, '0') }; if (D.body.style) def.body = { ...def.body, style: D.body.style }; }
    if (D.skin) def.skin = '#' + C(D.skin, 'figure skin').toString(16).padStart(6, '0');
    // spectacles are a feature a description can ask for, not something only a cast design has
    if (D.glasses === false || D.glasses === 'none') def.glasses = null;
    else if (D.glasses) def.glasses = typeof D.glasses === 'string' ? '#' + C(D.glasses, 'figure glasses').toString(16).padStart(6, '0') : def.glasses || '#3a3128';
    if (D.restMouth) def.restMouth = D.restMouth;
    if (D.jaw !== undefined) def.face = { ...(def.face || {}), jaw: D.jaw };
    if (D.legs) def.legs = { ...(def.legs || { top: 1300, foot: 1488, shoe: '#2a2220' }), color: '#' + C(D.legs, 'figure legs').toString(16).padStart(6, '0') };
  }
  const card = new Card((g, D, S) => drawPerson(g, D, S), def, { worldH: f.h || 1.65 });
  // a figure's contact pool only exists if the set asked for pools at all ("shadow": {"on": true})
  if (opt.contact === true) card.shadow.visible = true;
  // the card's own quad must not show: the drawn figure is a cut-out, so the pixels around it are discarded rather
  // than shaded, and the quad never draws a face of its own
  card.mat.transparent = false; card.mat.alphaTest = 0.5; card.mat.alphaToCoverage = false; card.mat.depthWrite = true;
  // The card stays IN the ink pass. Hiding it there leaves the room's depth at its pixels, and the ink pass then draws
  // the shelf edges behind the figure straight across its face. The pass masks an alphaTest mesh with its own texture,
  // so the figure's silhouette is what the ink sees - the same path the film's cast takes.
  card.group.position.set(f.at[0], f.at[1] || 0, f.at[2]);
  const light = { x: f.light?.x ?? -0.6, y: f.light?.y ?? -0.5 };
  // the shape of the figure's own shading travels with the light: how dark the far side goes, how hard the rim is, and
  // how far the lit disc slides off the form before the far side falls away
  for (const k of ['dark', 'rim', 'split']) if (f.light?.[k] !== undefined) light[k] = f.light[k];
  if (f.light?.tone) light.color = '#' + C(f.light.tone, 'figure light').toString(16).padStart(6, '0');
  // ---- POSE. The rig has always had arms (elbow + hand + a hand kind + a prop) but a description could not reach
  // them, so every figure came out armless. `pose.arms` is now a documented field with a default, and the default is
  // arms down: a person with no arms is a diagram, not a person.
  // TOP-LEVEL IS ACCEPTED, because a description that writes "arms": "down" at the figure's top level meant it and used
  // to be ignored in silence. `pose` wins where both are given.
  const PO = { arms: f.arms, hand: f.hand, prop: f.prop, sit: f.sit, front: f.armsFront, ...(f.pose || {}) };
  for (const k of Object.keys(PO)) if (PO[k] === undefined) delete PO[k];
  const B = def.body, cx = 512, legTop = (def.legs && def.legs.top) || 1300, legFoot = (def.legs && def.legs.foot) || 1488;
  // sitting: the hips go to the seat height, which in card pixels is seat metres against the figure's world height.
  // The legs then run from the hip forward and down to the floor, so the shin's length follows the seat rather than
  // the standing leg, and a figure can sit on a chair of any height.
  const seatM = PO.sit && typeof PO.sit === 'object' ? (PO.sit.seat ?? 0.45) : 0.45;
  const sitD = PO.sit ? Math.round((legFoot - legTop) - (seatM * 1536) / (f.h || 1.65)) : 0;
  const shY = B.top + (B.bot - B.top) * 0.2 + sitD,
        waist = B.bot - (B.bot - B.top) * 0.16 + sitD, midY = (shY + waist) / 2;
  const shL = [cx - B.w * 0.36, shY], shR = [cx + B.w * 0.36, shY];
  const handKind = PO.hand || 'open';
  const armsFor = (pose) => {
    switch (pose) {
      case 'rest':    // a forearm forward, the hand on a surface at waist height
        return { armL: { e: [shL[0] - B.w * 0.10, midY + 20], h: [cx - B.w * 0.62, waist], hand: handKind, dir: 'forward' },
                 armR: { e: [shR[0] + B.w * 0.10, midY + 20], h: [cx + B.w * 0.62, waist], hand: handKind, dir: 'forward' } };
      case 'crossed':
        return { armL: { e: [shL[0] + B.w * 0.16, waist - 30], h: [cx + B.w * 0.20, waist - 46], hand: handKind },
                 armR: { e: [shR[0] - B.w * 0.16, waist - 18], h: [cx - B.w * 0.22, waist - 34], hand: handKind } };
      case 'point':
        return { armL: null,
                 armR: { e: [shR[0] + B.w * 0.16, shY + 40], h: [shR[0] + B.w * 0.92, shY + 6], hand: 'point' } };
      case 'raise':
        return { armL: null, armR: { e: [shR[0] + B.w * 0.2, shY - 70], h: [shR[0] + B.w * 0.1, shY - 190], hand: handKind } };
      case 'none':
        return { armL: null, armR: null };
      default:        // 'down': the hand hangs CLEAR of the hip. At B.w * 0.50 the hand sits exactly on the body outline
                      // and the whole arm reads as a stripe of body colour, which is how a figure with arms came out
                      // looking armless. The elbow steps out and the hand sits outside the silhouette.
        // THE JOINT SITS NEAR THE MIDDLE OF THE ARM. The elbow was at midY, which is a third of the way down a limb
        // that hangs to the leg top: the upper arm came out short and the forearm nearly twice it, so every figure read
        // long-limbed whatever the width of the stroke. An upper arm and a forearm are close to equal.
        { const hY = legTop + 30 + sitD, eY = shY + (hY - shY) * 0.48;
          return { armL: { e: [shL[0] - B.w * 0.26, eY], h: [cx - B.w * 0.64, hY], hand: handKind },
                   armR: { e: [shR[0] + B.w * 0.26, eY], h: [cx + B.w * 0.64, hY], hand: handKind } }; }
    }
  };
  const A = armsFor(PO.arms || 'down');
  // a prop in the posed hand (the rig draws mugs, pens and papers through drawProp)
  if (PO.prop && A.armR) { A.armR.prop = PO.prop; A.armR.hand = 'grip'; }
  const FA = f.face || {};
  const MOUTH = { flat: 'flat', smile: 'smile', big: 'bigSmile', frown: 'frown', open: 'A', shock: 'E', talk: 'F', lip: 'lip' };
  // the action vocabulary needs the rig's own geometry (shoulder line, waist, leg top, body width) in card pixels
  const state = { t: 0, mouth: MOUTH[FA.mouth] || f.mouth || def.restMouth || 'lip', look: f.look || [0, 0],
                  bodyW: B.w, shY, waist, legTop,
                  browRaise: FA.browRaise ?? f.browRaise ?? 0, brows: FA.brows || 'neutral',
                  lean: f.lean || 0, tilt: f.tilt || 0, headTurn: FA.headTurn ?? f.headTurn ?? 0, light,
                  // MOUTHS: whose voice this figure mouths. A figure keeps its own name and still mouths the narration;
                  // without this the only way to make a figure speak someone else's line was to rename the figure, which
                  // breaks the moment a topic has two speakers in one shot.
                  mouths: f.mouths || f.id,
                  // ONE AUTHORED CRESCENT PER SHAPE, by number: side, depth, width, dark. No default anywhere - a shape
                  // that does not ask for one renders flat. See litFill in chars.js.
                  crescent: f.crescent, headCrescent: f.headCrescent,
                  armL: A.armL, armR: A.armR, armsFront: PO.front ?? f.armsFront, walk: f.walk,
                  sit: !!PO.sit, sitDrop: sitD, inkScale: 1 };
  // line weight follows the framing: headPixels() is how tall the head lands in output pixels for this camera
  if (opt && opt.h) {
    try {
      const hp = Math.max(20, card.headPixels(camera, opt.h));
      state.inkScale = Math.min(1.9, Math.max(0.72, Math.pow(200 / hp, 0.35)));
    } catch (e) { state.inkScale = 1; }
  }
  // motion and secondary motion live on the card so a described scene can animate itself from update(t)
  card.armsFor = armsFor;
  card.baseState = state;
  card.motion = f.motion || null;
  card.tint = f.tint ?? 1;
  card.set(state, f.tint ?? 1);
  // FACING. This used to be applied once here and then overwritten every frame by main.js calling c.face(camera), so a
  // description could ask a figure to look at someone and get a figure staring down the lens. The declaration now
  // travels with the card and main.js applies it every frame instead of the lens.
  card.figName = f.id;
  card.facingSpec = f.facing;
  // HEAD TURN. A head turn is drawn inside the card, and past about 35 degrees the far eye would have to leave the
  // skull - so a larger value is a description error, not something to clamp. Failing here names the figure, the value
  // and where it came from, so the author sees it before a single frame is rendered.
  const HT_LIMIT = 35;
  const htBad = (v, where) => {
    if (typeof v !== 'number' || !isFinite(v)) throw new Error(`scene: figure "${f.id}" has headTurn ${JSON.stringify(v)}${where} - it must be a number of degrees, positive turning the head toward the figure's left.`);
    if (Math.abs(v) > HT_LIMIT) throw new Error(`scene: figure "${f.id}" asks for headTurn ${v}${where}; the limit is ${HT_LIMIT} degrees each way, because past that the far eye leaves the skull and the turn stops reading. Use "facing" to turn the whole body instead.`);
  };
  if (f.headTurn !== undefined) htBad(f.headTurn, '');
  if (f.face && f.face.headTurn !== undefined) htBad(f.face.headTurn, ' in face');
  for (const k of ((f.motion && f.motion.keys) || [])) if (k.headTurn !== undefined) htBad(k.headTurn, ` at t=${k.t}`);
  card.faceTo(camera, null);
  return card;
}

// one item's geometry, with no placement: the item loop places it, and a grid places its children
function buildItemGeom(it, C, ctx = {}) {
  const rand = ctx.rand || (() => 0.5);
  if (it.type === 'rack') return buildRack(it, C, rand);
  if (it.type === 'bin') return buildBin(it, C, rand);
  if (it.type === 'sign') return buildSign(it, C, ctx.fonts);
  if (it.type === 'slab') return box(it.w, it.h, it.d, mat(C(it.tone, 'slab')), [0, 0, 0], { center: false, outline: 0.008 });
  if (it.type === 'cyl') return cyl(it.rt ?? it.r, it.rb ?? it.r, it.h, mat(C(it.tone, 'cylinder')), [0, 0, 0], { seg: it.seg ?? 40, outline: 0.01 });
  if (it.type === 'cone') return cyl(0.02, it.r, it.h, mat(C(it.tone, 'cone')), [0, 0, 0], { seg: it.seg ?? 40, outline: 0.01 });
  if (it.type === 'shape') return buildShape(it, C);
  if (it.type === 'lathe') return buildLathe(it, C);
  if (it.type === 'beam') return buildBeam(it, C);
  if (it.type === 'page') return buildPage(it, C, ctx);
  if (it.type === 'grid') return buildGrid(it, C, ctx);
  throw new Error(`scene: item type "${it.type}" is not a thing this builder can draw`);
}

// ---- a page: a flat sheet seen on, carrying print ---------------------------------------------------------------
// A document, a newspaper, a form, a letter: the reference uses these constantly as graphic frames. The sheet is a
// slab, and everything on it is drawn into one canvas in fractions of its own width and height, with any lettering
// set in the brush alphabet like every other word in the film.
function buildPage(it, C, ctx = {}) {
  const g = new THREE.Group();
  // a page that names no tone takes paper:0, which is its own family and therefore a neutral default rather than a
  // borrowed one - but it is recorded, because a silently defaulted page is how the film agent came to delete a tone and
  // get a byte-identical frame. A default that leaves no trace is indistinguishable from an instruction that did nothing.
  const tone = C(it.tone || 'paper:0', 'page');
  if (!it.tone && ctx.meta) { if (!ctx.meta.defaulted) ctx.meta.defaulted = []; ctx.meta.defaulted.push('page tone -> paper:0'); }
  const t = it.t ?? 0.004;
  // The sheet and its print have to sit in the same place. The printed face is a plane at h/2, so the sheet's box is
  // lifted by h/2 as well; centred at zero it hung half a page below its own print, which read as a blank lower half
  // and a wood-coloured lip under the sheet.
  g.add(box(it.w, it.h, t, mat(tone), [0, it.h / 2, 0], { center: true, outline: 0.006 }));
  const px = it.px ?? 1024;
  const ph = Math.max(64, Math.round(px * it.h / it.w));
  const paperHex = '#' + tone.toString(16).padStart(6, '0');
  const inkHex = (role) => '#' + C(role || 'ink:0', 'page ink').toString(16).padStart(6, '0');
  // `cut` is the per-entry letter budget for the page's own print: the same reveal as the board, applied to every
  // piece of lettering on the sheet, each one at the size and position it already has.
  const paint = (c, cw, ch, cut = null) => {
    c.fillStyle = paperHex; c.fillRect(0, 0, cw, ch);
    const X = (f) => f * cw, Y = (f) => f * ch;
    // a picture block
    for (const b of it.photos || []) {
      c.fillStyle = inkHex(b.tone || 'wall:1');
      c.fillRect(X(b.x), Y(b.y), X(b.w), Y(b.h));
      if (b.outline !== false) { c.strokeStyle = inkHex('ink:0'); c.lineWidth = Math.max(1, cw * 0.004); c.strokeRect(X(b.x), Y(b.y), X(b.w), Y(b.h)); }
    }
    // solid blocks of print: a headline bar, a caption bar
    for (const b of it.blocks || []) {
      c.fillStyle = inkHex(b.tone || 'ink:2');
      c.fillRect(X(b.x), Y(b.y), X(b.w), Y(b.h));
    }
    // ruled lines of text, ragged on the last row like set type
    for (const L of it.lines || []) {
      const rows = L.rows ?? 6, gap = L.gap ?? 0.018, h = L.weight ?? 0.35;
      c.fillStyle = inkHex(L.tone || 'ink:3');
      for (let i = 0; i < rows; i++) {
        const w = X(L.w) * (i === rows - 1 ? 0.55 : 1);
        c.fillRect(X(L.x), Y(L.y) + Y(gap) * i, w, Math.max(1, Y(gap) * h));
      }
    }
    // hand lettering: a masthead, a caption, a figure
    (it.text || []).forEach((T, k) => {
      const size = (T.size ?? 0.08) * ch;
      const wpx = OV.brushTextWidth(T.text, size);
      const x0 = T.align === 'center' ? X(T.x) - wpx / 2 : T.align === 'right' ? X(T.x) - wpx : X(T.x);
      // T.y is the TOP of the lettering, not its baseline: the brush glyphs overshoot their advance, so a baseline
      // placed at the top edge clips the masthead.
      const letters = [...String(T.text ?? '')];
      const shown = cut === null ? letters.join('') : letters.slice(0, cut[k] ?? 0).join('');
      if (shown) OV.brushWord(c, shown, x0, Math.max(size * 0.92, Y(T.y) + size * 0.92), size, inkHex(T.tone || 'ink:0'), { shadow: false, weight: T.weight ?? 0.16 });
    });
  };
  const ct = canvasTex(px, ph, (c, cw, ch) => paint(c, cw, ch));
  g.userData.reveal = (u) => {
    const cut = (it.text || []).map((T) => Math.round(Math.max(0, Math.min(1, u)) * [...String(T.text ?? '')].length));
    ct.draw((c, cw, ch) => paint(c, cw, ch, cut));
  };
  const face = new THREE.Mesh(new THREE.PlaneGeometry(it.w, it.h), basic(0xffffff, { map: ct.tex }));
  face.position.set(0, it.h / 2, t / 2 + 0.002);
  g.add(face);
  return g;
}

// ---- a grid: N of one item in a regular pattern ----------------------------------------------------------------
// The reference's most reliable device is the graphic frame: a grid of objects, a wall of boxes, a page of print seen
// flat on. This places the same item cols x rows at a declared spacing, with an optional jitter and per-cell tone
// variation, so it reads as drawn rather than stamped.
function buildGrid(it, C, ctx = {}) {
  const g = new THREE.Group();
  const cols = Math.max(1, it.cols ?? 3), rows = Math.max(1, it.rows ?? 2);
  const sx = it.step?.[0] ?? 0.4, sy = it.step?.[1] ?? 0.3;
  const jitter = it.jitter ?? 0, seed = it.seed ?? 7;
  const h = (n) => { const s = Math.sin(n * 91.7 + seed * 13.3) * 43758.5; return s - Math.floor(s); };
  const tones = it.tones || null;
  let k = 0;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++, k++) {
      if (it.gap && h(k * 3 + 1) < it.gap) continue;
      const tpl = { ...(it.item || { type: 'slab', w: 0.2, h: 0.2, d: 0.2, tone: it.tone }) };
      if (tones && tones.length) tpl.tone = tones[Math.floor(h(k * 5 + 2) * tones.length) % tones.length];
      const child = buildItemGeom(tpl, C, ctx);
      const jx = (h(k * 7 + 3) - 0.5) * jitter * sx, jy = (h(k * 11 + 4) - 0.5) * jitter * sy;
      // A grid cell is a place on the shelf, and a box, cylinder or cone is built centred on its own origin, so each
      // child is lifted by half its height to stand ON the cell rather than be half buried in it. The top-level item
      // loop already does this; the grid did not, so a grid of jars sat halfway through its own shelf.
      const lift = (tpl.type === 'slab' || tpl.type === 'cyl' || tpl.type === 'cone') ? (tpl.h ?? 0) / 2 : 0;
      child.position.set((c - (cols - 1) / 2) * sx + jx, r * sy + jy + lift, (h(k * 13 + 5) - 0.5) * jitter * 0.2);
      if (it.face) child.rotation.y = it.face;
      g.add(child);
    }
  }
  return g;
}

export function buildScene(desc, opt = {}) {
  const palette = opt.palette || {};
  const C = makeResolver(palette, desc.palette && desc.palette.shift);
  const rand = rng(desc.seed || 7);
  const scene = new THREE.Scene();
  const meta = { boxes: 0, lights: 0, palette_roles: new Set() };
  const count = (c) => { meta.boxes++; return c; };

  // ---- CONTACT POOLS ARE OFF UNLESS THE SET ASKS FOR THEM, under the same flag as the cast shadows.
  // A pool is a plane with a radial-gradient texture whose centre is 0.85 black and tone-mapped off, so the grade never
  // touches it: it stays black while the room around it goes dark. It is centred on the object and 1.7x its footprint,
  // so the part that shows past the object in perspective is a hard dark band along the bottom and right of every paper
  // and card on a desk, plus a soft pool spreading over the surface underneath. The reference has neither: nothing on
  // its desks carries a shadow, and the only shading on the desk is one painted crescent on its front face. So the
  // crescent is how an object gets depth here, and a pool is something a set asks for by name.
  const SH = desc.shadow || {};
  const CONTACT = SH.on === true && SH.contact !== false;

  // ---- ground: how far it runs, in metres, and what it is made of
  const gr = desc.ground || {};
  // a large face may declare a surface: fine grain plus an optional two-tone wash (see surfaceTex)
  const surfaceMat = (base, spec) => {
    if (!spec) return null;
    const wash = spec.wash ? { ...spec.wash, rgb: C(spec.wash.tone, 'surface wash') } : null;
    return mat(0xffffff, { map: surfaceTex('#' + (base >>> 0).toString(16).padStart(6, '0'), { grain: spec.grain ?? 0.10, wash }) });
  };
  let ground;
  if (gr.pattern) {
    const p = gr.pattern, gbase = C(gr.tone || 'floor:4', 'ground');
    const gline = p.tone ? C(p.tone, 'ground pattern') : seamTone(gbase);
    const ct = patternTex(p, gbase, gline, gr.w || 30, gr.d || 30);
    ground = floorPlane(gr.w || 30, gr.d || 30, 0xffffff, gr.y || 0, { map: ct.tex });
  } else if (gr.surface) {
    const sm = surfaceMat(C(gr.tone || 'floor:4', 'ground'), gr.surface);
    ground = floorPlane(gr.w || 30, gr.d || 30, 0xffffff, gr.y || 0, { map: sm.map });
  } else {
    ground = floorPlane(gr.w || 30, gr.d || 30, C(gr.tone || 'floor:4', 'ground'), gr.y || 0);
  }
  scene.add(ground);
  if (gr.walkway) {
    // a walkway laid over a patterned ground would hide the pattern where the camera is looking, so it takes the same
    // repeat at its own size: the aisle is where the floor has to read, not the strip beside the shelves.
    const wm = gr.pattern
      ? mat(0xffffff, { map: patternTex(gr.pattern, C(gr.walkway.tone, 'walkway'), gr.pattern.tone ? C(gr.pattern.tone, 'walkway pattern') : seamTone(C(gr.walkway.tone, 'walkway')), gr.walkway.w, gr.walkway.d).tex })
      : mat(C(gr.walkway.tone, 'walkway'));
    const wk = plane(gr.walkway.w, gr.walkway.d, wm, [gr.walkway.at[0], (gr.y || 0) + 0.02, gr.walkway.at[1]], [-Math.PI / 2, 0, 0]);
    scene.add(wk);
  }
  // ---- walls: each one is a segment with a height, so it meets the floor the ground provides
  for (const w of desc.walls || []) {
    const [x0, z0] = w.from, [x1, z1] = w.to;
    const dx = x1 - x0, dz = z1 - z0, len = Math.hypot(dx, dz), rot = Math.atan2(dx, dz);
    const g = new THREE.Group();
    const wallMat = w.surface ? surfaceMat(C(w.tone, 'wall'), w.surface) : mat(C(w.tone, 'wall'));
    // A WALL IS THE ONE BOX THAT MUST KEEP ITS SIDES. It is rotated so its long axis runs along the wall's direction, which
    // means the face looking into the room is the box's SIDE, not its front - and flat elevation draws only the front and
    // the top. Without this the wall is built, placed, and never seen: measured on the wall fixture, changing every wall's
    // tone from a grey to a saturated green moved 0.0% of the frame after flat elevation and 72.7% before it, and the dark
    // field behind everything turned out to be the background clear colour. A wall is also the one box whose thickness
    // carries nothing, so a full box here costs nothing that flat elevation was protecting.
    g.add(box(w.thick || 0.2, w.h, len, wallMat, [0, 0, 0], { center: true, outline: 0.01, sides: true }));
    // a skirting: the line where the wall meets the floor is what makes it a room rather than a card
    g.add(box((w.thick || 0.2) + 0.03, 0.14, len, mat(C(w.skirt_tone || 'skirting:3', 'skirting')), [0, 0, 0], { center: true, outline: 0.006 }));
    g.position.set((x0 + x1) / 2, (gr.y || 0) + w.h / 2, (z0 + z1) / 2);
    g.rotation.y = rot;
    g.children[1].position.y = -w.h / 2 + 0.07;
    scene.add(g); count(g);
  }
  // ---- ceiling, if the description has one: a shop has a ceiling, and its panels are the light you can see
  if (desc.ceiling) {
    const c = desc.ceiling;
    const m = plane(c.w, c.d, mat(C(c.tone, 'ceiling')), [c.at ? c.at[0] : 0, c.y, c.at ? c.at[1] : 0], [Math.PI / 2, 0, 0]);
    scene.add(m);
  }
  // ---- furniture and props, each one a declared size at a declared place
  // A NAMED ITEM is how an action finds an object without coordinates: `object: "board"` resolves to the board the set
  // declared as name "board", so the author writes what the thing is and the engine puts the hand on it.
  const namedItems = {};
  for (const it of desc.items || []) {
    let g = buildItemGeom(it, C, { rand, fonts: opt.fonts });
    // a box item stands ON its at[] point; a cylinder or cone also declares its height, so its base sits there and it
    // rises from it. (A body at 0.36 with h 12.4 occupies 0.36..12.76, which is what a stacked rocket needs.)
    if (!g.userData.placed) {
      // a box item is built centred on its own origin (box() offsets itself by h/2, and this line then overwrites
      // that offset), so a slab has to be lifted by half its height to stand ON its at[] point, the way a cylinder
      // already is. Without it every slab was half underground: a table top hovered over a body buried to its waist.
      const baseY = (it.type === 'cyl' || it.type === 'cone' || it.type === 'slab') ? it.at[1] + it.h / 2 : it.at[1];
      g.position.set(it.at[0], (gr.y || 0) + baseY, it.at[2]);
      if (it.rot) g.rotation.y = it.rot;
      if (it.face) g.rotation.y = it.face;
    }
    scene.add(g); count(g);
    if (it.name) namedItems[it.name] = { g, it };
    // a form standing on the floor gets a soft contact pool at its foot: the key light's shadow answers "where is the
    // light" and can fall out of frame, the pool answers "what is this standing on". Flat things (a mat, a floor tile)
    // are skipped, and an item can opt out with "contact": false.
    // an item placed by from/to (a beam) or by its own points (a shape) has no at[], and a contact pool needs a place
    const onFloor = CONTACT && Array.isArray(it.at) && (it.at[1] ?? 0) <= 0.02 && (it.h ?? 0) > 0.15 && it.contact !== false;
    if (onFloor) {
      const fx = Math.max(it.w ?? (it.r ?? 0.2) * 2, it.d ?? (it.r ?? 0.2) * 2);
      scene.add(contactShadow(fx * 1.7, (it.d ?? (it.r ?? 0.2) * 2) * 1.7,
        { x: it.at[0], z: it.at[2], y: 0.006, opacity: it.contact_opacity ?? 0.5 }));
    }
  }
  // ---- lights: every one has a place, a colour and a direction, and a lamp you can see in frame
  const lightRefs = [];     // the practical lights, in declaration order, so atmosphere can flicker one by index
  for (const L of desc.lights || []) {
    meta.lights++;
    const col = C(L.tone, 'light');
    if (L.panel) {
      // the fitting itself: an emissive face you can see, plus the glow around it
      const p = plane(L.panel[0], L.panel[1], basic(col, { toneMapped: false }), [L.at[0], L.at[1], L.at[2]], L.panel_rot || [Math.PI / 2, 0, 0]);
      p.userData.noInk = true; scene.add(p);
      scene.add(glow(col, (L.panel[0] || 1) * 2.1, [L.at[0], L.at[1] - 0.05, L.at[2]], 0.55, 0.4));
    }
    // a light may be off frame: it still throws, and its glow says where it is without a fitting you cannot see
    if (L.glow) scene.add(glow(col, L.glow, [L.at[0], L.at[1], L.at[2]], L.glow_opacity ?? 0.5, 0.4));
    if (L.range) { const pl = pointLight(col, L.intensity ?? 2, L.range, L.at, L.decay ?? 1.5); scene.add(pl); lightRefs.push(pl); }
    if (L.direction) {
      const d = new THREE.DirectionalLight(col, L.intensity ?? 2);
      d.position.set(...L.at); if (L.direction === 'target') d.target.position.set(...(L.target || [0, 0, 0]));
      scene.add(d); if (L.target) scene.add(d.target); lightRefs.push(d);
    }
  }
  // ---- the room's base of light: the same rig the style layer uses everywhere, so a scene is lit like the film
    // THE HEMISPHERE FILL'S DEFAULT MATCHES WHAT THE SETS ACTUALLY DECLARE. It used to default to 1.55 while every set in
  // the repo wrote its own ambient of 0.17-0.25, so the default almost never ran - and would have run, at twice the
  // brightness of every other set with no explanation, the first time a set omitted the line. Measured on one shot:
  // ambient 1.55 gives mean 0.1368, 0.2 gives 0.0667, 0 gives 0.0593.
  scene.add(new THREE.HemisphereLight(0xd8e2f0, 0x6a5240, desc.ambient ?? 0.2));
  // where the key comes from. The default is front-left-above, which throws shadows away from camera and behind the
  // objects; a description can put it behind a shoulder with "key_at": [-3, 3.2, -2.2] so the shadows fall into frame.
  const K = desc.key_at || [-6, 5, 5];
  const key = new THREE.DirectionalLight(0xffd9a8, desc.key ?? 2.7); key.position.set(K[0], K[1], K[2]); scene.add(key);
  // ---- shadows: OFF unless the description asks for one.
  // THE REFERENCE HAS NO CAST SHADOWS AT ALL. Measured across its three frames: no figure, desk, crate or lamp throws
  // anything onto a floor or a wall. A cast shadow is also the single clearest "this is a 3D render" tell in a frame
  // that is otherwise drawn flat, because a shadow is a fact about light travelling through space and a drawn picture
  // does not have that. So the default is none, and a set that wants one says "shadow": {"on": true} and means it.
  if (SH.on === true) {
    key.castShadow = true;
    const ms = SH.mapSize ?? 2048;
    key.shadow.mapSize.set(ms, ms);
    const ext = SH.extent ?? 14;
    const sc = key.shadow.camera;
    sc.left = -ext; sc.right = ext; sc.top = ext; sc.bottom = -ext; sc.near = 0.5; sc.far = 70; sc.updateProjectionMatrix();
    if (desc.key_at) key.target.position.set(0, 0.6, 0); scene.add(key.target);
    // thin forms (a 6 cm table top, a sign board 4 cm thick) are where a naive bias either leaks light under the
    // edge or drops the shadow through the floor: a small negative bias with a normal offset is what holds them.
    key.shadow.bias = SH.bias ?? -0.0004;
    key.shadow.normalBias = SH.normalBias ?? 0.02;
    key.shadow.radius = SH.radius ?? 3;
  }
  const fill = new THREE.DirectionalLight(0x9fc0e8, desc.fill ?? 1.95); fill.position.set(7, 3, -5); scene.add(fill);
  const bounce = new THREE.DirectionalLight(0xffcf9e, desc.bounce ?? 0.55); bounce.position.set(2, -3, 5); scene.add(bounce);
  if (desc.fog) scene.fog = new THREE.Fog(C(desc.fog.tone, 'fog'), desc.fog.near, desc.fog.far);
  if (desc.background) scene.background = new THREE.Color(C(desc.background, 'background'));

  const cam = desc.camera || {};
  const camera = new THREE.PerspectiveCamera(cam.fov || 40, (opt.w || 1920) / (opt.h || 1080), 0.1, 200);
  camera.position.set(...(cam.pos || [0, 1.4, 5]));
  camera.lookAt(new THREE.Vector3(...(cam.look || [0, 1.2, 0])));
  if (cam.roll) camera.rotateZ(cam.roll);
  camera.updateMatrixWorld(true);
  // ---- figures last, because a figure faces the camera it is in
  const figures = [];
  const figureByName = {};
  (desc.figures || []).forEach((f, i) => {
    const card = buildFigure(f, C, camera, { ...opt, contact: CONTACT });
    const name = f.id || ('fig' + i);
    card.figName = name; card.spec = f;
    scene.add(card.group); figures.push(card); figureByName[name] = card;
  });
  // ---- MOTION. A description can animate itself: keys are snapshots of a figure's state, interpolated between, and
  // blink is periodic. Nothing here knows about a topic: any figure in any room can carry motion.
  const easeIO = (u) => u * u * (3 - 2 * u);
  const clamp01 = (u) => Math.max(0, Math.min(1, u));
  // ---- ACTIONS. A figure that only stands is a tableau. An action is a named thing done WITH AN OBJECT, spread across
  // the shot rather than snapped at the start, and it is authored in the same card space the rig draws in, so it needs
  // no projection and cannot drift off the body. `at` is where the object is: [x, y] in card pixels.
  const lerp2 = (a, b, u) => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u];
  // WHERE AN OBJECT IS, IN THE CARD SPACE THE RIG DRAWS IN. A hand is placed in card pixels, so an action that names an
  // object instead of coordinates needs the object's world position brought through the figure's own card. Without this
  // every action that omits `at` - which is every action in the rewritten film - reaches for a made-up point near the
  // body and the hand closes on nothing.
  const cardPx = (card, wp) => {
    card.group.updateMatrixWorld(true);
    const v = card.mesh.worldToLocal(new THREE.Vector3(wp[0], wp[1], wp[2]));
    const par = card.mesh.geometry.parameters, worldH = par.height, worldW = par.width;
    const off = worldH * (1500 / 1536 - 0.5);
    // A HAND CANNOT LEAVE THE CARD. The rig draws arms on the figure's own 1024-wide canvas, so anything further than
    // about half a card width from the figure's centre is out of reach and the arm would end at the canvas edge. The
    // point is clamped to the card so the arm always ends inside the drawing; an object beyond that is staged too far
    // away for a hand to touch, which is a framing problem, not a rig problem.
    const x = Math.max(60, Math.min(964, (v.x / worldW + 0.5) * 1024));
    const y = Math.max(240, Math.min(1440, 1536 * (1 - ((v.y - off) / worldH + 0.5))));
    return [x, y];
  };
  // the point on a named item a hand should go to: its own top face, not its origin
  const itemAnchor = (name) => {
    const N = namedItems[name]; if (!N) return null;
    const p = new THREE.Vector3(); N.g.getWorldPosition(p);
    return [p.x, p.y + (N.it.h ?? 0) * 0.55, p.z];
  };
  // ---- ACTIONS. A figure that only stands is a tableau. An action is a named thing done WITH AN OBJECT, spread across
  // a span of the shot rather than snapped at the start, authored in the same card space the rig draws in so it cannot
  // drift off the body. The published shape (docs/actions.md) is a list on the figure:
  //   "actions": [{ "do": "lift", "start": 3.2, "end": 5.6, "object": "mug", "at": [779,1215], "side": "R" }]
  const actionsOf = (spec) => spec.actions || (spec.action ? [spec.action] : []);
  const actionAt = (spec, t) => {
    for (const a of actionsOf(spec)) if (t >= (a.start ?? 0) && t <= (a.end ?? 0)) return { a, u: clamp01((t - (a.start ?? 0)) / Math.max(0.001, (a.end ?? 0) - (a.start ?? 0))) };
    return null;
  };
  const actionFor = (spec, a, u, geo) => {
    const { cx, shY, waist, legTop } = geo;
    const B = { w: typeof geo.B === 'number' ? geo.B : (geo.B && geo.B.w) || 430 };
    const shR = [cx + B.w * 0.36, shY], shL = [cx - B.w * 0.36, shY];
    const at = a.at || [cx + B.w * 0.75, waist - 40];
    const restR = [cx + B.w * 0.50, legTop + 40], restL = [cx - B.w * 0.50, legTop + 40];
    const k = a.do || a.kind, e = easeIO(clamp01(u)), obj = a.object || 'mug';
    // THE ELBOW SITS BETWEEN THE SHOULDER AND THE HAND. Every verb used to place its own elbow, and for a raised hand
    // most of them placed it low - at the sheet's bottom corner, at the chest, at the waist - which drew a short sleeve
    // hanging at the side and a long forearm going up: a limb with no shoulder. One rule for every verb: on the line
    // from the shoulder to the hand, a little past halfway, pushed out to the side so the upper arm reads as a limb.
    const elbowFor = (sh, h, out = 0.15, t = 0.46) => {
      const dx = h[0] - sh[0], dy = h[1] - sh[1];
      const side = dx === 0 ? 1 : Math.sign(dx);
      return [sh[0] + dx * t + side * B.w * out, sh[1] + dy * t - Math.abs(dy) * 0.04];
    };
    const out = { armR: null, armL: null, prop: null, propRot: 0, tilt: 0, browRaise: 0, sheet: null };
    if (k === 'reach' || k === 'lift' || k === 'place') {
      const grab = k === 'place' ? 1 - clamp01((u - 0.45) / 0.55) : clamp01((u - 0.30) / 0.25);
      const up = [cx + B.w * 0.34, shY + 40];                    // the carried pose: at the chest, clear of the surface
      const hand = k === 'lift' ? lerp2(at, up, clamp01((u - 0.45) / 0.40))
                 : k === 'place' ? lerp2(up, at, clamp01(u / 0.55))
                 : lerp2(restR, at, e);
      out.armR = { e: elbowFor(shR, hand), h: hand, hand: grab > 0.5 ? 'grip' : 'open' };
      out.armL = { e: [shL[0] - B.w * 0.22, (shY + restL[1]) / 2], h: restL, hand: 'open' };
      out.prop = grab > 0.5 ? obj : null;
      out.tilt = k === 'lift' ? (u < 0.55 ? 0.06 : -0.05) : k === 'place' ? (u < 0.55 ? -0.05 : 0.06) : 0.05;
      out.browRaise = k === 'lift' ? clamp01((u - 0.6) / 0.3) * 0.5 : 0;
    } else if (k === 'turn') {
      out.armR = { e: elbowFor(shR, [cx + B.w * 0.34, shY + 130]), h: [cx + B.w * 0.34, shY + 130], hand: 'grip' };
      out.prop = obj; out.propRot = (u - 0.5) * (a.turns ?? 1.0); out.tilt = 0.05; out.browRaise = 0.3;
    } else if (k === 'point') {
      const to = a.at || [cx + B.w * 1.0, shY + 40];
      const ph = lerp2(restR, to, e);
      out.armR = { e: elbowFor(shR, ph, 0.16), h: ph, hand: 'point' };
      out.tilt = -0.02;
    } else if (k === 'hand') {
      // the object leaves the giver's hand at the start of the span and is in the receiver's hand by the end: the giver
      // extends toward the receiver and releases at the midpoint, the receiver reaches and closes on it
      const dir = a.dir ?? 1;                                    // +1 the receiver is to the right of the giver
      const meet = [cx + dir * B.w * 0.95, shY + 110];
      const hold = u < 0.5;
      const hh = lerp2(restR, meet, hold ? clamp01(u / 0.5) : 1);
      out.armR = { e: elbowFor(shR, hh, 0.12), h: hh, hand: hold ? 'grip' : 'open' };
      out.prop = hold ? obj : null;
      out.tilt = 0.02; out.browRaise = 0.2;
    } else if (k === 'write') {
      // A MARK APPEARS ON THE SHEET. The sheet is drawn in card space, the hand holds the brush and travels along the
      // mark as it grows, so the action and the mark are the same motion.
      const w = (a.sheetW ?? 430), h = (a.sheetH ?? 290);
      const c = a.at || [cx + B.w * 0.55, waist - 60];
      // mark:"text" writes on the OBJECT'S OWN lettering, so there is no sheet in hand: the hand carries the brush and
      // the word appears on the board or the page the object already is.
      const onObject = a.mark === 'text';
      if (!onObject) out.sheet = { x: c[0], y: c[1], w, h, u, mark: a.mark || 'line', text: a.text, rot: a.rot || 0 };
      const tipX = c[0] - w * 0.36 + clamp01(u) * w * 0.72;
      const tipY = c[1] - h * 0.10 + h * 0.16 + Math.sin(clamp01(u) * 9) * h * 0.05;
      // the writing forearm rises from under the sheet: an elbow placed halfway up the chest puts the whole arm across
      // the paper, and a limb painted over the page it is writing on reads as a mistake rather than a hand
      // the elbow sits between the shoulder and the hand, below the page: an elbow outside the hand folds the arm into
      // a U that reads as a sleeve, not as a forearm reaching up to write
      out.armR = { e: elbowFor(shR, [tipX, tipY - 14], 0.18), h: [tipX, tipY - 14], hand: 'grip' };
      // the other hand holds the page up by its near edge - but only when there is a page. Writing on an object's own
      // lettering has no sheet to hold, and posing the second hand at the board's near edge made the arm cross the
      // figure's own chest as one straight diagonal. It stays in the resting pose, which has its own bend.
      if (!onObject) out.armL = { e: elbowFor(shL, [c[0] - w * 0.52, c[1] + h * 0.26], 0.18), h: [c[0] - w * 0.52, c[1] + h * 0.26], hand: 'grip' };
      out.prop = onObject ? 'brush' : (obj === 'sheet' ? 'brush' : obj);
      out.tilt = 0.07; out.browRaise = 0.15;
    }
    return out;
  };

  const stateAt = (card, t) => {
    const base = card.baseState, m = card.motion || {};
    const keys = (m.keys || []).slice().sort((a, b) => a.t - b.t);
    let st = { ...base };
    if (keys.length) {
      let cur = { ...base }, seq = [];
      for (const k of keys) { const { t: kt, ...rest } = k; cur = { ...cur, ...rest }; seq.push({ t: kt, s: cur }); }
      let i = 0; while (i + 1 < seq.length && seq[i + 1].t <= t) i++;
      const a = seq[i], b = seq[i + 1];
      const u = b ? clamp01((t - a.t) / Math.max(0.001, b.t - a.t)) : 1, e = easeIO(u);
      st = { ...a.s };
      for (const f of ['lean', 'tilt', 'browRaise', 'dx', 'dy', 'headTurn']) {
        if (typeof a.s[f] === 'number' && typeof (b && b.s[f]) === 'number') st[f] = a.s[f] + (b.s[f] - a.s[f]) * e;
      }
      if (Array.isArray(a.s.look) && b && Array.isArray(b.s.look)) st.look = [a.s.look[0] + (b.s.look[0] - a.s.look[0]) * e, a.s.look[1] + (b.s.look[1] - a.s.look[1]) * e];
      if (b && b.s.arm && u >= 1) { const A = card.armsFor(b.s.arm); st.armL = A.armL; st.armR = A.armR; }
    }
    // a blink phase that starts at zero blinks on the first frame of every shot, so every cut lands on a closed eye.
    // The phase is offset by half the interval unless the author asks for one: the eyes are open when the shot opens.
    if (m.blink) { const every = m.blink.every ?? 2.6, dur = m.blink.dur ?? 0.13, off = m.blink.offset ?? every * 0.5, ph = ((t + off) % every + every) % every; if (ph < dur) st.blink = true; }
    return st;
  };

  // ---- SECONDARY MOTION: a flickering practical, and dust hanging in its light. Both are cheap and both are what
  // makes a locked-off shot feel photographed rather than posed.
  const ATM = desc.atmosphere || {};
  const flick = [];
  if (ATM.flicker) {
    const f = ATM.flicker, idx = f.light ?? 0, lights = desc.lights || [];
    const L = lightRefs[idx];
    if (L) flick.push({ light: L, base: L.intensity, amount: f.amount ?? 0.18, rate: f.rate ?? 6.5 });
  }
  const dust = [];
  if (ATM.dust) {
    const D = ATM.dust, n = D.count ?? 40, size = D.size ?? 0.02;
    const box = D.box || [-2.2, 0.2, -3.4, 2.2, 2.2, -1.0];
    const col = D.tone ? C(D.tone, 'dust') : 0xfff2d0;
    for (let i = 0; i < n; i++) {
      const sp = glow(col, size * (0.6 + rand() * 0.9), [box[0] + rand() * (box[3] - box[0]), box[1] + rand() * (box[4] - box[1]), box[2] + rand() * (box[5] - box[2])], 0.35 + rand() * 0.35, 0.6);
      sp.userData.rise = (D.rise ?? 0.045) * (0.5 + rand());
      sp.userData.sway = 0.2 + rand() * 0.5;
      sp.userData.box = box; sp.userData.y0 = sp.position.y;
      scene.add(sp); dust.push(sp);
    }
  }
  let lastT = 0;
  const update = ({ t = 0, frame = 0, visemes = null, line = null } = {}) => {
    const dt = Math.max(0, t - lastT); lastT = t;
    for (const card of figures) {
      if (!card.motion && !card.baseState) continue;
      const st = stateAt(card, t);
      const spec = card.spec || {};
      // an action runs across its own span, not at the start of the shot
      const hit = actionAt(spec, t);
      if (hit) {
        // B is the rig's body box: actionFor reads B.w, so the geometry has to be handed over in the same shape the
        // rig uses. Passing the bare width made every action's elbow come out NaN, which drew an arm with no upper
        // half - the hand and the mug were on the canvas and invisible behind the body.
        const geo = { cx: 512, B: { w: card.baseState.bodyW || 430 }, shY: card.baseState.shY || 900, waist: card.baseState.waist || 1150, legTop: card.baseState.legTop || 1300 };
        // an action may name an object instead of a place; the hand then goes to where that object actually is
        let spec2 = hit.a;
        if (!Array.isArray(hit.a.at) && hit.a.object) {
          const anchor = itemAnchor(hit.a.object);
          if (anchor) spec2 = { ...hit.a, at: cardPx(card, anchor) };
          else if (hit.a.mark === 'text' || hit.a.object) {
            // a named object that is not in the set is a description error, not something to guess at
            if (!card.spec._warnedObjects) card.spec._warnedObjects = new Set();
            if (!card.spec._warnedObjects.has(hit.a.object)) {
              card.spec._warnedObjects.add(hit.a.object);
              console.warn(`[actions] figure ${card.figName} acts on "${hit.a.object}", which this set does not declare as a named item; the hand falls back to the body. Name the item in the set or give the action an "at".`);
            }
          }
        }

        const act = actionFor(spec, spec2, hit.u, geo);
        if (act) {
          // the prop belongs ON THE ARM, because that is where the rig reads it: fullArm() looks at A.prop to decide
          // whether to draw the held object under the fingers. A prop parked on the state instead was accepted by every
          // check and drawn nowhere, so a lift was a hand closing on air.
          if (act.armR) st.armR = { ...act.armR, prop: act.prop || null, propRot: act.propRot || 0 };
          if (act.armL) st.armL = act.armL;
          st.prop = act.prop;
          if (act.sheet) st.sheet = act.sheet; else delete st.sheet;
          st.tilt = (st.tilt || 0) + act.tilt;
          st.browRaise = Math.max(st.browRaise || 0, act.browRaise);
        }
        // walk: the figure moves to a world position over the span
        if ((hit.a.do || hit.a.kind) === 'walk' && Array.isArray(hit.a.at)) {
          const p0 = spec.at || [0, 0, 0], p1 = hit.a.at, u = easeIO(hit.u);
          card.group.position.set(p0[0] + (p1[0] - p0[0]) * u, p0[1] + ((p1[1] ?? p0[1]) - p0[1]) * u, p0[2] + (p1[2] - p0[2]) * u);
          st.walk = hit.u * 4 * Math.PI;
        }
      } else { delete st.sheet; }
      // mark:"text" is a state of the OBJECT, not of the action being live: before its span the object's lettering is
      // blank, during the span it appears letter by letter, after it the object keeps its word. Driving it only while
      // the action was live left the board already written before the figure reached it.
      for (const a of actionsOf(spec)) {
        if (a.mark !== 'text' || !a.object) continue;
        const N = namedItems[a.object];
        if (!N || !N.g.userData.reveal) continue;
        const s0 = a.start ?? 0, s1 = a.end ?? s0;
        const uu = clamp01((t - s0) / Math.max(0.001, s1 - s0));

        N.g.userData.reveal(uu);
      }
      // LIP SYNC: the mouth follows the word track the film already has, per frame, with the jaw under it
      // THE LINE THAT IS LIVE, NOT THE SPEAKER. visemes.json is keyed by line id, because one figure can speak eight
      // lines in a film and a speaker-keyed track lip-syncs one of them and leaves the other seven flat. The speaker key
      // is still read as a fallback so a project made before this change keeps its mouth.
      const vTrack = visemes && (visemes[line] || visemes[card.baseState.mouths] || visemes[card.figName]);
      if (spec.talks && vTrack) {
        const v = vTrack;
        const i = frame - (v.f0 || 0);
        const shape = i >= 0 && i < v.shapes.length ? v.shapes[i] : 'X';
        st.mouth = shape;
        st.mouthScale = shape === 'X' ? 1 : 1.05;
        // the jaw follows the mouth: an open vowel drops the head a couple of pixels and lifts it back on a close
        const open = shape === 'X' ? 0 : 1;
        st.bob = (st.bob || 0) + open * 2;
      }
      card.set(st, card.tint);
    }
    for (const F of flick) F.light.intensity = F.base * (1 + F.amount * (Math.sin(t * F.rate * 6.2832) * 0.6 + Math.sin(t * F.rate * 2.37 + 1.7) * 0.4));
    for (const sp of dust) {
      sp.position.y += sp.userData.rise * dt;
      sp.position.x += Math.sin(t * sp.userData.sway * 6.2832) * 0.0015;
      const b = sp.userData.box;
      if (sp.position.y > b[4]) { sp.position.y = b[1]; }
    }
  };

  meta.palette_roles = [...new Set([...JSON.stringify(desc).matchAll(/"([a-z_]+):?\d*"/g)].map((m) => m[1]))].sort();
  meta.figures = figures.length;
  // the named items by their group, so a facing or an action can be resolved to something in the world
  const namedGroups = {};
  for (const [k, v] of Object.entries(namedItems)) namedGroups[k] = v.g;
  return { scene, camera, meta, figures, update, named: namedGroups };
}
