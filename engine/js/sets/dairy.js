// THE DAIRY / VILLAGE FAMILY: six dressed exterior sets for a film about milk, farmers and a cooperative.
//   village_road     a Gujarat village at dawn: huts, palms, a temple spire, a dirt road, milk cans, a spill,
//                    a bullock cart with spoked wheels
//   collection       a village collection point: a tin-roofed shed, a beam scale, cans in a row, sacks, a table
//   dairy            the Anand dairy: silos, a pipe run, a plant block with lit windows, a smoking chimney
//   bombay           Bombay across the water at dusk: an arch on the sea wall, deco blocks, steamers, gulls
//   village_morning  a village morning: a stone well, buffaloes, huts, mist
//   milk_train       the milk run: a steam locomotive, wagons loaded with cans, a platform lamp
//
// Every set is built the same way, because it is the way that reads at 1080p: one painted backdrop plane carries
// the sky and the big structures (huts, skyline, plant, loco town), and a few real 3D objects sit in front of it
// for parallax and depth. No set places a character, so nothing here can put dot or gus in a boardroom.
// Same contract as pro.js: make(cfg, ctx) -> { scene, cards, update(st), setFg, fgGroups }.
import * as THREE from 'three';
import { mat, basic, box, cyl, plane, canvasTex, glow, pointLight } from '../toon.js';
import { rng, clamp } from '../util.js';
import { placeCast } from './common.js';

export const FG_DAIRY = {
  village_road: ['villageFgRoad'],
  collection: ['collFgScale'],
  dairy: ['dairyFgPipe'],
  bombay: ['bombayFgWater'],
  village_morning: ['villageFgWell'],
  milk_train: ['trainFgRail'],
};

function fgSet(scene, names) {
  const groups = {};
  for (const n of names) { const g = new THREE.Group(); g.visible = false; scene.add(g); groups[n] = g; }
  return { groups, set(list) { for (const [k, g] of Object.entries(groups)) g.visible = (list || []).includes(k); } };
}

// camera every set answers: eye 1.6, looking level at 1.5, fov 46. At z=-8 that frames 21 x 12 units.
export const DAIRY_CAM = [[0.0, 1.60, 6.0], [0.0, 1.50, -10.0], 46];
const BACKDROP_Z = -8;
const HORIZON = 0.55;                      // the painted horizon sits at 55% of the backdrop's height


// Ambient motion every set gets: the painted backdrop drifts a hair against the 3D props, dust crosses the
// light, and the key lamp breathes. It costs a few dozen vertices and it is the difference between a held
// shot and a still frame.
function ambient(scene, opts = {}) {
  const bd = scene.children.find((c) => c.isMesh && Math.abs(c.position.z - BACKDROP_Z) < 0.01);
  const lamp = scene.children.find((c) => c.isPointLight);
  const R = rng(77), parts = [];
  for (let i = 0; i < (opts.dust ?? 16); i++) {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(0.05 + R() * 0.07, 0.05 + R() * 0.07),
      new THREE.MeshBasicMaterial({ color: 0xffe6b8, transparent: true, opacity: 0.10 + R() * 0.16, depthWrite: false }));
    m.position.set(-9 + R() * 18, 0.4 + R() * 4.2, -7.2 + R() * 4.6);
    scene.add(m);
    parts.push({ m, sp: 0.05 + R() * 0.11, ph: R() * 6.28 });
  }
  const baseY = bd ? bd.position.y : 0;
  return (st = {}) => {
    const T = st.T ?? 0;
    if (bd) {
      bd.position.x = Math.sin(T * 0.12) * (opts.drift ?? 0.22);
      bd.position.y = baseY + Math.sin(T * 0.09 + 1.0) * 0.045;
    }
    for (const p of parts) {
      p.m.position.y += p.sp * 0.016;
      p.m.position.x += Math.sin(T * 0.7 + p.ph) * 0.002;
      if (p.m.position.y > 4.8) p.m.position.y = 0.35;
    }
    if (lamp) lamp.intensity = (opts.lamp ?? lamp.intensity) * (1 + Math.sin(T * 1.7) * 0.06);
  };
}

