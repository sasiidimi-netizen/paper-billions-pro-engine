// METAPHOR TEMPLATES. Five topic-agnostic ways to draw a quantity, a queue, a split or a connection.
// Every template is a function of its parameters only: nothing here knows a topic, a brand or a script.
// A film that wants one names the set in its own project folder and passes the numbers it wants drawn.
//
//   makeTankFlow(cfg)          a tank filling or draining          { level, tint, inflow, drain, label }
//   makePaperStackTower(cfg)   a tower of paper stacking up        { sheets, tint, wobble, label }
//   makeClubDoorBlacklist(cfg) a roped door and a list of names    { names, admitted, tint, label }
//   makeTornPaperSplit(cfg)    one sheet torn in two, pulling apart { gap, tilt, tint, label }
//   makeCableTrace(cfg)        one cable traced through a bundle   { cables, traced, tint, sag, label }
//
// Each returns { scene, cards, update(st), anchors }. A label is drawn only when the film passes one, and a
// label is a whole word the film declared, never a fragment of a sentence.
import * as THREE from 'three';
import { mat, basic, box, cyl, plane, canvasTex, glow, pointLight } from '../toon.js';
import { rng } from '../util.js';
import { INKC, FONT, paint, placeCast, fitSize } from './common.js';

const WALL = (seed) => canvasTex(512, 512, (g, w, h) => {
  paint(g, w, h, '#2a2b33', { top: '#33343d', bottom: '#1e1f26', seed, strokes: 8 });
}, { repeat: [4, 2] });

// a small painted plate: the only way a template shows a word
function plate(text, o = {}) {
  const t = canvasTex(512, 128, (g, w, h) => {
    g.fillStyle = o.bg || '#e8e2d2'; g.fillRect(0, 0, w, h);
    g.strokeStyle = INKC; g.lineWidth = 6; g.strokeRect(3, 3, w - 6, h - 6);
    g.fillStyle = INKC; g.textAlign = 'center'; g.textBaseline = 'middle';
    const size = fitSize(g, text, 64, w - 40);
    g.font = `${size}px ${FONT}`;
    g.fillText(text, w / 2, h / 2 + 2);
  });
  return t;
}

