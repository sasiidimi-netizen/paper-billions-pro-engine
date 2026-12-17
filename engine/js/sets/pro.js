// FIVE NEW DRESSED SETS for long-form documentaries, built to the same contract as the shipped seven:
//   make(cfg, ctx) -> { scene, cards, update(st), setFg, fgGroups }
// (references/06-sets-and-colour.md: cel-shaded materials, brush ink from the screen-space pass, warm practicals,
// clutter, something that moves in every shot, story words in cfg and never in the code.)
//
//   boardroom   long table, glass wall over a night city, wall screen, brass pendants, chairs, papers, water
//   vault       a steel door with its wheel, deposit boxes, ledgers, a counting table under a brass lamp
//   stage       a theatre: red curtains, mic stand, spotlight cones, audience heads in the dark
//   restaurant  a bistro at night: candle, wine, window bokeh, hanging lamps, plates
//   map_room    a war room: a wall map with pins and strings, a light table with a glowing chart, shelves
//
// cfg per set (all optional): sign/label/board text, cast placement, dress:false. Foreground groups are listed in FG_PRO.
import * as THREE from 'three';
import { mat, basic, box, cyl, plane, canvasTex, glow, bokehDisc, pointLight } from '../toon.js';
import { rng, clamp } from '../util.js';
import { mix } from '../chars.js';
import { FONT, HAND, paint, inkText, fitSize, placeCast } from './common.js';
import { deskLamp, pendant, sconce, plant, books, frameArt } from './dress.js';

export const FG_PRO = {
  boardroom: ['boardFgWide', 'boardFgScreen'],
  vault: ['vaultFgDoor', 'vaultFgTable'],
  stage: ['stageFgMic', 'stageFgWide'],
  restaurant: ['restFgTwo', 'restFgTable'],
  map_room: ['mapFgTable', 'mapFgWall'],
  orbit: ['orbitFgLimb'],
  satellite: ['satPanelFg'],
  rocket: ['rocketFgPad'],
  earth: ['earthFgArc'],
};

// ---------------------------------------------------------------- shared dressing bits
function fgSet(scene, names) {
  const groups = {};
  for (const n of names) { const g = new THREE.Group(); g.visible = false; scene.add(g); groups[n] = g; }
  return { groups, set(list) { for (const [k, g] of Object.entries(groups)) g.visible = (list || []).includes(k); } };
}
function wallAndFloor(scene, o) {
  // A floor you cannot see the colour of is a void with lines on it. The floor albedo is lifted here, once, for
  // every room that uses this helper, so a room lit for mood still reads as boards or tile underfoot.
  o = { ...o, floor: mix(o.floor, '#ffffff', 0.18) };
  // a room's shadow side is lit by its own bounce: without it a chair under the table renders as an outline with
  // nothing inside it, which is the wireframe read. This is the room's fill, not a lift on the grade.
  scene.add(new THREE.AmbientLight(0x6a5a48, 0.34));
  const wallT = canvasTex(512, 512, (g, w, h) => paint(g, w, h, o.wall, { top: o.wallTop || o.wall, bottom: o.wallBot || o.wall, seed: o.seed || 3, blotchAlpha: 0.35, blotches: 40 }), { repeat: [17, 6] });
  // the wall and the floor run far past the widest camera in a film: a room whose wall plane ends inside the
  // frame is a set wall, and the frame then sees the edge of the world as a black wedge in the corner
  scene.add(plane(48, 18, mat(0xffffff, { map: wallT.tex }), [0, 9, o.z ?? -3.2]));
  const floorT = canvasTex(512, 512, (g, w, h) => {
    paint(g, w, h, o.floor, { seed: (o.seed || 3) + 7 });
    g.strokeStyle = 'rgba(0,0,0,0.22)'; g.lineWidth = 4;
    for (let i = 0; i < 6; i++) { g.beginPath(); g.moveTo(0, i * 85); g.lineTo(w, i * 85); g.stroke(); }
  }, { repeat: [17, 17] });
  scene.add(plane(48, 48, mat(0xffffff, { map: floorT.tex }), [0, 0, 0], [-Math.PI / 2, 0, 0]));
}
function cityBokeh(scene, n, seed, area, o = {}) {
  const R = rng(seed), out = [];
  for (let i = 0; i < n; i++) {
    const b = bokehDisc(R() < 0.7 ? (o.warm ?? 0xffc77a) : 0x9fd0ff, 0.08 + R() * (o.maxR ? (o.maxR - 0.08) : 0.18),
      [area[0] + R() * (area[1] - area[0]), area[2] + R() * (area[3] - area[2]), area[4] + R() * (area[5] - area[4])], 0.16 + R() * 0.3);
    scene.add(b); out.push([b, R() * 10, b.material.opacity]);
  }
  return (T) => { for (const [b, ph, op] of out) b.material.opacity = op * (0.72 + 0.28 * Math.sin(T * 1.1 + ph)); };
}
function nightWindow(scene, w, h, pos, seed) {
  const ct = canvasTex(1536, 1024, null);
  const R = rng(seed), bld = [];
  for (let i = 0; i < 16; i++) {
    const x = R() * 1536, bw = 100 + R() * 220, bh = 240 + R() * 600, win = [];
    for (let y = 1024 - bh + 24; y < 1024; y += 26) for (let xx = x + 16; xx < x + bw - 16; xx += 26) if (R() < 0.42) win.push([xx, y, R() < 0.68, R() * 10]);
    bld.push({ x, bw, bh, win });
  }
  ct.redraw = (T) => ct.draw((g, ww, hh) => {
    const gr = g.createLinearGradient(0, 0, 0, hh); gr.addColorStop(0, '#0b1230'); gr.addColorStop(1, '#26305c');
    g.fillStyle = gr; g.fillRect(0, 0, ww, hh);
    for (const b of bld) { g.fillStyle = '#111a33'; g.fillRect(b.x, hh - b.bh, b.bw, b.bh); for (const [x, y, warm, ph] of b.win) { if (Math.sin(T * 0.7 + ph * 3) < -0.94) continue; g.fillStyle = warm ? '#ffd98a' : '#bfe0ff'; g.globalAlpha = 0.55 + 0.45 * ((ph % 1)); g.fillRect(x, y, 11, 13); } g.globalAlpha = 1; }
  }, Math.floor(T * 4));
  ct.redraw(0);
  const m = basic(0xffffff, { map: ct.tex }); m.color.setScalar(0.92);
  scene.add(plane(w, h, m, pos));
  return ct;
}
function screenTex(scene, w, h, pos, rotY = 0) {
  const ct = canvasTex(768, 448, null);
  const m = basic(0xffffff, { map: ct.tex });
  const p = plane(w, h, m, pos); p.rotation.y = rotY; scene.add(p);
  return ct;
}