function backdrop(scene, draw, w = 32, h = 18) {
  // sized to overfill the widest and highest preset (eye raised 1.0, fov 51) so no preset ever shows the edge of the
  // painting; the horizon is placed on the camera's eye height so it stays level with the 3D ground
  const ct = canvasTex(2048, 1152, draw);
  const m = basic(0xffffff, { map: ct.tex });
  m.fog = false;
  const p = plane(w, h, m, [0, (HORIZON - 0.5) * h, BACKDROP_Z]);   // painted horizon on y=0, the 3D ground line
  scene.add(p);
  return ct;
}
function skyWash(g, w, h, stops, horizonY) {
  const gr = g.createLinearGradient(0, 0, 0, horizonY);
  stops.forEach(([t, c]) => gr.addColorStop(t, c));
  g.fillStyle = gr; g.fillRect(0, 0, w, horizonY);
  g.fillStyle = stops[stops.length - 1][1];
  g.fillRect(0, horizonY - 2, w, h - horizonY + 2);
}
function sunDisc(g, x, y, r, core = '#fff0c8', halo = 'rgba(255,190,120,0.55)') {
  const rg = g.createRadialGradient(x, y, 0, x, y, r * 3.4);
  rg.addColorStop(0, halo); rg.addColorStop(1, 'rgba(255,190,120,0)');
  g.fillStyle = rg; g.fillRect(x - r * 3.4, y - r * 3.4, r * 6.8, r * 6.8);
  g.fillStyle = core; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
}
function hut(g, x, baseY, s, seed) {
  const R = rng(seed), w = 260 * s, h = 190 * s;
  g.fillStyle = '#7a5a3c'; g.fillRect(x - w / 2, baseY - h, w, h);
  g.strokeStyle = '#2a1d12'; g.lineWidth = 5 * s; g.strokeRect(x - w / 2, baseY - h, w, h);
  g.fillStyle = '#3d2a19'; g.beginPath();
  g.moveTo(x - w * 0.62, baseY - h * 0.92); g.lineTo(x, baseY - h * 1.72); g.lineTo(x + w * 0.62, baseY - h * 0.92);
  g.closePath(); g.fill(); g.stroke();
  g.fillStyle = '#241812'; g.fillRect(x - w * 0.13, baseY - h * 0.5, w * 0.26, h * 0.5);
  for (let i = 0; i < 22; i++) { g.fillStyle = 'rgba(58,38,22,0.22)'; g.fillRect(x - w / 2 + R() * w, baseY - h + R() * h, 4 + R() * 12, 3 + R() * 5); }
}
function palm(g, x, baseY, s, seed) {
  const R = rng(seed);
  g.strokeStyle = '#4a3a26'; g.lineWidth = 16 * s; g.lineCap = 'round';
  g.beginPath(); g.moveTo(x, baseY); g.quadraticCurveTo(x + 18 * s, baseY - 150 * s, x + 8 * s, baseY - 300 * s); g.stroke();
  for (let i = 0; i < 9; i++) {
    const a = -Math.PI / 2 + (i - 4) * 0.36 + R() * 0.08, L = (150 + R() * 60) * s;
    g.strokeStyle = '#2f4a2a'; g.lineWidth = 13 * s;
    g.beginPath(); g.moveTo(x + 8 * s, baseY - 300 * s);
    g.quadraticCurveTo(x + 8 * s + Math.cos(a) * L * 0.6, baseY - 300 * s + Math.sin(a) * L * 0.6,
                       x + 8 * s + Math.cos(a) * L, baseY - 300 * s + Math.sin(a) * L);
    g.stroke();
  }
}
function bird(g, x, y, s, col = '#1b1a1e') {
  g.strokeStyle = col; g.lineWidth = 4 * s; g.lineCap = 'round';
  g.beginPath(); g.moveTo(x - 12 * s, y); g.quadraticCurveTo(x - 5 * s, y - 9 * s, x, y);
  g.quadraticCurveTo(x + 5 * s, y - 9 * s, x + 12 * s, y); g.stroke();
}
function groundPlane(scene, col, toZ = -9) {
  scene.add(plane(60, 60, mat(col), [0, 0, -8], [-Math.PI / 2, 0, 0]));
}
function milkCan(scene, x, z, s = 1, col = 0xd7dde4, y = 0) {
  // a can: body, shoulder, neck, lid, two handles. box/cyl anchor on the BOTTOM, so every y below is a base.
  const g = new THREE.Group();
  g.add(cyl(0.34 * s, 0.38 * s, 0.62 * s, col, [0, 0, 0], { outline: 0.012 * s }));
  g.add(cyl(0.22 * s, 0.34 * s, 0.16 * s, col, [0, 0.62 * s, 0], { outline: 0.010 * s }));
  g.add(cyl(0.19 * s, 0.19 * s, 0.15 * s, col, [0, 0.78 * s, 0], { outline: 0.010 * s }));
  g.add(cyl(0.23 * s, 0.23 * s, 0.05 * s, 0x9aa2ab, [0, 0.93 * s, 0], { outline: 0.008 * s }));
  for (const sx of [-1, 1]) g.add(box(0.05 * s, 0.26 * s, 0.05 * s, 0x9aa2ab, [sx * 0.34 * s, 0.44 * s, 0], { outline: 0.006 * s }));
  g.position.set(x, y, z);
  scene.add(g);
  return g;
}

// a horizontal run (a pipe, a boiler, a wheel axle): cyl() is always upright, so the group is turned over
function hcyl(rt, rb, len, col, pos, o = {}) {
  const g = new THREE.Group();
  g.add(cyl(rt, rb, len, col, [0, -len / 2, 0], o));   // centred on the group origin
  g.rotation.z = Math.PI / 2;
  g.position.set(pos[0], pos[1], pos[2]);
  return g;
}
// a horizontal run along Z (a boiler, a wagon axle)
function hcylZ(rt, rb, len, col, pos, o = {}) {
  const g = new THREE.Group();
  g.add(cyl(rt, rb, len, col, [0, -len / 2, 0], o));
  g.rotation.x = Math.PI / 2;
  g.position.set(pos[0], pos[1], pos[2]);
  return g;
}
// a wheel with its axle along X, so the rim faces the camera when the vehicle runs along Z
function wheelDisc(r, thick, col, pos, o = {}) {
  const g = new THREE.Group();
  g.add(cyl(r, r, thick, col, [0, -thick / 2, 0], o));
  g.rotation.z = Math.PI / 2;
  g.position.set(pos[0], pos[1], pos[2]);
  return g;
}
function wheelTex() {
  return canvasTex(256, 256, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    const cx = w / 2, cy = h / 2, R = w * 0.46;
    g.strokeStyle = '#2a1d12'; g.lineWidth = 15;
    g.beginPath(); g.arc(cx, cy, R, 0, Math.PI * 2); g.stroke();
    g.beginPath(); g.arc(cx, cy, R * 0.30, 0, Math.PI * 2); g.stroke();
    g.lineWidth = 11;
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      g.beginPath(); g.moveTo(cx + Math.cos(a) * R * 0.12, cy + Math.sin(a) * R * 0.12);
      g.lineTo(cx + Math.cos(a) * R * 0.94, cy + Math.sin(a) * R * 0.94); g.stroke();
    }
    g.fillStyle = '#3a2a1c'; g.beginPath(); g.arc(cx, cy, R * 0.14, 0, Math.PI * 2); g.fill();
  });
}