// the floor: painted boards, light enough that a floor reads as a floor and not as void
const FLOOR = (seed) => canvasTex(512, 512, (g, w, h) => {
  paint(g, w, h, '#453d34', { top: '#4e453b', bottom: '#372f28', seed, strokes: 6 });
  g.strokeStyle = 'rgba(28,22,18,0.5)'; g.lineWidth = 3;
  for (let i = 0; i < 8; i++) { const y = (i + 0.5) * (h / 8); g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
}, { repeat: [3, 3] });

// a soft pool of light on the floor, so the light source and the room agree with each other
const POOL = () => canvasTex(256, 256, (g, w, h) => {
  const rad = g.createRadialGradient(w / 2, h / 2, 10, w / 2, h / 2, w / 2);
  rad.addColorStop(0, 'rgba(255,226,170,0.55)'); rad.addColorStop(0.55, 'rgba(255,210,150,0.18)'); rad.addColorStop(1, 'rgba(255,200,140,0)');
  g.fillStyle = rad; g.fillRect(0, 0, w, h);
});

// A room every template stands in: floor, wall with a skirting, one practical light with its glow and its
// pool, and a few motes drifting in the air. Without this a template reads as a model on a shelf.
function room(scene, seed = 3, o = {}) {
  const w = o.width ?? 20;
  scene.add(plane(w, 11, basic(0xffffff, { map: WALL(seed).tex }), [0, 3.0, -4.6]));
  scene.add(plane(w, 16, basic(0xffffff, { map: FLOOR(seed + 1).tex }), [0, 0, -1], [-Math.PI / 2, 0, 0]));
  scene.add(box(w, 0.22, 0.1, basic(0x24262c), [0, 0.11, -4.5], { outline: 0.006 }));   // skirting
  scene.add(box(w, 0.12, 0.12, basic(0x1d1f24), [0, 3.05, -4.5], { outline: 0.006 }));  // picture rail
  // the practical: a wall lamp on the right, its pool on the floor, its glow in the air
  const lx = o.lampX ?? 2.6, ly = o.lampY ?? 2.4;
  scene.add(box(0.1, 0.16, 0.12, basic(0x2b2f36), [lx, ly, -4.42], { outline: 0.006 }));
  scene.add(cyl(0.22, 0.34, 0.26, basic(0xf3e6c4, { transparent: true, opacity: 0.9 }), [lx, ly - 0.24, -4.3], { outline: 0.008 }));
  scene.add(glow(0xffd9a0, 0.9, [lx, ly - 0.2, -4.28], 0.7));
  scene.add(plane(6.4, 6.4, new THREE.MeshBasicMaterial({ map: POOL().tex, transparent: true, depthWrite: false, toneMapped: false }), [lx - 0.6, 0.012, -1.6], [-Math.PI / 2, 0, 0]));
  scene.add(pointLight(0xffe0b0, 7, 14, [lx, ly, -2.0]));
  scene.add(pointLight(0x9fb4d8, 2.2, 12, [-3.0, 2.6, 1.4]));   // cool fill from the camera side
  // motes: the air is not empty
  const R = rng(seed * 7 + 3), motes = [];
  for (let i = 0; i < 26; i++) {
    const m = new THREE.Mesh(new THREE.CircleGeometry(0.012 + R() * 0.014, 6),
      new THREE.MeshBasicMaterial({ color: 0xffe6c0, transparent: true, opacity: 0.18 + R() * 0.22, depthWrite: false, toneMapped: false }));
    m.position.set((R() - 0.5) * 7, 0.4 + R() * 2.6, -3.6 + R() * 4.2);
    scene.add(m);
    motes.push({ m, ph: R() * 6.28, sp: 0.06 + R() * 0.1 });
  }
  scene.userData.motes = motes;
  return motes;
}

// drift the air and the lamp's shimmer; every template calls this from its own update
export function ambientDrift(scene, t) {
  const motes = scene.userData.motes || [];
  for (const p of motes) {
    p.m.position.y += Math.sin(t * 0.5 + p.ph) * p.sp * 0.01;
    p.m.position.x += Math.cos(t * 0.33 + p.ph) * p.sp * 0.008;
    p.m.material.opacity = 0.14 + 0.16 * (0.5 + 0.5 * Math.sin(t * 0.8 + p.ph));
  }
}

// ------------------------------------------------------------------ TankFlow
export function makeTankFlow(cfg = {}, ctx) {
  const P = { level: 0.55, tint: 0x4a90c8, inflow: true, drain: false, label: '', ...cfg };
  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x1b1c22, 0.028);
  room(scene, 11);
  const tx = 0, tw = 2.4, th = 3.0, td = 1.5;
  // the tank: a glass box with an ink frame, standing on the floor
  scene.add(box(tw, th, td, basic(0x9fc4d8, { transparent: true, opacity: 0.13 }), [tx, 0, 0], { outline: 0.02 }));
  for (const y of [0, th]) scene.add(box(tw + 0.06, 0.06, td + 0.06, basic(0x2b2f36), [tx, y, 0], { outline: 0.01 }));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    scene.add(box(0.06, th, 0.06, basic(0x2b2f36), [tx + sx * tw / 2, 0, sz * td / 2], { outline: 0.008 }));
  }
  // the liquid: its top is the level, so the number the film passes is the number you see
  const liquid = box(tw - 0.08, 1, td - 0.08, basic(P.tint, { transparent: true, opacity: 0.9 }), [tx, 0.02, 0], { outline: 0.012 });
  scene.add(liquid);
  const surf = box(tw - 0.06, 0.03, td - 0.06, basic(0xffffff, { transparent: true, opacity: 0.5 }), [tx, 0, 0], { outline: 0.004 });
  scene.add(surf);
  // inflow pipe over the top, drain tap at the bottom right
  scene.add(cyl(0.11, 0.11, 1.5, basic(0x7d848f), [tx - tw / 2 - 0.55, th + 0.35, 0], { rot: [0, 0, Math.PI / 2], outline: 0.012 }));
  scene.add(cyl(0.13, 0.13, 0.5, basic(0x6d747f), [tx - tw / 2 - 0.02, th + 0.1, 0], { outline: 0.012 }));
  const stream = cyl(0.05, 0.05, 0.9, basic(P.tint, { transparent: true, opacity: 0.75 }), [tx - tw / 2 + 0.1, th - 0.1, 0], { outline: 0.006 });
  scene.add(stream);
  const tap = cyl(0.07, 0.07, 0.55, basic(0x8a8f99), [tx + tw / 2 + 0.2, 0.55, 0], { rot: [0, 0, Math.PI / 2], outline: 0.01 });
  scene.add(tap);
  // bubbles: a fixed handful, rising on a loop
  const bub = [];
  for (let i = 0; i < 14; i++) {
    const R = rng(50 + i);
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.045 + R() * 0.04, 8, 8), basic(0xffffff, { transparent: true, opacity: 0.45 }));
    scene.add(m); bub.push({ m, x: (R() - 0.5) * (tw - 0.4), z: (R() - 0.5) * (td - 0.4), ph: R() });
  }
  if (P.label) {
    const t = plate(P.label);
    scene.add(plane(1.5, 0.38, basic(0xffffff, { map: t.tex }), [0, th + 0.75, -0.2]));
  }
  const cards = placeCast(scene, ctx, P.cast || {});
  for (const c of Object.values(cards)) c.role = 'fg';   // foreground: full rig with legs and its own contact shadow
  function update(st) {
    const t = st.t || 0;
    ambientDrift(scene, t);
    const lv = Math.max(0.02, Math.min(1, P.level));
    const h = (th - 0.1) * lv;
    liquid.scale.y = h; liquid.position.y = 0.02;
    surf.scale.y = 1; surf.position.y = 0.02 + h;
    stream.visible = !!P.inflow;
    for (const b of bub) {
      const k = (t * 0.22 + b.ph) % 1;
      b.m.position.set(b.x, 0.05 + k * h, b.z);
      b.m.visible = k * h < h - 0.05 && P.level > 0.04;
    }
    for (const c of cards.list || []) c.update && c.update(st);
  }
  return { scene, cards, update, anchors: { tankTop: [0, th + 0.1, 0], tankFace: [0, th * 0.55, td / 2] } };
}