// ---------------------------------------------------------------- BOARDROOM
export function makeBoardroom(cfg = {}, ctx) {
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0x29334c, 11.9, 38.0)
  scene.background = new THREE.Color(0x29334c);;
  // a blue-grey wall under a warm grade turns maroon and reads as a smear rather than a wall: the boardroom wall
  // is a warm neutral, so the grade warms it instead of recolouring it, and the pendants light it from above
  wallAndFloor(scene, { wall: '#4b463d', wallTop: '#585247', wallBot: '#39352e', floor: '#3a3026', seed: 11, z: -3.4 });
  const win = nightWindow(scene, 5.2, 2.2, [0.6, 1.95, -3.36], 21);
  for (const x of [-2.0, 0.6, 3.2]) scene.add(box(0.1, 2.3, 0.12, 0x1b2028, [x, 0, -3.3], { outline: 0.012 }));
  scene.add(box(5.4, 0.1, 0.14, 0x1b2028, [0.6, 2.28, -3.3], { outline: 0.012 }));
  const scr = screenTex(scene, 2.2, 1.24, [-2.6, 1.9, -3.34], 0.06);
  scene.add(box(2.4, 1.4, 0.08, 0x14181f, [-2.6, 1.2, -3.4], { outline: 0.014 }));
  // the long table: a dark slab on two pedestals, papers and glasses on it
  scene.add(box(4.6, 0.12, 1.5, 0x4a3524, [0, 0.78, -0.2], { outline: 0.018 }));
  for (const x of [-1.6, 1.6]) scene.add(box(0.34, 0.78, 1.0, 0x3a2a1c, [x, 0, -0.2], { outline: 0.014 }));
  // papers are paper: an emissive sheet under a lamp reads as a glowing screen on the table
  for (let i = 0; i < 7; i++) scene.add(box(0.3, 0.012, 0.42, basic(0xe8e2d2), [-1.9 + i * 0.62, 0.9, -0.2 + (i % 2 ? 0.34 : -0.3)], { outline: 0.004 }));
  // a boardroom table has chairs down both sides: a long table with no chairs is a bench
  const boardChair = (x, z, rot) => {
    const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = rot || 0; scene.add(g);
    const wood = 0x2e3238, seat = 0x3a3f46;
    g.add(box(0.46, 0.09, 0.46, seat, [0, 0.42, 0], { outline: 0.01 }));
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) g.add(box(0.05, 0.42, 0.05, wood, [sx * 0.19, 0, sz * 0.19], { outline: 0.006 }));
    for (const sx of [-1, 1]) g.add(box(0.05, 0.5, 0.05, wood, [sx * 0.19, 0.42, -0.2], { outline: 0.006 }));
    g.add(box(0.42, 0.18, 0.06, seat, [0, 0.78, -0.2], { outline: 0.008 }));
  };
  for (let i = 0; i < 4; i++) { boardChair(-1.5 + i * 1.0, 0.78, 3.14); boardChair(-1.5 + i * 1.0, -1.15, 0); }
  for (const [x, z] of [[-1.1, 0.28], [0.4, 0.26], [1.7, 0.3]]) { scene.add(cyl(0.045, 0.038, 0.12, mat(0xbfd8e8, { transparent: true, opacity: 0.55 }), [x, 0.9, z], { outline: 0.006 })); }
  for (const x of [-2.5, 2.7]) { scene.add(box(0.44, 0.82, 0.44, 0x24282f, [x, 0, 1.0], { outline: 0.012 })); scene.add(box(0.46, 0.56, 0.09, 0x2c3138, [x, 0.82, 1.0], { outline: 0.01 })); }
  for (const x of [-1.6, 0.4, 2.2]) { const p = pendant(scene, [x, 2.75, -0.5], { scale: 1.1, shade: 0x6a4a22, i: 2.0, dist: 7 }); scene.add(p); }
  scene.add(new THREE.HemisphereLight(0x9aa2c0, 0x2c2018, 0.42));
  scene.add(pointLight(0xffe6cc, 1.8, 10, [0, 2.5, 2.4]));
  const cards = placeCast(scene, ctx, cfg.cast ?? { dot: { pos: [-0.9, 0, 1.15], worldH: 1.6 }, gus: { pos: [1.0, 0, 1.0], worldH: 1.76 } });
  const F = fgSet(scene, FG_PRO.boardroom);
  { const g = F.groups.boardFgWide; g.add(deskLamp(g, [-2.1, 0.8, 1.9], { scale: 1.1 })); g.add(box(0.5, 0.3, 0.4, 0x2a2f36, [-1.2, 0.8, 2.0], { outline: 0.01 })); }
  { const g = F.groups.boardFgScreen; g.add(box(0.9, 0.5, 0.06, 0x1a1f26, [-1.9, 1.0, 1.5], { outline: 0.012 })); }
  // the lights belong behind the glass: the window runs x -2.0..3.2, y 0.85..3.05 at z -3.36, so the field is
  // held inside that rectangle with a margin, or discs read as bokeh floating on the wall beside the window
  const bokeh = cityBokeh(scene, 14, 5, [-1.6, 2.8, 1.05, 2.85, -3.30, -3.20], { maxR: 0.17 });
  const signText = cfg.sign ?? '';
  return {
    scene, setFg: F.set, fgGroups: Object.keys(F.groups), cards,
    update(st) {
      const T = st.T;
      win.redraw(T);
      bokeh(T);
      scr.draw((g, w, h) => {
        g.fillStyle = '#08120f'; g.fillRect(0, 0, w, h);
        g.strokeStyle = 'rgba(120,220,170,0.2)'; g.lineWidth = 2;
        for (let x = 0; x < w; x += 64) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); }
        g.strokeStyle = '#5ff08e'; g.lineWidth = 8; g.beginPath();
        for (let i = 0; i < 26; i++) { const y = h * (0.82 - i * 0.026 - Math.sin(i * 0.7 + T * 0.4) * 0.03); i ? g.lineTo(30 + i * 27, y) : g.moveTo(30, y); }
        g.stroke();
        if (signText) inkText(g, signText, w / 2, 46, fitSize(g, signText, 44, w - 60), '#ffe28a');
      }, Math.floor(T * 6));
    },
  };
}