// ---------------------------------------------------------------- village road
export function makeVillageRoad(cfg = {}, ctx = {}) {
  const scene = new THREE.Scene();
  const cards = placeCast(scene, ctx, cfg.cast ?? {});
  const amb = ambient(scene);
  scene.fog = new THREE.FogExp2(0x2b2a30, 0.006);
  backdrop(scene, (g, w, h) => {
    const hz = h * HORIZON;
    skyWash(g, w, h, [[0, '#1a2140'], [0.45, '#6b4a60'], [0.78, '#c9764a'], [1, '#f0b478']], hz);
    sunDisc(g, w * 0.30, hz - 60, 78);
    // far hills
    g.fillStyle = '#3b3340';
    g.beginPath(); g.moveTo(0, hz); g.lineTo(w * 0.18, hz - 110); g.lineTo(w * 0.34, hz);
    g.lineTo(w * 0.62, hz - 90); g.lineTo(w * 0.86, hz); g.closePath(); g.fill();
    // the village
    hut(g, w * 0.14, hz + 8, 0.85, 3); hut(g, w * 0.30, hz + 4, 1.0, 8);
    hut(g, w * 0.66, hz + 6, 0.9, 12); hut(g, w * 0.84, hz + 10, 1.15, 17);
    palm(g, w * 0.05, hz + 6, 0.9, 21); palm(g, w * 0.46, hz + 2, 1.05, 22); palm(g, w * 0.93, hz + 8, 0.85, 23);
    // temple spire between the huts
    g.fillStyle = '#5f4a38'; g.fillRect(w * 0.50, hz - 210, w * 0.035, 210);
    g.beginPath(); g.moveTo(w * 0.5175, hz - 300); g.lineTo(w * 0.535, hz - 200); g.lineTo(w * 0.50, hz - 200); g.closePath(); g.fill();
    g.fillStyle = '#e8b45a'; g.fillRect(w * 0.508, hz - 250, w * 0.014, 34);
    // earth
    g.fillStyle = '#5b4a33'; g.fillRect(0, hz, w, h - hz);
    const R = rng(9);
    for (let i = 0; i < 400; i++) { g.fillStyle = `rgba(${110 + R() * 50 | 0},${92 + R() * 40 | 0},66,0.35)`; g.fillRect(R() * w, hz + R() * (h - hz), 4 + R() * 10, 3 + R() * 5); }
    for (let i = 0; i < 6; i++) bird(g, w * (0.24 + i * 0.03), hz - 330 + (i % 2) * 26, 1.1);
  });
  groundPlane(scene, 0x4a3f2e);
  // the road: a dirt track running from the camera to the huts
  const roadT = canvasTex(512, 512, (g, w, h) => {
    g.fillStyle = '#6f5c42'; g.fillRect(0, 0, w, h);
    const R = rng(5);
    g.strokeStyle = 'rgba(60,48,34,0.5)'; g.lineWidth = 16;
    for (const x of [w * 0.28, w * 0.70]) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x + 6, h); g.stroke(); }
    for (let i = 0; i < 260; i++) { g.fillStyle = `rgba(${130 + R() * 60 | 0},${110 + R() * 40 | 0},74,0.32)`; g.fillRect(R() * w, R() * h, 3 + R() * 6, 2 + R() * 4); }
  }, { repeat: [2, 8] });
  scene.add(plane(9, 40, mat(0xffffff, { map: roadT.tex }), [0, 0.01, -12], [-Math.PI / 2, 0, 0]));
  // the cart, seen from the side: bed, two spoked wheels, shafts, yoke
  const cart = new THREE.Group();
  const wt = wheelTex();
  cart.add(box(3.4, 0.26, 1.5, 0x6b4a2a, [0, 1.15, 0], { outline: 0.02 }));
  cart.add(box(3.4, 0.55, 0.12, 0x7d5834, [0, 1.5, -0.72], { outline: 0.02 }));
  cart.add(box(3.4, 0.55, 0.12, 0x7d5834, [0, 1.5, 0.72], { outline: 0.02 }));
  for (const z of [-0.62, 0.62]) {
    const wm = basic(0xffffff, { map: wt.tex, transparent: true });
    const wp = plane(1.5, 1.5, wm, [-1.0, 0.75, z]);
    cart.add(wp);
  }
  cart.add(box(2.0, 0.14, 0.14, 0x6b4a2a, [2.6, 0.95, -0.3], { outline: 0.015 }));
  cart.add(box(2.0, 0.14, 0.14, 0x6b4a2a, [2.6, 0.95, 0.3], { outline: 0.015 }));
  cart.add(box(0.18, 0.18, 1.9, 0x4a3520, [3.5, 0.95, 0], { outline: 0.015 }));
  cart.position.set(-2.4, 0, -5.0);
  cart.rotation.y = -0.22;
  scene.add(cart);
  milkCan(scene, 1.1, -2.6, 1.0); milkCan(scene, 2.0, -3.2, 0.92); milkCan(scene, 0.4, -3.6, 0.86);
  milkCan(scene, -3.6, -6.4, 0.9); milkCan(scene, 3.0, -5.6, 0.8);
  // the spill: a white pool with a wet edge
  const spillT = canvasTex(512, 256, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.fillStyle = 'rgba(248,245,238,0.96)';
    g.beginPath(); g.ellipse(w * 0.44, h * 0.55, w * 0.40, h * 0.32, 0.1, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.ellipse(w * 0.76, h * 0.42, w * 0.15, h * 0.15, -0.3, 0, Math.PI * 2); g.fill();
    g.fillStyle = 'rgba(206,200,188,0.9)';
    g.beginPath(); g.ellipse(w * 0.38, h * 0.60, w * 0.15, h * 0.10, 0.2, 0, Math.PI * 2); g.fill();
  });
  const spill = plane(4.0, 2.0, basic(0xffffff, { map: spillT.tex, transparent: true }), [1.0, 0.02, -1.6], [-Math.PI / 2, 0, 0.12]);
  scene.add(spill);
  scene.add(new THREE.HemisphereLight(0xffd9b0, 0x2a2418, 1.35));
  scene.add(new THREE.DirectionalLight(0xffd0a0, 1.5).translateX(-8).translateY(9).translateZ(6));
  scene.add(pointLight(0xffb070, 26, 20, [-1.5, 1.8, -3.0]));
  const F = fgSet(scene, FG_DAIRY.village_road);
  { const g = F.groups.villageFgRoad; g.add(cyl(0.16, 0.20, 0.46, 0xb9a98a, [-3.0, 0, 1.9], { outline: 0.02 })); }
  return { scene, setFg: F.set, fgGroups: Object.keys(F.groups), cards, update(st) { amb(st); } };
}