// ------------------------------------------------------- PaperStackTower
export function makePaperStackTower(cfg = {}, ctx) {
  const P = { sheets: 16, tint: 0xe6dfcc, wobble: 0.012, label: '', ...cfg };
  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x1b1c22, 0.028);
  room(scene, 21);
  // a desk to stack on: top, four legs, a modesty panel, two drawers with handles. A tower standing on
  // nothing reads as a mistake; a tower on a table with two legs reads as a model on a shelf.
  const TABLE = 0.82;
  scene.add(box(3.0, 0.08, 1.6, basic(0x6b4a33), [0, TABLE - 0.04, 0], { outline: 0.014 }));
  scene.add(box(2.94, 0.03, 1.54, basic(0x7d5a3f), [0, TABLE - 0.085, 0], { outline: 0.008 }));
  for (const sx of [-1.4, 1.4]) for (const sz of [-0.7, 0.7]) scene.add(box(0.11, 0.74, 0.11, basic(0x4f3625), [sx, 0, sz], { outline: 0.01 }));
  scene.add(box(2.8, 0.5, 0.06, basic(0x5c4030), [0, 0.44, -0.68], { outline: 0.01 }));      // modesty panel
  for (const dx of [-0.75, 0.75]) {                                                          // drawers
    scene.add(box(1.2, 0.26, 0.06, basic(0x5c4030), [dx, 0.6, 0.72], { outline: 0.008 }));
    scene.add(box(0.34, 0.045, 0.05, basic(0xb8a888), [dx, 0.6, 0.76], { outline: 0.005 }));
  }
  scene.add(cyl(0.09, 0.11, 0.14, basic(0x8a8f99), [-1.05, TABLE + 0.07, 0.42], { outline: 0.008 }));  // a mug on the desk
  scene.add(box(0.34, 0.05, 0.26, basic(0xd8cfb8), [1.12, TABLE + 0.025, 0.3], { outline: 0.006 }));   // a pad of paper
  scene.add(plane(0.5, 0.5, basic(0xffffff, { map: POOL().tex }), [-0.6, TABLE + 0.002, 0.1], [-Math.PI / 2, 0, 0]));
  // printed page: ruled lines of unequal length, a heading rule and a paragraph block, so a sheet reads as a
  // page of print at a glance. Lines only - the module writes no word of its own.
  const pageTex = (seed) => canvasTex(512, 384, (g, w, h) => {
    const R = rng(seed);
    g.fillStyle = '#efe8d6'; g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(30,26,20,0.8)'; g.lineWidth = 7; g.lineCap = 'round';
    g.fillStyle = 'rgba(40,36,30,0.75)'; g.fillRect(52, 34, 190, 13);
    for (let i = 0; i < 17; i++) {
      const y = 78 + i * 17.5;
      const full = i % 6 === 5 ? 0.55 + R() * 0.2 : 0.9 + R() * 0.1;
      g.beginPath(); g.moveTo(52, y); g.lineTo(52 + (w - 104) * full, y); g.stroke();
    }
  });
  const sheets = [];
  const R = rng(7);
  for (let i = 0; i < P.sheets; i++) {
    const m = box(1.35, 0.075, 0.95, basic(P.tint), [0, 0, 0], { outline: 0.012 });
    scene.add(m);
    const pg = plane(1.28, 0.88, basic(0xffffff, { map: pageTex(11 + i).tex }), [0, 0.039, 0], [-Math.PI / 2, 0, 0]);
    m.add(pg);
    sheets.push({ m, pg, rot: (R() - 0.5) * P.wobble * 3, dx: (R() - 0.5) * 0.16, dz: (R() - 0.5) * 0.12, ph: R() * 6.28 });
  }
  if (P.label) {
    const t = plate(P.label);
    scene.add(plane(1.6, 0.4, basic(0xffffff, { map: t.tex }), [0, TABLE + 0.03, 1.4], [-Math.PI / 2, 0, 0]));
  }
  const cards = placeCast(scene, ctx, P.cast || {});
  for (const c of Object.values(cards)) c.role = 'fg';   // foreground: full rig with legs and its own contact shadow
  function update(st) {
    const t = st.t || 0;
    ambientDrift(scene, t);
    const shown = Math.max(1, Math.min(sheets.length, Math.round(P.sheets * Math.min(1, (st.progress ?? 1)))));
    sheets.forEach((s, i) => {
      s.m.visible = i < shown;
      s.m.position.set(s.dx, TABLE + i * 0.075, s.dz || 0);
      s.m.rotation.y = s.rot + Math.sin(t * 0.7 + s.ph) * 0.004;
      if (s.pg) s.pg.rotation.z = s.m.rotation.y;
    });
    for (const c of cards.list || []) c.update && c.update(st);
  }
  return { scene, cards, update, anchors: { stackTop: [0, TABLE + P.sheets * 0.075, 0] } };
}