// ---------------------------------------------------------------- VAULT
export function makeVault(cfg = {}, ctx) {
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0x392919, 8.5, 26.6);
  wallAndFloor(scene, { wall: '#3b3229', wallTop: '#463b30', wallBot: '#2b241c', floor: '#2e2620', seed: 17, z: -2.9 });
  // the door: a steel circle in a frame, with its wheel and spokes
  const door = new THREE.Group(); door.position.set(-1.5, 1.15, -2.8); scene.add(door);
  door.add(box(2.0, 2.3, 0.2, 0x59606b, [0, -1.15, 0], { outline: 0.02 }));
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.72, 0.09, 12, 32), mat(0x8b939f)); ring.position.set(0, 0, 0.14); door.add(ring);
  const wheel = new THREE.Group(); wheel.position.set(0, 0, 0.2); door.add(wheel);
  wheel.add(new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.05, 10, 26), mat(0xb8a24a)));
  for (let i = 0; i < 4; i++) { const s = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.06, 0.06), mat(0xb8a24a)); s.rotation.z = i * Math.PI / 4; wheel.add(s); }
  wheel.add(cyl(0.07, 0.07, 0.16, 0xb8a24a, [0, -0.08, 0], { outline: 0.008 }));
  for (const y of [0.5, 1.5]) for (let i = 0; i < 4; i++) scene.add(box(0.3, 0.22, 0.1, 0x4b515b, [-0.55 + i * 0.36, y, -2.78], { outline: 0.008 }));
  // deposit boxes on the right wall
  for (let r = 0; r < 5; r++) for (let c = 0; c < 4; c++) scene.add(box(0.34, 0.26, 0.12, 0x3f454e, [1.35 + c * 0.38, 0.55 + r * 0.3, -2.78], { outline: 0.006 }));
  // the counting table: ledger, banded stacks, a brass lamp
  scene.add(box(2.4, 0.1, 1.0, 0x4a3626, [0.6, 0.86, -0.4], { outline: 0.016 }));
  for (const x of [0.0, 1.2]) scene.add(box(0.18, 0.86, 0.8, 0x3a2a1c, [x, 0, -0.4], { outline: 0.012 }));
  for (let i = 0; i < 9; i++) scene.add(box(0.26, 0.05, 0.13, i % 3 ? 0xd8c88a : 0xc0b070, [0.05 + (i % 3) * 0.3, 0.91 + Math.floor(i / 3) * 0.05, -0.55 + Math.floor(i / 3) * 0.16], { outline: 0.004 }));
  scene.add(box(0.5, 0.03, 0.36, 0xf0e8d6, [1.15, 0.92, -0.35], { outline: 0.004 }));
  scene.add(deskLamp(scene, [1.55, 0.86, -0.5], { scale: 1.15, shade: 0x6a5a20, i: 5 }));
  scene.add(box(0.9, 1.5, 0.4, 0x2e2a24, [-2.55, 0, -2.2], { outline: 0.014 }));   // ledger shelf
  for (const y of [0.35, 0.75, 1.15]) for (let i = 0; i < 4; i++) scene.add(box(0.16, 0.3, 0.3, [0x8a3a2a, 0x2f5a8a, 0x6a5a2a, 0x3a6a4a][i], [-2.75 + i * 0.19, y, -2.05], { outline: 0.006 }));
  // the room light is the fill the grade is allowed to work with: at 0.26 the wall rendered almost black and the
  // grade could only crush it further, so the room reads as furniture outlines in a void instead of a dim vault
  scene.add(new THREE.HemisphereLight(0x9a927e, 0x3a2a1a, 0.85));
  scene.add(pointLight(0xffcf8a, 2.2, 6, [0.6, 2.2, 1.0]));
  const cards = placeCast(scene, ctx, cfg.cast ?? { gus: { pos: [0.55, 0, 0.85], worldH: 1.76 }, dot: { pos: [-0.85, 0, 0.6], worldH: 1.6 } });
  const F = fgSet(scene, FG_PRO.vault);
  { const g = F.groups.vaultFgDoor; g.add(cyl(0.5, 0.5, 0.1, 0x59606b, [-2.0, 1.0, 1.4], { outline: 0.014 })); }
  { const g = F.groups.vaultFgTable; g.add(box(0.4, 0.24, 0.3, 0x3f454e, [-1.2, 0.9, 1.5], { outline: 0.01 })); }
  const bokeh = cityBokeh(scene, 10, 9, [-3.0, 3.0, 0.6, 1.8, -2.6, -2.2], { warm: 0xffb45a });
  return {
    scene, setFg: F.set, fgGroups: Object.keys(F.groups), cards,
    update(st) {
      const T = st.T;
      bokeh(T);
      wheel.rotation.z = Math.sin(T * 0.6) * 0.02 + (st.cue?.openAt && st.T > st.cue.openAt ? Math.min(1, (st.T - st.cue.openAt) * 1.6) * 2.4 : 0);
    },
  };
}