// ---------------------------------------------------------------- collection point
export function makeCollection(cfg = {}, ctx = {}) {
  const scene = new THREE.Scene();
  const cards = placeCast(scene, ctx, cfg.cast ?? {});
  const amb = ambient(scene);
  backdrop(scene, (g, w, h) => {
    const hz = h * HORIZON;
    skyWash(g, w, h, [[0, '#141d38'], [0.5, '#3f4f63'], [0.8, '#9c8a68'], [1, '#dcbb84']], hz);
    g.fillStyle = '#33302c'; g.beginPath();
    g.moveTo(0, hz); g.lineTo(w * 0.2, hz - 80); g.lineTo(w * 0.42, hz); g.lineTo(w * 0.72, hz - 60); g.lineTo(w, hz); g.closePath(); g.fill();
    hut(g, w * 0.12, hz + 6, 0.8, 31); hut(g, w * 0.86, hz + 8, 0.9, 32);
    palm(g, w * 0.24, hz + 4, 0.8, 33);
    g.fillStyle = '#5b4a33'; g.fillRect(0, hz, w, h - hz);
    const R = rng(4);
    for (let i = 0; i < 300; i++) { g.fillStyle = `rgba(${110 + R() * 50 | 0},${92 + R() * 40 | 0},66,0.3)`; g.fillRect(R() * w, hz + R() * (h - hz), 4 + R() * 10, 3 + R() * 5); }
  });
  groundPlane(scene, 0x4a4232);
  // the shed: four posts and a tin roof over the cans
  for (const [x, z] of [[-3.6, -7.0], [3.6, -7.0], [-3.6, -4.4], [3.6, -4.4]]) {
    scene.add(cyl(0.11, 0.13, 2.7, 0x6a5238, [x, 0, z], { outline: 0.02 }));
  }
  const roof = box(8.2, 0.16, 3.4, 0x8d7350, [0, 2.72, -5.7], { outline: 0.03 });
  roof.rotation.x = 0.05; scene.add(roof);
  scene.add(box(8.2, 0.10, 0.3, 0x6f5a3e, [0, 2.66, -7.3], { outline: 0.02 }));
  // beam scale: post, beam, two pans
  const scaleG = new THREE.Group();
  scaleG.add(cyl(0.12, 0.15, 3.0, 0x4a4a52, [0, 0, 0], { outline: 0.02 }));
  scaleG.add(box(3.6, 0.11, 0.11, 0x5a5a62, [0, 3.0, 0], { outline: 0.015 }));
  for (const sx of [-1, 1]) {
    scaleG.add(cyl(0.02, 0.02, 0.8, 0x3a3a42, [sx * 1.6, 2.2, 0], { outline: 0.006 }));
    scaleG.add(cyl(0.46, 0.40, 0.14, 0x8a7a5a, [sx * 1.6, 2.06, 0], { outline: 0.012 }));
  }
  scaleG.add(box(0.34, 0.26, 0.26, 0x2e2e36, [1.0, 3.0, 0], { outline: 0.01 }));
  scaleG.position.set(0.2, 0, -5.0);
  scene.add(scaleG);
  for (let i = 0; i < 5; i++) milkCan(scene, -3.0 + i * 1.0, -3.2 + (i % 2) * 0.45, 0.85 - (i % 2) * 0.05);
  for (let i = 0; i < 3; i++) scene.add(box(0.9, 0.55, 0.6, 0x9a8a63, [3.4 - i * 0.15, 0, -2.8 - i * 0.7], { outline: 0.015 }));
  // a ledger table with a hanging lamp
  scene.add(box(2.2, 0.12, 1.1, 0x6b4a2a, [-3.6, 1.10, -3.8], { outline: 0.02 }));
  for (const [x, z] of [[-4.5, -3.4], [-2.7, -4.2]]) scene.add(box(0.10, 1.10, 0.10, 0x5a3f24, [x, 0, z], { outline: 0.012 }));
  scene.add(box(0.55, 0.05, 0.40, 0xece4d2, [-3.6, 1.19, -3.8], { outline: 0.008 }));
  scene.add(cyl(0.014, 0.014, 1.2, 0x2a2a30, [-3.6, 1.9, -3.8], { outline: 0.004 }));
  scene.add(glow(0xffcf8a, 1.5, [-3.6, 2.1, -3.8], 0.9));
  scene.add(pointLight(0xffb469, 22, 12, [-3.6, 2.0, -3.6]));
  scene.add(new THREE.HemisphereLight(0xc9d6e8, 0x2a2418, 1.05));
  scene.add(new THREE.DirectionalLight(0xffd8b0, 1.15).translateX(4).translateY(6).translateZ(5));
  const F = fgSet(scene, FG_DAIRY.collection);
  { const g = F.groups.collFgScale; g.add(box(0.55, 0.30, 0.34, 0x9a8a63, [-3.2, 0, 1.9], { outline: 0.02 })); }
  return {
    scene, setFg: F.set, fgGroups: Object.keys(F.groups), cards,
    update(st) { amb(st); scaleG.rotation.z = Math.sin(st.T * 1.6) * 0.010; },
  };
}