// ----------------------------------------------------- ClubDoorBlacklist
export function makeClubDoorBlacklist(cfg = {}, ctx) {
  const P = { names: [], admitted: 0, tint: 0x8a2f3a, label: '', ...cfg };
  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x1b1c22, 0.028);
  room(scene, 33);
  // the door: a tall panel with a lit sign over it and a velvet rope across the step
  scene.add(box(1.8, 2.9, 0.16, basic(P.tint), [0, 0, -1.2], { outline: 0.02 }));
  // casing round the opening: two jambs and a head, in a darker timber
  for (const sx of [-1, 1]) scene.add(box(0.16, 3.06, 0.24, basic(0x4a3a2c), [sx * 0.98, 0, -1.2], { outline: 0.012 }));
  scene.add(box(2.12, 0.18, 0.26, basic(0x4a3a2c), [0, 3.03, -1.2], { outline: 0.012 }));
  scene.add(box(1.9, 0.1, 0.26, basic(0x2a2d34), [0, 2.9, -1.2], { outline: 0.01 }));   // threshold head
  // hinges on the left, so the door plainly opens one way
  for (const hy of [0.55, 1.45, 2.35]) scene.add(box(0.1, 0.22, 0.08, basic(0x8c929c), [-0.92, hy, -1.1], { outline: 0.006 }));
  // The plate over the door carries the film's own word or nothing at all. A template never invents text:
  // a made-up word on a sign is a dummy label, and one of those in a film costs the whole film.
  if (P.label) {
    const sign = canvasTex(512, 160, (g, w, h) => {
      g.fillStyle = '#1b1d24'; g.fillRect(0, 0, w, h);
      g.strokeStyle = '#d8c98a'; g.lineWidth = 8; g.strokeRect(6, 6, w - 12, h - 12);
      g.fillStyle = '#e8dfb8'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.font = `${fitSize(g, P.label, 74, w - 60)}px ${FONT}`;
      g.fillText(P.label, w / 2, h / 2);
    });
    scene.add(plane(1.5, 0.47, basic(0xffffff, { map: sign.tex }), [0, 2.55, -1.11]));
  }
  for (const s of [-1, 1]) scene.add(cyl(0.06, 0.06, 0.9, basic(0xc8a34a), [s * 0.95, 0.9, -0.7], { outline: 0.01 }));
  const rope = box(1.9, 0.05, 0.05, basic(0x7a1f2a), [0, 1.3, -0.7], { outline: 0.008 });
  scene.add(rope);
  // shut, said in shape: a lever handle at the meeting edge, a heavy chain across the middle, a padlock on it
  scene.add(box(0.09, 0.09, 0.06, basic(0x8c929c), [0.74, 1.42, -1.1], { outline: 0.006 }));
  const lever = box(0.34, 0.07, 0.07, basic(0xa8aeb8), [0.56, 1.42, -1.06], { outline: 0.006 });
  scene.add(lever);
  const chain = new THREE.Group(); scene.add(chain);
  const links = 13;
  for (let i = 0; i < links; i++) {
    const f = i / (links - 1), x = -0.86 + f * 1.7;
    const y = 1.52 - Math.sin(f * Math.PI) * 0.1;
    const lk = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.028, 8, 12), basic(0x9aa0aa));
    lk.position.set(x, y, -1.02);
    lk.rotation.y = i % 2 ? Math.PI / 2 : 0;
    lk.rotation.z = i % 2 ? 0.4 : -0.4;
    chain.add(lk);
  }
  const lock = new THREE.Group(); lock.position.set(0.18, 1.46, -0.99); scene.add(lock);
  lock.add(box(0.26, 0.3, 0.12, basic(0xc8a34a), [0, -0.15, 0], { outline: 0.01 }));
  const shackle = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.024, 8, 16, Math.PI), basic(0x8c929c));
  lock.add(shackle);
  lock.add(box(0.03, 0.07, 0.03, basic(0x2b2f36), [0, -0.15, 0.065], { outline: 0.003 }));
  // the list: a clipboard the door keeps, one line per name, struck through when refused
  const listTex = canvasTex(320, 420, null);
  const drawList = () => listTex.draw((g, w, h) => {
    g.fillStyle = '#efe9da'; g.fillRect(0, 0, w, h);
    g.strokeStyle = INKC; g.lineWidth = 8; g.strokeRect(4, 4, w - 8, h - 8);
    g.fillStyle = INKC; g.font = `26px ${FONT}`; g.textAlign = 'left'; g.textBaseline = 'middle';
    // with no names passed the list still reads as a list: abstract name bars of unequal width, no letters
    const rowsN = P.names.length ? P.names.slice(0, 8) : [0, 1, 2, 3, 4, 5, 6].map(() => '');
    rowsN.forEach((n, i) => {
      const y = 56 + i * 44;
      if (n) {
        g.fillStyle = INKC; g.fillText(String(n), 26, y);
        if (i < P.admitted) { g.strokeStyle = '#8c1f1f'; g.lineWidth = 7; g.beginPath(); g.moveTo(20, y); g.lineTo(20 + g.measureText(String(n)).width + 10, y); g.stroke(); }
      } else {
        const bw = [150, 104, 176, 122, 88, 160, 132][i % 7];
        g.fillStyle = INKC; g.fillRect(26, y - 10, bw, 20);
        if (i < P.admitted) { g.strokeStyle = '#8c1f1f'; g.lineWidth = 7; g.beginPath(); g.moveTo(20, y); g.lineTo(20 + bw + 10, y); g.stroke(); }
      }
    });
  });
  drawList();
  scene.add(plane(0.6, 0.78, basic(0xffffff, { map: listTex.tex }), [-1.45, 1.5, -0.9]));
  if (P.label) {
    const t = plate(P.label);
    scene.add(plane(1.4, 0.35, basic(0xffffff, { map: t.tex }), [1.35, 2.2, -0.9]));
  }
  const cards = placeCast(scene, ctx, P.cast || {});
  for (const c of Object.values(cards)) c.role = 'fg';   // foreground: full rig with legs and its own contact shadow
  function update(st) {
    const t = st.t || 0;
    ambientDrift(scene, t);
    rope.position.y = 1.3 + Math.sin(t * 1.2) * 0.01;
    for (const c of cards.list || []) c.update && c.update(st);
  }
  return { scene, cards, update, anchors: { listFace: [-1.45, 1.5, -0.85], doorTop: [0, 2.95, -1.2] } };
}