// ---------------------------------------------------------------- STAGE
export function makeStage(cfg = {}, ctx) {
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0x202033, 10.2, 34.2);
  const floorT = canvasTex(512, 512, (g, w, h) => { paint(g, w, h, '#3a2a1e', { seed: 23 }); g.strokeStyle = 'rgba(0,0,0,0.3)'; g.lineWidth = 5; for (let i = 0; i < 8; i++) { g.beginPath(); g.moveTo(i * 64, 0); g.lineTo(i * 64, h); g.stroke(); } }, { repeat: [8, 6] });
  scene.add(plane(16, 12, mat(0xffffff, { map: floorT.tex }), [0, 0.02, 0], [-Math.PI / 2, 0, 0]));
  // back wall + curtains
  scene.add(plane(14, 6, mat(0x1a1418), [0, 3, -4.2]));
  for (const side of [-1, 1]) {
    const c = canvasTex(256, 512, (g, w, h) => { const gr = g.createLinearGradient(0, 0, w, 0); for (let i = 0; i <= 8; i++) gr.addColorStop(i / 8, i % 2 ? '#7a1a22' : '#5a1218'); g.fillStyle = gr; g.fillRect(0, 0, w, h); });
    const m = mat(0xffffff, { map: c.tex });
    const p = plane(1.6, 5.4, m, [side * 3.1, 2.7, -3.9]); p.rotation.y = side * -0.25; scene.add(p);
  }
  scene.add(plane(4.2, 5.4, mat(0x6a1620), [0, 2.7, -4.15]));   // the back drop between the legs
  // mic stand, small table, papers
  scene.add(cyl(0.03, 0.05, 1.05, 0x1c1c22, [0.15, 0, 0.1], { outline: 0.008 }));
  scene.add(cyl(0.16, 0.16, 0.03, 0x1c1c22, [0.15, 0, 0.1], { outline: 0.006 }));
  scene.add(cyl(0.045, 0.045, 0.16, 0x2a2a32, [0.15, 1.05, 0.1], { outline: 0.006 }));
  // spotlight cones
  for (const [x, col] of [[-1.6, 0xffe0a0], [0.2, 0xfff0c8], [1.9, 0xffd0a0]]) {
    const cone = new THREE.Mesh(new THREE.ConeGeometry(1.25, 4.4, 24, 1, true), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.055, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, depthWrite: false, toneMapped: false }));
    cone.position.set(x, 2.2, -1.4); scene.add(cone);
    scene.add(glow(col, 1.4, [x, 4.3, -1.4], 0.5));
    scene.add(pointLight(col, 3.2, 6, [x, 3.6, -1.2]));
  }
  // audience heads in the dark, low in frame
  const R = rng(29);
  for (let i = 0; i < 14; i++) { const h = new THREE.Mesh(new THREE.SphereGeometry(0.14, 12, 10), mat(0x0e0e14)); h.position.set(-2.6 + i * 0.42 + R() * 0.1, 0.55, 2.4 + R() * 0.5); h.scale.set(1, 1.15, 0.9); scene.add(h); }
  // the room has to exist between the cones: three spotlights on a black field read as three triangles in a
  // void, not as a stage. The house fill lights the back wall, the boards and the audience edge.
  scene.add(new THREE.HemisphereLight(0x9a96b8, 0x3a2a1e, 0.95));
  scene.add(pointLight(0xffd8a8, 2.4, 14, [0.2, 3.2, 2.6]));
  scene.add(pointLight(0xffc890, 1.1, 10, [-1.6, 2.2, 1.4]));
  const cards = placeCast(scene, ctx, cfg.cast ?? { dot: { pos: [-0.75, 0, -0.4], worldH: 1.62 }, gus: { pos: [0.95, 0, -0.6], worldH: 1.78 } });
  const F = fgSet(scene, FG_PRO.stage);
  { const g = F.groups.stageFgMic; g.add(cyl(0.02, 0.03, 1.0, 0x14141a, [-1.0, 0, 1.5], { outline: 0.006 })); g.add(cyl(0.05, 0.05, 0.14, 0x22222a, [-1.0, 1.0, 1.5], { outline: 0.006 })); }
  { const g = F.groups.stageFgWide; g.add(glow(0xffe0a0, 1.6, [-2.2, 3.6, 1.6], 0.4)); }
  const banner = cfg.sign ?? '';
  return {
    scene, setFg: F.set, fgGroups: Object.keys(F.groups), cards,
    update(st) {
      const T = st.T;
      for (const o of scene.children) if (o.isPointLight) o.intensity = 3.2 * (0.94 + 0.06 * Math.sin(T * 3.1 + o.position.x));
      if (banner) { /* drawn on the back drop by the brief's tag, not in the set: keeps the words in cfg-driven data */ }
    },
  };
}