// ---------------------------------------------------------------- the dairy
export function makeDairy(cfg = {}, ctx = {}) {
  const scene = new THREE.Scene();
  const cards = placeCast(scene, ctx, cfg.cast ?? {});
  const amb = ambient(scene);
  backdrop(scene, (g, w, h) => {
    const hz = h * HORIZON;
    skyWash(g, w, h, [[0, '#101a33'], [0.55, '#2b3c58'], [0.85, '#6d6a70'], [1, '#b9a58a']], hz);
    // plant block with lit windows
    const R = rng(31);
    const px = w * 0.06, py = hz - 340, pw = w * 0.62, ph = 340;
    g.fillStyle = '#6d7078'; g.fillRect(px, py, pw, ph);
    g.strokeStyle = '#2b2b30'; g.lineWidth = 6; g.strokeRect(px, py, pw, ph);
    for (let y = py + 26; y < py + ph - 30; y += 62) for (let x = px + 26; x < px + pw - 40; x += 64) {
      g.fillStyle = R() < 0.7 ? '#ffd89a' : '#3a4250'; g.fillRect(x, y, 40, 38);
      g.strokeStyle = 'rgba(30,30,36,0.75)'; g.lineWidth = 3; g.strokeRect(x, y, 40, 38);
    }
    g.fillStyle = '#4a4d55'; g.fillRect(px - 10, py - 18, pw + 20, 18);
    // a second, lower block and the chimney with its plume
    g.fillStyle = '#5f626a'; g.fillRect(w * 0.70, hz - 200, w * 0.28, 200);
    for (let y = hz - 180; y < hz - 24; y += 54) for (let x = w * 0.72; x < w * 0.95; x += 58) {
      g.fillStyle = R() < 0.6 ? '#ffd89a' : '#333b48'; g.fillRect(x, y, 34, 30);
    }
    g.fillStyle = '#8a5040'; g.fillRect(w * 0.845, hz - 700, 58, 700);
    g.fillStyle = '#5a3a30'; g.fillRect(w * 0.835, hz - 716, 78, 22);
    const sg = g.createLinearGradient(0, hz - 720, 0, hz - 1152);
    sg.addColorStop(0, 'rgba(215,215,220,0.55)'); sg.addColorStop(1, 'rgba(215,215,220,0)');
    g.fillStyle = sg; g.beginPath();
    g.moveTo(w * 0.845, hz - 716); g.lineTo(w * 0.80, hz - 1152); g.lineTo(w * 0.92, hz - 1152); g.lineTo(w * 0.885, hz - 716); g.closePath(); g.fill();
    g.fillStyle = '#3d3f45'; g.fillRect(0, hz, w, h - hz);
  });
  groundPlane(scene, 0x3d3d42);
  // two steel silos with domed tops and a pipe run between them
  for (const [x, sc] of [[-4.6, 0.72], [-1.6, 0.58]]) {
    scene.add(cyl(1.5 * sc, 1.5 * sc, 4.6 * sc, 0xb9c0c8, [x, 0, -7.4], { outline: 0.05 }));
    const dome = new THREE.Mesh(new THREE.SphereGeometry(1.5 * sc, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), mat(0xcdd4dc));
    dome.position.set(x, 4.6 * sc, -7.4); scene.add(dome);
    for (let i = 0; i < 3; i++) scene.add(cyl(1.52 * sc, 1.52 * sc, 0.06, 0x8f979f, [x, 1.1 * sc + i * 1.2 * sc, -7.4], { outline: 0.02 }));
  }
  scene.add(hcyl(0.10, 0.10, 2.6, 0x8f979f, [-3.1, 2.9, -7.4], { outline: 0.02 }));
  scene.add(cyl(0.10, 0.10, 3.0, 0x8f979f, [-3.1, 0, -7.4], { outline: 0.02 }));
  // conveyor with cans going in
  const belt = box(7.0, 0.14, 0.9, 0x4a4d55, [0.8, 0.95, -5.2], { outline: 0.02 });
  belt.rotation.z = 0.04; scene.add(belt);
  for (let i = 0; i < 5; i++) milkCan(scene, -1.8 + i * 1.2, -5.2, 0.5, 0xd7dde4, 1.02);
  scene.add(new THREE.HemisphereLight(0xbccbe0, 0x2a2a2a, 1.1));
  scene.add(new THREE.DirectionalLight(0xffe0b8, 1.2).translateX(-6).translateY(8).translateZ(7));
  scene.add(pointLight(0xffc078, 12, 16, [-5.0, 3.4, -6.0]));
  scene.add(pointLight(0x9fd0ff, 16, 18, [3.0, 2.6, -5]));
  const F = fgSet(scene, FG_DAIRY.dairy);
  { const g = F.groups.dairyFgPipe; g.add(hcyl(0.07, 0.07, 1.5, 0x9aa2ab, [3.4, 0.16, 1.9], { outline: 0.015 })); }
  return { scene, setFg: F.set, fgGroups: Object.keys(F.groups), cards, update(st) { amb(st); } };
}