// --------------------------------------------------------- TornPaperSplit
export function makeTornPaperSplit(cfg = {}, ctx) {
  const P = { gap: 0.35, tilt: 0.06, tint: 0xe9e2d0, label: '', ...cfg };
  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x14151b, 0.05);
  room(scene, 44);
  // One sheet, torn down the middle. The tear is the geometry: each half's inner edge is a jagged line of
  // real points, with a pale fibre strip laid along it, and the two halves sit at different angles, so the eye
  // reads one sheet pulled apart rather than two sheets that happen to be near each other.
  const halfW = 1.15, halfH = 2.3;
  const tearPts = (side, seed) => {
    const R = rng(seed);
    const pts = [];
    const n = 26;
    for (let i = 0; i <= n; i++) {
      const y = -halfH / 2 + (halfH * i) / n;
      const j = (R() - 0.5) * 0.075;          // the ragged edge, in metres
      pts.push(new THREE.Vector2(j, y));
    }
    return pts;
  };
  const build = (side, seed, x, rot) => {
    const g = new THREE.Group();
    const inner = tearPts(side, seed);
    const shape = new THREE.Shape();
    const x0 = side < 0 ? -halfW : 0, x1 = side < 0 ? 0 : halfW;
    shape.moveTo(x0, -halfH / 2);
    shape.lineTo(x0, halfH / 2);
    if (side < 0) { for (let i = inner.length - 1; i >= 0; i--) shape.lineTo(inner[i].x, inner[i].y); }
    else { for (let i = 0; i < inner.length; i++) shape.lineTo(inner[i].x, inner[i].y); }
    shape.lineTo(x1, halfH / 2);
    shape.lineTo(x1, -halfH / 2);
    shape.closePath();
    const tex = canvasTex(512, 1024, (gg, w, h) => {
      gg.fillStyle = '#' + P.tint.toString(16).padStart(6, '0'); gg.fillRect(0, 0, w, h);
      gg.strokeStyle = 'rgba(40,36,30,0.55)'; gg.lineWidth = 3;
      for (let y = 90; y < h - 60; y += 34) {           // ruled lines that read as writing at a glance
        gg.beginPath(); gg.moveTo(56, y); gg.lineTo(w - 56, y); gg.stroke();
      }
    });
    const geo = new THREE.ShapeGeometry(shape);
    // ShapeGeometry carries world-space UVs, so the paper texture is mapped across the half explicitly
    const uv = geo.attributes.uv, pos = geo.attributes.position;
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(i, (pos.getX(i) - x0) / (x1 - x0), (pos.getY(i) + halfH / 2) / halfH);
    }
    const mesh = new THREE.Mesh(geo, basic(0xffffff, { map: tex.tex }));
    mesh.position.z = 0.001;
    g.add(mesh);
    // the ink edge and the fibre: a pale ragged strip along the tear
    const fib = new THREE.Shape();
    const off = 0.02 * (side < 0 ? -1 : 1);
    fib.moveTo(inner[0].x, inner[0].y);
    for (let i = 1; i < inner.length; i++) fib.lineTo(inner[i].x + off, inner[i].y);
    for (let i = inner.length - 1; i >= 0; i--) fib.lineTo(inner[i].x, inner[i].y);
    fib.closePath();
    g.add(new THREE.Mesh(new THREE.ShapeGeometry(fib), basic(0xfffaf0)));
    g.position.set(x, 1.55, -0.6);
    g.rotation.z = rot;
    scene.add(g);
    return g;
  };
  const left = build(-1, 91, -0.55, P.tilt);
  const right = build(1, 137, 0.55, -P.tilt * 0.55);
  if (P.label) {
    const t = plate(P.label);
    scene.add(plane(1.5, 0.38, basic(0xffffff, { map: t.tex }), [0, 3.15, -0.6]));
  }
  const cards = placeCast(scene, ctx, P.cast || {});
  for (const c of Object.values(cards)) c.role = 'fg';   // foreground: full rig with legs and its own contact shadow
  function update(st) {
    const t = st.t || 0;
    ambientDrift(scene, t);
    const g2 = P.gap * (0.6 + 0.4 * Math.sin(t * 0.8));
    left.position.x = -0.55 - g2 / 2; right.position.x = 0.55 + g2 / 2;
    left.rotation.z = P.tilt + Math.sin(t * 0.5) * 0.004;
    right.rotation.z = -P.tilt * 0.55 - Math.sin(t * 0.5 + 1) * 0.004;
    for (const c of cards.list || []) c.update && c.update(st);
  }
  return { scene, cards, update, anchors: { tearCentre: [0, 1.55, -0.6] } };
}