// ---------------------------------------------------------------- RESTAURANT
export function makeRestaurant(cfg = {}, ctx) {
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0x2c2319, 8.5, 30.4);
  wallAndFloor(scene, { wall: '#4a3428', wallTop: '#57402f', wallBot: '#38261c', floor: '#4a382a', seed: 31, z: -3.0 });
  const win = nightWindow(scene, 4.4, 2.0, [0.3, 1.85, -2.96], 41);
  for (const x of [-1.9, 0.3, 2.5]) scene.add(box(0.08, 2.2, 0.1, 0x2a1c14, [x, 0, -2.92], { outline: 0.01 }));
  // the bistro table: round top, candle, two glasses, plates
  // a table needs a top with an edge, a column and a foot: a disc on a stalk reads as a mushroom, and the candle
  // light was set high enough to blow the cream top out to a glowing disc with no edge at all
  scene.add(cyl(0.62, 0.62, 0.06, 0xe4d6bc, [0, 0.74, -0.2], { outline: 0.012 }));
  scene.add(cyl(0.64, 0.6, 0.12, 0xece0c8, [0, 0.68, -0.2], { outline: 0.008 }));   // the cloth falling over the edge
  scene.add(cyl(0.06, 0.09, 0.68, 0x3a2a1c, [0, 0, -0.2], { outline: 0.01 }));
  scene.add(cyl(0.26, 0.3, 0.05, 0x3a2a1c, [0, 0, -0.2], { outline: 0.01 }));      // the foot
  scene.add(cyl(0.03, 0.04, 0.1, 0xe8dcc0, [0.05, 0.8, -0.35], { outline: 0.005 }));
  scene.add(glow(0xffb060, 0.42, [0.05, 0.9, -0.35], 0.6));
  scene.add(pointLight(0xffa850, 0.85, 1.5, [0.05, 1.12, -0.35]));
  for (const [x, z] of [[-0.34, -0.05], [0.4, -0.1]]) { scene.add(cyl(0.05, 0.04, 0.14, mat(0xbfd8e8, { transparent: true, opacity: 0.5 }), [x, 0.8, z], { outline: 0.005 })); }
  for (const [x, z] of [[-0.36, -0.42], [0.42, -0.44]]) scene.add(cyl(0.16, 0.13, 0.02, 0xf6f0e2, [x, 0.8, z], { outline: 0.004 }));
  // chairs: a seat on four legs with a back, at the table and opposite it. A solid box with a slab on top reads as
  // a crate beside the table, which is what the audit found.
  const chair = (x, z, rot) => {
    const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = rot || 0; scene.add(g);
    const wood = 0x5a3a26, seat = 0x6a4830;
    g.add(box(0.44, 0.09, 0.44, seat, [0, 0.41, 0], { outline: 0.01 }));
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) g.add(box(0.045, 0.45, 0.045, wood, [sx * 0.18, 0, sz * 0.18], { outline: 0.006 }));
    for (const sx of [-1, 1]) g.add(box(0.045, 0.46, 0.045, wood, [sx * 0.18, 0.45, -0.19], { outline: 0.006 }));
    g.add(box(0.4, 0.16, 0.05, seat, [0, 0.78, -0.19], { outline: 0.008 }));
    g.add(box(0.4, 0.04, 0.05, wood, [0, 0.62, -0.19], { outline: 0.006 }));
    return g;
  };
  chair(1.18, 0.28, -2.62);
  chair(-1.05, -0.72, 0.5);
  // hanging lamps over the room
  for (const x of [-2.3, 2.0]) scene.add(pendant(scene, [x, 2.5, -0.8], { scale: 1.0, shade: 0x7a4a20, i: 6, dist: 6.5 }));
  // shelves and bottles on the back wall
  scene.add(box(1.9, 1.3, 0.3, 0x3a2a1c, [2.7, 0.8, -2.7], { outline: 0.012 }));
  for (const y of [1.0, 1.45]) for (let i = 0; i < 7; i++) scene.add(cyl(0.035, 0.045, 0.26, [0x3a6a3a, 0x6a2a2a, 0x8a6a2a][i % 3], [2.0 + i * 0.22, y, -2.5], { outline: 0.004 }));
  // The room light is the fill the grade is allowed to work with. At 0.26 the left half of the room rendered black
  // and the wall read as one dark maroon smear with a hard floor line, so the room carries its own dim light, a
  // baseboard along the wall base, and a wash on the left wall so no half of the frame is a void.
  scene.add(new THREE.HemisphereLight(0x9a8aa0, 0x3a2410, 0.62));
  scene.add(box(9.0, 0.14, 0.08, 0x2a1c12, [0, 0.07, -2.94], { outline: 0.008 }));
  const washT = canvasTex(256, 256, (g, w, h) => {
    const gr = g.createRadialGradient(w * 0.5, h * 0.55, 6, w * 0.5, h * 0.55, w * 0.55);
    gr.addColorStop(0, 'rgba(255,196,140,0.13)'); gr.addColorStop(0.6, 'rgba(200,140,90,0.06)'); gr.addColorStop(1, 'rgba(120,80,50,0)');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
  });
  // a wash drawn as a decal has an edge where the decal stops, and an edge reads as a stain. Light the wall with a
  // real source instead: a sconce throws its own falloff and its own pool.
  scene.add(sconce(scene, [-2.05, 1.72, -2.9], 0, { size: 0.55 }));
  // a picture on the left wall: a frame with something in it, not an empty rectangle
  const artT = canvasTex(320, 240, (g, w, h) => {
    const sky = g.createLinearGradient(0, 0, 0, h); sky.addColorStop(0, '#3d4a63'); sky.addColorStop(0.55, '#6b5a4e'); sky.addColorStop(1, '#3a3028');
    g.fillStyle = sky; g.fillRect(0, 0, w, h);
    g.fillStyle = '#33261a'; g.beginPath(); g.moveTo(0, h * 0.72); g.lineTo(w * 0.3, h * 0.5); g.lineTo(w * 0.58, h * 0.74); g.lineTo(w, h * 0.58); g.lineTo(w, h); g.lineTo(0, h); g.closePath(); g.fill();
    g.fillStyle = 'rgba(210,190,160,0.45)'; g.beginPath(); g.arc(w * 0.72, h * 0.28, 18, 0, Math.PI * 2); g.fill();
  });
  scene.add(box(0.72, 0.56, 0.06, 0x8a6236, [-1.35, 1.56, -2.9], { outline: 0.014 }));
  scene.add(plane(0.6, 0.44, new THREE.MeshBasicMaterial({ map: artT.tex, toneMapped: false }), [-1.35, 1.6, -2.86]));
  const cards = placeCast(scene, ctx, cfg.cast ?? { dot: { pos: [-0.62, 0, 0.42], worldH: 1.6 }, gus: { pos: [0.7, 0, 0.38], worldH: 1.76 } });
  const F = fgSet(scene, FG_PRO.restaurant);
  // the foreground plate and its table: a plate and a disc floating in the near field read as debris, so the
  // foreground table is built under them and runs out of frame
  // this group is shown on its own in some shots, so it carries nothing that needs a table under it: a plate in
  // the near field with no table reads as a plank lying on the floor. The near table and its plate live together
  // in restFgTable, which is shown with its table.
  { const g = F.groups.restFgTwo; void g; }
  { const g = F.groups.restFgTable;
    g.add(cyl(0.74, 0.7, 0.09, 0xe4d6bc, [0.9, 0.66, 1.5], { outline: 0.012 }));     // the top, with thickness
    g.add(cyl(0.76, 0.72, 0.1, 0xece0c8, [0.9, 0.60, 1.5], { outline: 0.008 }));     // the cloth over its edge
    g.add(cyl(0.09, 0.12, 0.60, 0x3a2a1c, [0.9, 0, 1.5], { outline: 0.008 }));       // the column
    g.add(cyl(0.3, 0.34, 0.06, 0x3a2a1c, [0.9, 0, 1.5], { outline: 0.008 }));        // the foot
    g.add(cyl(0.2, 0.18, 0.02, 0xf6f0e2, [0.9, 0.71, 1.42], { outline: 0.004 })); }
  const bokeh = cityBokeh(scene, 14, 13, [-2.4, 3.0, 1.1, 2.4, -2.6, -2.2]);
  return {
    scene, setFg: F.set, fgGroups: Object.keys(F.groups), cards,
    update(st) {
      const T = st.T;
      win.redraw(T); bokeh(T);
      for (const o of scene.children) if (o.isPointLight) o.intensity = (o.intensity > 3.2 ? 3.4 : o.intensity) * (0.9 + 0.1 * Math.sin(T * 9 + o.position.x * 3));
    },
  };
}