// ---------------------------------------------------------------- Bombay
export function makeBombay(cfg = {}, ctx = {}) {
  const scene = new THREE.Scene();
  const cards = placeCast(scene, ctx, cfg.cast ?? {});
  const amb = ambient(scene);
  backdrop(scene, (g, w, h) => {
    const hz = h * HORIZON;
    skyWash(g, w, h, [[0, '#241a34'], [0.4, '#6a3f4a'], [0.7, '#c07048'], [0.88, '#e9a862'], [1, '#f3cf9a']], hz);
    sunDisc(g, w * 0.74, hz - 90, 64, '#fff2cc', 'rgba(255,180,110,0.5)');
    // the deco blocks behind the sea wall
    const R = rng(41);
    const block = (x, top, bw) => {
      g.fillStyle = '#3a3040'; g.fillRect(x, top, bw, hz - top);
      g.strokeStyle = '#221a26'; g.lineWidth = 5; g.strokeRect(x, top, bw, hz - top);
      g.fillStyle = '#2a2230'; g.fillRect(x + bw * 0.3, top - 40, bw * 0.4, 40);
      for (let y = top + 30; y < hz - 24; y += 56) for (let xx = x + 22; xx < x + bw - 26; xx += 46) {
        g.fillStyle = R() < 0.6 ? '#ffcf8a' : '#2f2636'; g.fillRect(xx, y, 26, 32);
      }
    };
    block(w * 0.02, hz - 470, w * 0.16); block(w * 0.20, hz - 360, w * 0.12);
    block(w * 0.34, hz - 300, w * 0.10); block(w * 0.55, hz - 430, w * 0.15); block(w * 0.72, hz - 330, w * 0.13);
    block(w * 0.87, hz - 400, w * 0.12);
    // the arch on the sea wall
    const ax = w * 0.30, aw = w * 0.16, ah = 250;
    g.fillStyle = '#6a5240'; g.fillRect(ax, hz - ah, aw, ah);
    g.fillStyle = '#4a3a2c'; g.beginPath();
    g.moveTo(ax + aw * 0.34, hz); g.lineTo(ax + aw * 0.34, hz - ah * 0.55);
    g.quadraticCurveTo(ax + aw * 0.5, hz - ah * 0.86, ax + aw * 0.66, hz - ah * 0.55);
    g.lineTo(ax + aw * 0.66, hz); g.closePath(); g.fill();
    g.strokeStyle = '#2a2018'; g.lineWidth = 5; g.strokeRect(ax, hz - ah, aw, ah);
    g.fillStyle = '#ffd08a'; g.fillRect(ax + aw * 0.44, hz - ah * 0.72, aw * 0.12, ah * 0.07);
    // steamers at anchor on the waterline
    const ship = (x, s) => {
      g.fillStyle = '#241d22';
      g.beginPath(); g.moveTo(x, hz); g.lineTo(x + 210 * s, hz); g.lineTo(x + 180 * s, hz + 44 * s); g.lineTo(x + 30 * s, hz + 44 * s); g.closePath(); g.fill();
      g.fillRect(x + 60 * s, hz - 52 * s, 90 * s, 52 * s);
      g.fillRect(x + 92 * s, hz - 120 * s, 24 * s, 68 * s);
      g.fillStyle = '#ffcf8a';
      for (let i = 0; i < 4; i++) g.fillRect(x + (66 + i * 20) * s, hz - 40 * s, 11 * s, 13 * s);
    };
    ship(w * 0.44, 1.0); ship(w * 0.80, 0.72);
    for (let i = 0; i < 5; i++) bird(g, w * (0.40 + i * 0.06), hz - 420 + (i % 2) * 40, 1.2, '#f0e6d8');
    // the water
    const wg = g.createLinearGradient(0, hz, 0, h);
    wg.addColorStop(0, '#3d4a58'); wg.addColorStop(1, '#20242c');
    g.fillStyle = wg; g.fillRect(0, hz, w, h - hz);
    for (let i = 0; i < 220; i++) { g.fillStyle = `rgba(255,200,150,${0.05 + R() * 0.16})`; g.fillRect(R() * w, hz + 6 + R() * (h - hz - 10), 20 + R() * 70, 2 + R() * 2); }
  });
  // the sea in front, and the wall the camera stands behind
  // a stone jetty at the near edge gives the water a foreground and a scale
  scene.add(box(6.0, 0.5, 2.2, 0x4a4038, [-3.4, 0, 1.4], { outline: 0.03 }));
  for (const x of [-5.6, -1.2]) scene.add(cyl(0.10, 0.12, 1.1, 0x3a3a42, [x, 0.5, 1.4], { outline: 0.02 }));
  scene.add(new THREE.HemisphereLight(0xffcfb0, 0x1a2028, 1.15));
  scene.add(new THREE.DirectionalLight(0xffb070, 1.35).translateX(9).translateY(7).translateZ(4));
  scene.add(pointLight(0xffb060, 26, 18, [2, 2.2, -2]));
  const F = fgSet(scene, FG_DAIRY.bombay);
  { const g = F.groups.bombayFgWater; g.add(box(0.5, 0.45, 0.5, 0x3a3a40, [-3.0, 0, 1.9], { outline: 0.02 })); }
  return { scene, setFg: F.set, fgGroups: Object.keys(F.groups), cards, update(st) { amb(st); } };
}