// --------------------------------------------------------------- CableTrace
export function makeCableTrace(cfg = {}, ctx) {
  const P = { cables: 9, traced: 3, tint: 0xffd24a, sag: 0.35, label: '', ...cfg };
  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x1b1c22, 0.028);
  room(scene, 55);
  // a patch panel on the left, a machine on the right, and a bundle of cables between them
  // a steel backboard on the wall: the cables run along a surface, and each end is something they enter
  scene.add(box(5.6, 2.4, 0.08, basic(0x3b414c), [0, 1.35, -1.16], { outline: 0.014 }));
  // the top of the frame is not dead: light spilling up the wall behind the run, and the machine's own shadow
  // a cold wash of light up the wall: the room is cold and the traced run is the only warm thing in frame,
  // so the wall's light must not compete with it for warmth
  const wash = canvasTex(256, 256, (g, w, h) => {
    const gr = g.createRadialGradient(w * 0.5, h * 0.62, 8, w * 0.5, h * 0.62, w * 0.52);
    gr.addColorStop(0, 'rgba(126,150,180,0.55)'); gr.addColorStop(0.55, 'rgba(96,116,146,0.26)'); gr.addColorStop(1, 'rgba(70,86,110,0)');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
  });
  scene.add(plane(6.2, 4.2, new THREE.MeshBasicMaterial({ map: wash.tex, transparent: true, depthWrite: false, toneMapped: false }), [0.2, 2.5, -1.11]));
  const shad = canvasTex(256, 256, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, w, 0);
    gr.addColorStop(0, 'rgba(8,8,10,0.55)'); gr.addColorStop(1, 'rgba(8,8,10,0)');
    g.fillStyle = gr; g.beginPath(); g.moveTo(0, 0); g.lineTo(w * 0.8, 0); g.lineTo(w * 0.45, h); g.lineTo(0, h); g.closePath(); g.fill();
  });
  scene.add(plane(2.6, 2.6, new THREE.MeshBasicMaterial({ map: shad.tex, transparent: true, depthWrite: false, toneMapped: false }), [1.1, 1.5, -1.1]));
  scene.add(box(4.9, 0.1, 0.1, basic(0x4a5058), [0, 2.36, -1.09], { outline: 0.008 }));   // a conduit across the wall
  for (const x of [-1.6, 0.4, 2.2]) scene.add(box(0.12, 0.16, 0.06, basic(0x6a7078), [x, 2.36, -1.06], { outline: 0.005 }));
  for (const [x, y] of [[-2.6, 2.5], [2.6, 2.5], [-2.6, 0.2], [2.6, 0.2]]) scene.add(box(0.1, 0.1, 0.14, basic(0x6a7078), [x, y, -1.1], { outline: 0.006 }));
  // the tray the run lies in, with rungs, and a drop of cable to each end
  scene.add(box(4.9, 0.05, 0.34, basic(0x565d68), [0, 0.62, -0.92], { outline: 0.008 }));
  for (const sx of [-2.45, 2.45]) scene.add(box(0.05, 0.16, 0.34, basic(0x565d68), [sx, 0.7, -0.92], { outline: 0.006 }));
  for (let i = 0; i < 14; i++) scene.add(box(0.05, 0.04, 0.3, basic(0x454b55), [-2.3 + i * 0.36, 0.66, -0.92], { outline: 0.003 }));
  scene.add(box(0.34, 2.1, 1.5, basic(0x2b303a), [-2.35, 1.05, -0.95], { outline: 0.014 }));   // the panel
  scene.add(box(1.15, 1.75, 0.95, basic(0x30353f), [2.35, 0.875, -0.95], { outline: 0.016 }));  // the machine
  // entries big enough to read at 720p: a gland plate on the machine, a gland box on the panel, each with
  // cable stubs going in, so the run starts inside one box and ends inside the other
  scene.add(box(0.95, 0.62, 0.1, basic(0x1f232a), [2.35, 1.28, -0.42], { outline: 0.012 }));
  for (let i = 0; i < 6; i++) scene.add(cyl(0.062, 0.062, 0.08, basic(0x0e1014), [2.02 + (i % 3) * 0.32, 1.4 - Math.floor(i / 3) * 0.24, -0.38], { outline: 0.005 }));
  scene.add(box(0.9, 1.05, 0.05, basic(0x262b33), [2.35, 0.52, -0.45], { outline: 0.01 }));
  scene.add(box(0.1, 0.34, 0.04, basic(0x8c929c), [2.75, 0.72, -0.42], { outline: 0.005 }));
  scene.add(box(0.34, 0.9, 0.1, basic(0x1f232a), [-2.35, 1.55, -1.14], { outline: 0.012 }));
  for (let i = 0; i < 6; i++) scene.add(cyl(0.055, 0.055, 0.09, basic(0x0e1014), [-2.35, 1.85 - i * 0.12, -1.08], { outline: 0.005 }));
  const cables = [];
  let dot = null, dotCurve = null;
  // the untraced bundle stays near-neutral: greys and two cold blues. The traced run is the only warm thing in
  // the frame, so the eye goes where the narration goes and the room stops looking like a toy.
  const cols = [0x4a5058, 0x3c434c, 0x596270, 0x333941, 0x6a7280, 0x44506a];
  for (let i = 0; i < P.cables; i++) {
    const isTraced = i === P.traced;
    const y0 = 1.34 - i * 0.07 + (isTraced ? 0.16 : 0), y1 = 1.0 - i * 0.045 + (isTraced ? 0.14 : 0);
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-2.5, y0, -1.0),
      new THREE.Vector3(-1.0, y0 - P.sag, -0.78),
      new THREE.Vector3(0.6, y1 - P.sag * 0.6, -0.86),
      new THREE.Vector3(2.45, y1, -1.0),
    ]);
    const geo = new THREE.TubeGeometry(curve, 48, isTraced ? 0.075 : 0.032, 8, false);
    let m;
    if (isTraced) {
      // colour ramp along the run: deep blue where it leaves the panel, gold where it lands
      const uvA = geo.attributes.uv, posA = geo.attributes.position, colA = [];
      const c0 = new THREE.Color(0x2b6fd0), c1 = new THREE.Color(P.tint), c2 = new THREE.Color(0xffffff);
      const tmp = new THREE.Color();
      for (let k = 0; k < uvA.count; k++) {
        const f = uvA.getX(k);
        if (f < 0.5) tmp.copy(c0).lerp(c1, f * 2); else tmp.copy(c1).lerp(c2, (f - 0.5) * 0.55);
        colA.push(tmp.r, tmp.g, tmp.b);
      }
      geo.setAttribute('color', new THREE.Float32BufferAttribute(colA, 3));
      m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }));
    } else {
      m = new THREE.Mesh(geo, basic(cols[i % cols.length]));
    }
    scene.add(m);
    if (isTraced) {
      scene.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 48, 0.115, 8, false),
        basic(P.tint, { transparent: true, opacity: 0.22 })));
      scene.add(glow(P.tint, 1.1, [0.2, 1.1, -0.6], 0.35));
      // the dot that travels the run the film is talking about
      dot = new THREE.Mesh(new THREE.SphereGeometry(0.085, 14, 12), new THREE.MeshBasicMaterial({ color: 0xfff3c4, toneMapped: false }));
      scene.add(dot);
      scene.add(glow(0xfff3c4, 0.9, [0, 0, 0], 0.3));
    }
    cables.push({ m, isTraced, curve });
  }
  if (P.label) {
    const t = plate(P.label);
    scene.add(plane(1.5, 0.38, basic(0xffffff, { map: t.tex }), [0, 2.5, -0.6]));
  }
  const cards = placeCast(scene, ctx, P.cast || {});
  for (const c of Object.values(cards)) c.role = 'fg';   // foreground: full rig with legs and its own contact shadow
  function update(st) {
    const t = st.t || 0;
    ambientDrift(scene, t);
    if (dot) {
      const traced = cables.find((c) => c.isTraced);
      const f = (st.progress ?? 1) >= 1 ? ((t * 0.34) % 1) : Math.min(1, (st.progress ?? 0) * 1.4);
      const p3 = traced.curve.getPointAt(Math.max(0.001, Math.min(0.999, f)));
      dot.position.copy(p3);
      dot.scale.setScalar(1 + 0.15 * Math.sin(t * 9));
    }
    for (const c of cards.list || []) c.update && c.update(st);
  }
  return { scene, cards, update, anchors: { panel: [-2.35, 1.9, -0.95], machine: [2.35, 1.6, -0.95] } };
}

export const METAPHOR_SETS = {
  metaphor_tankflow: makeTankFlow,
  metaphor_papertower: makePaperStackTower,
  metaphor_clubdoor: makeClubDoorBlacklist,
  metaphor_tornsplit: makeTornPaperSplit,
  metaphor_cabletrace: makeCableTrace,
};