// ---------------------------------------------------------------- MAP ROOM
export function makeMapRoom(cfg = {}, ctx) {
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0x263340, 10.2, 34.2);
  wallAndFloor(scene, { wall: '#26302c', wallTop: '#2e3a35', wallBot: '#1e2724', floor: '#2a2622', seed: 43, z: -3.2 });
  // the wall map: painted landmass blocks, pins, strings
  const mapT = canvasTex(1024, 512, (g, w, h) => {
    g.fillStyle = '#12201e'; g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(140,200,180,0.16)'; g.lineWidth = 2;
    for (let x = 0; x < w; x += 64) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); }
    for (let y = 0; y < h; y += 64) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
    const R = rng(47);
    for (let i = 0; i < 9; i++) {
      const x = R() * w * 0.8, y = R() * h * 0.7, ww = 60 + R() * 150, hh = 40 + R() * 110;
      g.fillStyle = ['#2e4a3a', '#3a4a2e', '#2a3a4a'][i % 3];
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + ww, y - hh * 0.2); g.lineTo(x + ww * 0.9, y + hh); g.lineTo(x - ww * 0.1, y + hh * 0.8); g.closePath(); g.fill();
    }
    g.strokeStyle = '#e8d060'; g.lineWidth = 3;
    for (let i = 0; i < 5; i++) { g.beginPath(); g.moveTo(120 + i * 150, 120 + (i % 2) * 90); g.quadraticCurveTo(300 + i * 60, 200, 480 + i * 40, 300); g.stroke(); }
  });
  scene.add(plane(4.6, 2.3, basic(0xdddddd, { map: mapT.tex }), [-0.3, 2.0, -3.16]));
  scene.add(box(4.8, 2.5, 0.06, 0x1a201e, [-0.3, 0.75, -3.2], { outline: 0.014 }));
  // the light table with a glowing chart
  const light = canvasTex(768, 448, null);
  // the light table used to sit in the middle of the room, 2.6m wide and 1.3m deep, so a figure placed at the
  // room's own slots stood inside it. A set that has to hold a person leaves the floor in front of it free.
  scene.add(box(2.2, 0.86, 0.95, 0x333c38, [0.75, 0, -1.35], { outline: 0.016 }));
  const lt = plane(1.95, 0.78, basic(0xffffff, { map: light.tex }), [0.75, 0.88, -1.35], [-Math.PI / 2, 0, 0]); scene.add(lt);
  scene.add(glow(0x9fe0c0, 1.6, [0.75, 0.92, -1.35], 0.28));
  scene.add(pointLight(0x9fe0c0, 3, 4, [0.75, 1.3, -1.35]));
  // shelves of binders, a stool, a wall clock
  scene.add(box(1.4, 1.8, 0.4, 0x2c3430, [2.9, 0, -2.6], { outline: 0.012 }));
  for (const y of [0.5, 1.0, 1.5]) for (let i = 0; i < 5; i++) scene.add(box(0.2, 0.34, 0.3, [0x3a5a4a, 0x5a3a2a, 0x2a3a5a][i % 3], [2.4 + i * 0.23, y, -2.5], { outline: 0.005 }));
  scene.add(cyl(0.22, 0.22, 0.06, 0x3a2a1c, [-1.7, 0.55, 0.6], { outline: 0.008 }));
  scene.add(cyl(0.05, 0.05, 0.55, 0x2a2018, [-1.7, 0, 0.6], { outline: 0.006 }));
  scene.add(new THREE.HemisphereLight(0x8a9a90, 0x1a2018, 0.28));
  scene.add(pointLight(0xffd4a0, 1.8, 8, [0, 2.6, 1.8]));
  const cards = placeCast(scene, ctx, cfg.cast ?? { gus: { pos: [-0.5, 0, 0.7], worldH: 1.76 }, dot: { pos: [1.5, 0, 0.5], worldH: 1.6 } });
  const F = fgSet(scene, FG_PRO.map_room);
  { const g = F.groups.mapFgTable; g.add(box(0.5, 0.12, 0.34, 0x2a3230, [-0.4, 0.9, 1.5], { outline: 0.008 })); }
  { const g = F.groups.mapFgWall; g.add(cyl(0.2, 0.2, 0.04, 0xf0ead8, [-2.2, 2.2, 1.4], { outline: 0.008 })); }
  const bokeh = cityBokeh(scene, 10, 19, [-3.0, 3.2, 1.0, 2.4, -2.8, -2.4], { warm: 0x9fe0c0 });
  return {
    scene, setFg: F.set, fgGroups: Object.keys(F.groups), cards,
    update(st) {
      const T = st.T;
      bokeh(T);
      light.draw((g, w, h) => {
        g.fillStyle = '#06120e'; g.fillRect(0, 0, w, h);
        g.fillStyle = 'rgba(110,230,180,0.16)';
        for (let i = 0; i < 12; i++) { const bh = (0.25 + 0.6 * Math.abs(Math.sin(i * 1.7 + T * 0.25))) * h * 0.8; g.fillRect(40 + i * 60, h - bh - 30, 42, bh); }
        g.strokeStyle = '#8ff0c8'; g.lineWidth = 5; g.beginPath();
        for (let i = 0; i < 12; i++) { const bh = (0.25 + 0.6 * Math.abs(Math.sin(i * 1.7 + T * 0.25))) * h * 0.8; const x = 61 + i * 60, y = h - bh - 30; i ? g.lineTo(x, y) : g.moveTo(x, y); }
        g.stroke();
      }, Math.floor(T * 6));
    },
  };
}