// ---------------------------------------------------------------- village morning
export function makeVillageMorning(cfg = {}, ctx = {}) {
  const scene = new THREE.Scene();
  const cards = placeCast(scene, ctx, cfg.cast ?? {});
  const amb = ambient(scene);
  scene.fog = new THREE.FogExp2(0x3a4152, 0.010);
  backdrop(scene, (g, w, h) => {
    const hz = h * HORIZON;
    skyWash(g, w, h, [[0, '#243050'], [0.42, '#6e6a7a'], [0.74, '#c98f66'], [1, '#f2cf9c']], hz);
    sunDisc(g, w * 0.16, hz - 120, 90, '#fff4d6', 'rgba(255,215,170,0.45)');
    g.fillStyle = '#3a3430'; g.beginPath();
    g.moveTo(0, hz); g.lineTo(w * 0.26, hz - 70); g.lineTo(w * 0.58, hz); g.lineTo(w * 0.82, hz - 54); g.lineTo(w, hz); g.closePath(); g.fill();
    hut(g, w * 0.10, hz + 6, 0.9, 61); hut(g, w * 0.72, hz + 8, 1.05, 62);
    palm(g, w * 0.90, hz + 6, 0.9, 63);
    // a buffalo and its calf standing in the mist
    const buf = (x, s) => {
      g.fillStyle = '#2e2a2c';
      g.beginPath(); g.ellipse(x, hz - 60 * s, 110 * s, 52 * s, 0, 0, Math.PI * 2); g.fill();
      g.beginPath(); g.ellipse(x - 108 * s, hz - 92 * s, 34 * s, 40 * s, -0.2, 0, Math.PI * 2); g.fill();
      g.strokeStyle = '#2e2a2c'; g.lineWidth = 16 * s;
      for (const lx of [-60, -20, 40, 80]) { g.beginPath(); g.moveTo(x + lx * s, hz - 24 * s); g.lineTo(x + lx * s, hz); g.stroke(); }
      g.beginPath(); g.moveTo(x + 100 * s, hz - 70 * s); g.quadraticCurveTo(x + 140 * s, hz - 130 * s, x + 150 * s, hz - 60 * s); g.stroke();
    };
    buf(w * 0.42, 1.0); buf(w * 0.58, 0.7);
    g.fillStyle = '#5b4a33'; g.fillRect(0, hz, w, h - hz);
    const R = rng(7);
    for (let i = 0; i < 260; i++) { g.fillStyle = `rgba(${115 + R() * 50 | 0},${96 + R() * 40 | 0},70,0.3)`; g.fillRect(R() * w, hz + R() * (h - hz), 4 + R() * 10, 3 + R() * 5); }
    const mg = g.createLinearGradient(0, hz - 90, 0, hz + 120);
    mg.addColorStop(0, 'rgba(226,226,230,0)'); mg.addColorStop(0.5, 'rgba(226,226,230,0.42)'); mg.addColorStop(1, 'rgba(226,226,230,0)');
    g.fillStyle = mg; g.fillRect(0, hz - 90, w, 210);
  });
  groundPlane(scene, 0x4a4231);
  // the well: stone rim, two posts, a beam, a rope and a pot
  const well = new THREE.Group();
  well.add(cyl(1.30, 1.42, 1.0, 0x8a8578, [0, 0, 0], { outline: 0.03 }));
  well.add(cyl(1.06, 1.06, 0.08, 0x141416, [0, 1.02, 0], { outline: 0.02 }));
  for (const sx of [-1, 1]) well.add(box(0.14, 2.2, 0.14, 0x6a5238, [sx * 1.15, 1.0, 0], { outline: 0.02 }));
  well.add(box(2.6, 0.14, 0.14, 0x6a5238, [0, 3.12, 0], { outline: 0.02 }));
  well.add(cyl(0.014, 0.014, 1.4, 0x9a8f78, [0.42, 1.75, 0], { outline: 0.004 }));
  well.add(cyl(0.20, 0.15, 0.28, 0xa06a44, [0.42, 1.45, 0], { outline: 0.012 }));
  well.position.set(-1.4, 0, -3.4);
  scene.add(well);
  milkCan(scene, 1.6, -2.8, 1.0); milkCan(scene, 2.5, -3.5, 0.9);
  scene.add(new THREE.HemisphereLight(0xffdcc0, 0x2a2418, 1.25));
  scene.add(new THREE.DirectionalLight(0xffd2a0, 1.4).translateX(-7).translateY(7).translateZ(6));
  scene.add(pointLight(0xffc080, 22, 16, [-1.5, 1.8, -2.0]));
  const F = fgSet(scene, FG_DAIRY.village_morning);
  { const g = F.groups.villageFgWell; g.add(box(0.44, 0.34, 0.44, 0x6a5238, [2.8, 0, 1.9], { outline: 0.02 })); }
  return { scene, setFg: F.set, fgGroups: Object.keys(F.groups), cards, update(st) { amb(st); } };
}