// ---------------------------------------------------------------- SPACE FAMILY
// A topic about orbit, satellites, rockets or a planet must not sit in the boardroom. These four sets are
// built to the same contract as the rest and carry the same cast hooks (none placed: a space shot is the
// object and the sky), so a space film reads as a space film.
function starField(scene, n, seed = 5) {
  const R = rng(seed);
  const g = new THREE.BufferGeometry();
  const pos = new Float32Array(n * 3), col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    pos[i * 3] = (R() - 0.5) * 26; pos[i * 3 + 1] = (R() - 0.5) * 16; pos[i * 3 + 2] = -2 - R() * 22;
    const w = 0.55 + R() * 0.45, warm = R() > 0.8;
    col[i * 3] = w; col[i * 3 + 1] = warm ? w * 0.88 : w; col[i * 3 + 2] = warm ? w * 0.7 : w;
  }
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const m = new THREE.PointsMaterial({ size: 0.06, vertexColors: true, transparent: true, opacity: 0.95, sizeAttenuation: true });
  const pts = new THREE.Points(g, m); scene.add(pts);
  return pts;
}
function satellite(scene, pos, scale = 1) {
  const g = new THREE.Group(); g.position.set(...pos); g.scale.setScalar(scale); scene.add(g);
  g.add(box(0.5, 0.5, 0.5, 0xe8e2d2, [0, 0, 0], { outline: 0.012 }));
  g.add(box(1.5, 0.06, 0.62, 0x3f6fc4, [-1.05, 0, 0], { outline: 0.01 }));
  g.add(box(1.5, 0.06, 0.62, 0x3f6fc4, [1.05, 0, 0], { outline: 0.01 }));
  g.add(box(0.1, 0.1, 0.1, 0xffd34a, [0, 0.32, 0], { outline: 0.006 }));
  const dish = new THREE.Mesh(new THREE.SphereGeometry(0.26, 16, 12, 0, Math.PI * 2, 0, Math.PI / 2.4), mat(0xe8e2d2));
  dish.rotation.x = Math.PI; dish.position.set(0, -0.32, 0); g.add(dish);
  return g;
}
export function makeOrbit(cfg = {}, ctx) {
  const scene = new THREE.Scene();
  starField(scene, 1100, 9);
  const earth = new THREE.Mesh(new THREE.SphereGeometry(7.2, 48, 36), mat(0x1d4f7a, { emissive: 0x0b2036 }));
  earth.position.set(-1.2, -7.4, -5.5); scene.add(earth);
  const atmo = new THREE.Mesh(new THREE.SphereGeometry(7.45, 48, 36), basic(0x78dcff, { transparent: true, opacity: 0.14 }));
  atmo.position.copy(earth.position); scene.add(atmo);
  const sats = [];
  for (let i = 0; i < 7; i++) sats.push(satellite(scene, [(i - 3) * 1.35, 0.9 + Math.sin(i) * 0.5, -1.6 - (i % 3) * 1.1], 0.5 + (i % 3) * 0.12));
  scene.add(new THREE.HemisphereLight(0xc8d8f0, 0x141c2c, 1.15));
  scene.add(new THREE.DirectionalLight(0xffffff, 1.6).translateX(4).translateY(5).translateZ(4));
  scene.add(pointLight(0xfff0d0, 3.0, 30, [5, 6, 4]));
  const F = fgSet(scene, FG_PRO.orbit);
  { const g = F.groups.orbitFgLimb; g.add(plane(9, 3.2, basic(0x0b1220, { transparent: true, opacity: 0.85 }), [0, -2.4, 1.6])); }
  return {
    scene, setFg: F.set, fgGroups: Object.keys(F.groups), cards: [],
    update(st) {
      const T = st.T;
      earth.rotation.y = T * 0.05;
      sats.forEach((s, i) => { s.position.x += Math.sin(T * 0.25 + i) * 0.0016; s.rotation.y = T * 0.2 + i; });
    },
  };
}
export function makeSatellite(cfg = {}, ctx) {
  const scene = new THREE.Scene();
  starField(scene, 900, 13);
  const hero = satellite(scene, [0.1, 0.75, -1.1], 1.9);
  hero.rotation.set(0.18, -0.5, 0.08);
  const earthEdge = new THREE.Mesh(new THREE.SphereGeometry(9.5, 40, 28), mat(0x24597f, { emissive: 0x0a1a2a }));
  earthEdge.position.set(2.6, -10.2, -6.0); scene.add(earthEdge);
  scene.add(new THREE.HemisphereLight(0xc8d8f0, 0x141c2c, 1.1));
  scene.add(new THREE.DirectionalLight(0xffffff, 1.7).translateX(-4).translateY(5).translateZ(3));
  scene.add(pointLight(0xfff0d0, 3.0, 22, [-4, 5, 3]));
  const F = fgSet(scene, FG_PRO.satellite);
  { const g = F.groups.satPanelFg; g.add(box(1.1, 0.06, 0.4, 0x2b4a86, [1.5, -0.9, 1.2], { outline: 0.012 })); }
  return {
    scene, setFg: F.set, fgGroups: Object.keys(F.groups), cards: [],
    update(st) { hero.rotation.y = -0.5 + Math.sin(st.T * 0.3) * 0.12; },
  };
}
export function makeRocket(cfg = {}, ctx) {
  const scene = new THREE.Scene();
  starField(scene, 600, 21);
  // The vehicle is drawn, not assembled from primitives: a stack of boxes at this camera distance read as a
  // pale rectangle. The canvas gives a real silhouette (nose cone, body, fins, plume) plus the gantry beside
  // it, in the same ink-and-flat-fill language as the rest of the film.
  const ct = canvasTex(768, 1024, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    const ink = '#141014', paper = '#f1ebdd', red = '#e2452f', steel = '#5a5f6b', gantry = '#9aa4b0';
    const line = (x1, y1, x2, y2, lw, col) => { g.beginPath(); g.lineWidth = lw; g.strokeStyle = col || ink; g.lineCap = 'round'; g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke(); };
    const gx = w * 0.26, gw = 42;
    const cx = w * 0.60, bodyW = 132, top = h * 0.20, bot = h * 0.80;
    // gantry: two steel uprights, cross-braces and an arm reaching the vehicle, drawn light so it
    // reads against the starfield instead of disappearing into it
    line(gx - gw, h * 0.13, gx - gw, h * 0.94, 9, gantry);
    line(gx + gw, h * 0.13, gx + gw, h * 0.94, 9, gantry);
    for (let i = 0; i < 9; i++) {
      const y = h * (0.15 + i * 0.09);
      line(gx - gw, y, gx + gw, y, 6, gantry);
      line(gx - gw, y, gx + gw, y + h * 0.09, 4, gantry);
      line(gx + gw, y, gx - gw, y + h * 0.09, 4, gantry);
    }
    line(gx + gw, h * 0.30, cx - bodyW / 2 - 2, h * 0.34, 7, gantry);
    line(gx + gw, h * 0.13, gx + gw + 30, h * 0.13, 7, gantry);
    g.beginPath();
    g.moveTo(cx - bodyW / 2, bot); g.lineTo(cx - bodyW / 2, top + 150);
    g.lineTo(cx + bodyW / 2, top + 150); g.lineTo(cx + bodyW / 2, bot); g.closePath();
    g.fillStyle = paper; g.fill(); g.lineWidth = 7; g.strokeStyle = ink; g.stroke();
    g.beginPath();
    g.moveTo(cx - bodyW / 2, top + 150); g.lineTo(cx, top); g.lineTo(cx + bodyW / 2, top + 150); g.closePath();
    g.fillStyle = red; g.fill(); g.lineWidth = 7; g.strokeStyle = ink; g.stroke();
    for (const sgn of [-1, 1]) {
      g.beginPath();
      g.moveTo(cx + sgn * bodyW / 2, bot - 170);
      g.lineTo(cx + sgn * (bodyW / 2 + 78), bot + 10);
      g.lineTo(cx + sgn * bodyW / 2, bot + 10);
      g.closePath();
      g.fillStyle = red; g.fill(); g.lineWidth = 7; g.strokeStyle = ink; g.stroke();
    }
    g.fillStyle = steel; g.fillRect(cx - bodyW / 2 + 14, top + 196, bodyW - 28, 16);
    g.beginPath(); g.arc(cx, top + 260, 22, 0, Math.PI * 2); g.fillStyle = '#78dcff'; g.fill();
    g.lineWidth = 6; g.strokeStyle = ink; g.stroke();
    g.beginPath();
    g.moveTo(cx - bodyW / 2 + 10, bot);
    g.quadraticCurveTo(cx - 34, bot + 120, cx, bot + 210);
    g.quadraticCurveTo(cx + 34, bot + 120, cx + bodyW / 2 - 10, bot);
    g.closePath();
    const grd = g.createLinearGradient(0, bot, 0, bot + 210);
    grd.addColorStop(0, '#ffd34a'); grd.addColorStop(1, '#e2452f');
    g.fillStyle = grd; g.fill(); g.lineWidth = 6; g.strokeStyle = ink; g.stroke();
  }, {});
  const m = basic(0xffffff, { map: ct.tex, transparent: true });
  scene.add(plane(3.4, 4.5, m, [0.15, 0.55, -1.0]));
  scene.add(box(4.6, 0.2, 1.9, 0x2a2a30, [0, -1.75, -1.0], { outline: 0.01 }));
  const smoke = cityBokeh(scene, 10, 7, [-1.8, 1.8, -1.3, -0.7, -1.6, -0.5]);
  scene.add(new THREE.HemisphereLight(0xc8d8f0, 0x1a1410, 1.1));
  scene.add(new THREE.DirectionalLight(0xffffff, 1.2).translateX(3).translateY(4).translateZ(4));
  scene.add(pointLight(0xffb347, 2.2, 12, [0, -1.2, -0.4]));
  const F = fgSet(scene, FG_PRO.rocket);
  { const g = F.groups.rocketFgPad; g.add(box(2.0, 0.1, 0.6, 0x1f1f24, [0, -1.9, 0.5], { outline: 0.008 })); }
  return {
    scene, setFg: F.set, fgGroups: Object.keys(F.groups), cards: [],
    update(st) { smoke(st.T); },
  };
}
export function makeEarth(cfg = {}, ctx) {
  const scene = new THREE.Scene();
  starField(scene, 700, 31);
  const globe = new THREE.Group(); globe.position.set(0.4, 0.6, -2.2); scene.add(globe);
  const land = canvasTex(512, 256, (g, w, h) => {
    const R = rng(77);
    g.fillStyle = '#1d5c88'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 26; i++) {
      g.beginPath();
      const cx = R() * w, cy = h * 0.15 + R() * h * 0.7, rr = 14 + R() * 46;
      for (let k = 0; k <= 12; k++) {
        const a = (k / 12) * Math.PI * 2, rad = rr * (0.6 + R() * 0.6);
        const x = cx + Math.cos(a) * rad * 1.5, y = cy + Math.sin(a) * rad * 0.7;
        k ? g.lineTo(x, y) : g.moveTo(x, y);
      }
      g.closePath(); g.fillStyle = R() > 0.45 ? '#2f7a4a' : '#6f6a3a'; g.fill();
    }
  }, {});
  const globeMat = basic(0xffffff, { map: land.tex });
  globe.add(new THREE.Mesh(new THREE.SphereGeometry(1.55, 40, 30), globeMat));
  for (let i = 0; i < 9; i++) {
    const lat = -1.1 + i * 0.26;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(Math.cos(lat) * 1.56, 0.006, 6, 48), basic(0x9fd8ff, { transparent: true, opacity: 0.35 }));
    ring.rotation.x = Math.PI / 2; ring.position.y = Math.sin(lat) * 1.56; globe.add(ring);
  }
  const halo = new THREE.Mesh(new THREE.SphereGeometry(1.68, 36, 26), basic(0x78dcff, { transparent: true, opacity: 0.1 }));
  globe.add(halo);
  scene.add(new THREE.HemisphereLight(0xc8d8f0, 0x101826, 1.05));
  scene.add(new THREE.DirectionalLight(0xffffff, 1.9).translateX(-4).translateY(3.5).translateZ(3));
  scene.add(pointLight(0xfff0d0, 2.8, 18, [-4, 3.5, 3]));
  const F = fgSet(scene, FG_PRO.earth);
  { const g = F.groups.earthFgArc; g.add(plane(8, 2.4, basic(0x060a12, { transparent: true, opacity: 0.9 }), [0, -2.6, 1.2])); }
  return {
    scene, setFg: F.set, fgGroups: Object.keys(F.groups), cards: [],
    update(st) { globe.rotation.y = st.T * 0.12; },
  };
}

export const PRO_SETS = { boardroom: makeBoardroom, vault: makeVault, stage: makeStage, restaurant: makeRestaurant,
  map_room: makeMapRoom, orbit: makeOrbit, satellite: makeSatellite, rocket: makeRocket, earth: makeEarth };