// ---------------------------------------------------------------- the milk train
export function makeMilkTrain(cfg = {}, ctx = {}) {
  const scene = new THREE.Scene();
  const cards = placeCast(scene, ctx, cfg.cast ?? {});
  const amb = ambient(scene);
  backdrop(scene, (g, w, h) => {
    const hz = h * HORIZON;
    skyWash(g, w, h, [[0, '#141c30'], [0.48, '#3b4157'], [0.78, '#8a6a5a'], [1, '#d3a06a']], hz);
    g.fillStyle = '#2e2a30'; g.beginPath();
    g.moveTo(0, hz); g.lineTo(w * 0.16, hz - 90); g.lineTo(w * 0.40, hz); g.lineTo(w * 0.68, hz - 70); g.lineTo(w, hz); g.closePath(); g.fill();
    hut(g, w * 0.10, hz + 4, 0.7, 71); hut(g, w * 0.30, hz + 6, 0.62, 72);
    palm(g, w * 0.20, hz + 2, 0.7, 73); palm(g, w * 0.86, hz + 6, 0.8, 74);
    // the station canopy on the platform side
    g.fillStyle = '#4a3a2c'; g.fillRect(w * 0.74, hz - 150, w * 0.24, 24);
    g.fillStyle = '#3a3d44';
    for (let x = w * 0.75; x < w * 0.98; x += w * 0.05) g.fillRect(x, hz - 130, 14, 130);
    g.fillStyle = '#3a3630'; g.fillRect(0, hz, w, h - hz);
    const R = rng(8);
    for (let i = 0; i < 240; i++) { g.fillStyle = `rgba(${90 + R() * 40 | 0},${84 + R() * 30 | 0},70,0.3)`; g.fillRect(R() * w, hz + R() * (h - hz), 5 + R() * 12, 3 + R() * 5); }
  });
  groundPlane(scene, 0x35332f);
  // track
  for (const x of [-1.9, 1.9]) scene.add(box(0.22, 0.18, 60, 0x6a6a72, [x, 0, -22], { outline: 0.02 }));
  for (let z = 3; z > -26; z -= 2.0) scene.add(box(4.6, 0.12, 0.42, 0x4a3a2a, [0, 0.03, z], { outline: 0.01 }));
  // the locomotive: boiler, cab, chimney, dome, wheels, cowcatcher
  const loco = new THREE.Group();
  loco.add(hcylZ(1.25, 1.25, 6.4, 0x2f3238, [0, 2.4, 0], { outline: 0.05 }));
  loco.add(box(2.5, 2.6, 2.6, 0x2a2d33, [0, 1.2, -3.4], { outline: 0.05 }));
  loco.add(box(2.7, 0.3, 2.8, 0x23262b, [0, 3.8, -3.4], { outline: 0.04 }));
  loco.add(cyl(0.42, 0.52, 2.0, 0x23262b, [0, 3.6, 2.3], { outline: 0.03 }));
  loco.add(cyl(0.34, 0.34, 0.6, 0x3a3d44, [0, 3.6, 0.6], { outline: 0.02 }));
  loco.add(hcylZ(1.32, 1.32, 0.6, 0x23262b, [0, 2.4, 3.4], { outline: 0.04 }));
  loco.add(box(2.8, 0.6, 0.8, 0x3a3d44, [0, 0.3, 3.7], { outline: 0.03 }));
  for (const z of [-2.6, 0.2, 2.6]) {
    for (const x of [-1.25, 1.25]) loco.add(wheelDisc(0.72, 0.22, 0x1e2024, [x, 0.72, z], { outline: 0.03 }));
  }
  loco.add(glow(0xffd08a, 3.0, [0, 2.4, 3.6], 0.95));
  loco.rotation.y = Math.PI / 2;   // broadside: the boiler, cab, chimney and wheels all read in profile
  loco.position.set(0.3, 0, -8.5);
  scene.add(loco);
  // wagons loaded with cans
  for (const z of [-18.5, -26.0]) {
    scene.add(box(3.6, 0.4, 7.0, 0x4a3a2a, [0, 0.8, z], { outline: 0.03 }));
    scene.add(box(3.6, 1.1, 0.24, 0x3a2e22, [0, 1.2, z - 3.4], { outline: 0.02 }));
    scene.add(box(3.6, 1.1, 0.24, 0x3a2e22, [0, 1.2, z + 3.4], { outline: 0.02 }));
    for (const x of [-1.4, 1.4]) for (const dz of [-2.4, 0, 2.4]) scene.add(wheelDisc(0.5, 0.2, 0x1e2024, [x, 0.5, z + dz], { outline: 0.02 }));
    for (let i = 0; i < 3; i++) milkCan(scene, -0.9 + i * 0.9, z + 0.7, 0.55, 0xd7dde4, 1.2);
  }
  // platform, lamp, cans waiting
  scene.add(box(5.0, 0.7, 20, 0x6a6258, [5.6, 0, -10], { outline: 0.03 }));
  scene.add(cyl(0.10, 0.12, 4.0, 0x3a3a42, [5.6, 0.7, -3.0], { outline: 0.02 }));
  scene.add(glow(0xffc470, 2.6, [5.6, 4.0, -3.0], 0.9));
  scene.add(pointLight(0xffb060, 30, 18, [5.2, 3.6, -3.0]));
  for (let i = 0; i < 3; i++) milkCan(scene, 4.6 + (i % 2) * 0.9, -5.0 - i * 1.1, 0.8, 0xd7dde4, 0.7);
  scene.add(new THREE.HemisphereLight(0xb9c6dc, 0x26241f, 1.05));
  scene.add(new THREE.DirectionalLight(0xffd0a0, 1.2).translateX(-5).translateY(7).translateZ(6));
  const F = fgSet(scene, FG_DAIRY.milk_train);
  { const g = F.groups.trainFgRail; g.add(box(0.5, 0.5, 0.5, 0x4a4a52, [-3.0, 0, 1.9], { outline: 0.02 })); }
  return { scene, setFg: F.set, fgGroups: Object.keys(F.groups), cards, update(st) { amb(st); } };
}

export const DAIRY_SETS = { village_road: makeVillageRoad, collection: makeCollection, dairy: makeDairy,
  bombay: makeBombay, village_morning: makeVillageMorning, milk_train: makeMilkTrain };
