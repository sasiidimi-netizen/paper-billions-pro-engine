// WORKSHOP: one bench room that reads as a factory floor, a dial floor, a watch atelier, a paint bench or a
// line of workbenches, depending on what the sentence names. Long bench with a row of dials, gauges and small
// parts; a second bench with paint pots, brushes and tools; a tool board and a gauge panel on the wall; three
// background figures behind; hanging work lamps. No words are invented anywhere in this room: a label that the
// film has not declared is drawn as a content bar, never as a made-up word.
// cfg: {
//   dials: 6                how many dials stand on the long bench
//   paint: true             the second bench carries paint pots and brushes (false: tools only)
//   sign: ""                a wall sign, from the film's own cfg (blank = a painted panel with no word on it)
//   cast: { castId: { pos, worldH } }
// }
// foregrounds (shot "fg"): none (the benches are in the room, not in front of the lens)
import * as THREE from 'three';
import { mat, basic, box, cyl, plane, canvasTex, glow, pointLight } from '../toon.js';
import { rng, clamp } from '../util.js';
import { INKC, FONT, paint, placeCast } from './common.js';

// a dial face: ticks around a half circle and a needle at the angle the frame asks for. The number under the
// needle is the film's business, so the face carries no digits of its own.
function dialFace(seed, accent) {
  return canvasTex(160, 160, (g, w, h) => {
    g.fillStyle = '#efe7d6'; g.beginPath(); g.arc(80, 80, 74, 0, Math.PI * 2); g.fill();
    g.strokeStyle = INKC; g.lineWidth = 7; g.stroke();
    for (let i = 0; i <= 10; i++) {
      const a = Math.PI * (0.75 + 1.5 * i / 10);
      const r0 = i % 5 === 0 ? 46 : 56;
      g.lineWidth = i % 5 === 0 ? 6 : 3;
      g.beginPath(); g.moveTo(80 + Math.cos(a) * r0, 80 + Math.sin(a) * r0);
      g.lineTo(80 + Math.cos(a) * 66, 80 + Math.sin(a) * 66); g.stroke();
    }
    g.strokeStyle = accent; g.lineWidth = 6; g.beginPath(); g.moveTo(80, 80);
    const a0 = Math.PI * (0.75 + 1.5 * ((seed * 0.37) % 1));
    g.lineTo(80 + Math.cos(a0) * 52, 80 + Math.sin(a0) * 52); g.stroke();
    g.fillStyle = INKC; g.beginPath(); g.arc(80, 80, 7, 0, Math.PI * 2); g.fill();
  });
}

export function makeWorkshop(cfg = {}, ctx) {
  const N = Math.max(2, cfg.dials ?? 6);
  const R = rng(71);
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0x0b0a09, 4.5, 13);
  // ---- the room: concrete floor, riveted steel wall, a strip of high windows with daylight in it
  const floorT = canvasTex(512, 512, (g, w, h) => paint(g, w, h, '#3b3730', { top: '#443f37', bottom: '#2e2a24', seed: 4, strokes: 0 }));
  scene.add(plane(16, 14, mat(0xffffff, { map: floorT.tex }), [0, 0, -2], [-Math.PI / 2, 0, 0]));
  const wallT = canvasTex(512, 512, (g, w, h) => {
    // a wall that reads as a surface: a value clearly above the floor, seams every panel, a rivet at each
    // corner of every panel, and a little grime under the seams so the panels are not flat cards
    paint(g, w, h, '#5b646d', { top: '#67717b', bottom: '#4d555d', seed: 12, strokes: 0 });
    for (let y = 0; y < h; y += 128) {
      g.fillStyle = 'rgba(0,0,0,0.30)'; g.fillRect(0, y, w, 6);
      g.fillStyle = 'rgba(255,255,255,0.10)'; g.fillRect(0, y + 6, w, 3);
      g.fillStyle = 'rgba(0,0,0,0.12)'; g.fillRect(0, y + 9, w, 10);
    }
    for (let x = 0; x < w; x += 128) { g.fillStyle = 'rgba(0,0,0,0.22)'; g.fillRect(x, 0, 5, h); g.fillStyle = 'rgba(255,255,255,0.07)'; g.fillRect(x + 5, 0, 2, h); }
    for (let x = 14; x < w; x += 128) for (let y = 14; y < h; y += 128) {
      g.fillStyle = 'rgba(255,255,255,0.22)'; g.beginPath(); g.arc(x, y, 4, 0, Math.PI * 2); g.fill();
      g.fillStyle = 'rgba(0,0,0,0.35)'; g.beginPath(); g.arc(x + 1.5, y + 2, 3, 0, Math.PI * 2); g.fill();
    }
  }, { repeat: [4, 2] });
  // the room is sealed: the back wall is far wider and taller than any camera preset can see, and two side
  // walls and a ceiling close the box. A wall that stops short of the frame edge leaves the render's own
  // background showing through the gap as a dark blue patch, which reads as a hole in the building.
  scene.add(plane(26, 9.0, mat(0xffffff, { map: wallT.tex }), [0, 4.4, -3.4]));
  const sideT = canvasTex(512, 512, (g, w, h) => {
    paint(g, w, h, '#4e565e', { top: '#575f68', bottom: '#414850', seed: 21, strokes: 0 });
    for (let y = 0; y < h; y += 128) { g.fillStyle = 'rgba(0,0,0,0.26)'; g.fillRect(0, y, w, 5); }
    for (let x = 0; x < w; x += 128) { g.fillStyle = 'rgba(0,0,0,0.20)'; g.fillRect(x, 0, 4, h); }
  }, { repeat: [3, 2] });
  for (const sx of [-1, 1]) {
    const wl = plane(14, 9.0, mat(0xffffff, { map: sideT.tex }), [sx * 5.0, 4.4, -2.0]);
    wl.rotation.y = sx * -Math.PI / 2; scene.add(wl);
  }
  const ceil = plane(26, 14, mat(0x2f353b), [0, 5.1, -2.0]);
  ceil.rotation.x = Math.PI / 2; scene.add(ceil);
  const win = canvasTex(1024, 128, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#7fa6c8'); gr.addColorStop(1, '#d8c49a');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(30,34,40,0.9)'; for (let x = 0; x < w; x += 128) g.fillRect(x, 0, 16, h);
    g.fillStyle = 'rgba(30,34,40,0.9)'; g.fillRect(0, 0, w, 12); g.fillRect(0, h - 12, w, 12);
  });
  scene.add(plane(7.4, 0.62, basic(0xdddddd, { map: win.tex }), [0, 3.05, -3.36]));
  scene.add(box(7.6, 0.09, 0.14, 0x1b1e21, [0, 3.42, -3.32], { outline: 0.01 }));
  // ---- the wall: a tool board with the tools hung on it, and a gauge panel above the long bench
  scene.add(box(2.0, 1.1, 0.05, 0x3b3128, [-1.9, 2.05, -3.3], { outline: 0.012 }));
  for (let i = 0; i < 7; i++) {
    const x = -2.75 + i * 0.28, len = 0.30 + R() * 0.26;
    scene.add(box(0.045, len, 0.035, [0x9aa3ad, 0xb0894a, 0x7d8894][i % 3], [x, 2.3 - len / 2, -3.26], { outline: 0.006 }));
    scene.add(box(0.10, 0.09, 0.04, 0x2a2c30, [x, 2.36, -3.26], { outline: 0.006 }));
  }
  scene.add(box(1.9, 0.62, 0.06, 0x22262a, [1.6, 2.15, -3.3], { outline: 0.012 }));
  for (let i = 0; i < 5; i++) {
    const d = new THREE.Mesh(new THREE.CircleGeometry(0.10, 24), basic(0xffffff, { map: dialFace(i + 2, '#c0392b').tex }));
    d.position.set(0.95 + i * 0.32, 2.15, -3.26); scene.add(d);
  }
  if (cfg.sign) {
    const st = canvasTex(1024, 160, (g, w, h) => { g.clearRect(0, 0, w, h); g.fillStyle = '#e2bd6e'; g.font = `96px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(cfg.sign).toUpperCase(), w / 2, h / 2); });
    scene.add(plane(2.2, 0.34, basic(0xffffff, { map: st.tex }), [0.1, 2.95, -3.3]));
  }
  // ---- bench A: the long bench, a row of dials, small parts, a vice and an inspection lamp
  const BZ = -1.15, BH = 0.9, BW = 4.6;
  scene.add(box(BW, 0.10, 0.78, 0x6a4a30, [0, BH, BZ], { outline: 0.014 }));
  for (const x of [-BW / 2 + 0.22, -0.6, 0.6, BW / 2 - 0.22]) {
    scene.add(box(0.09, BH, 0.09, 0x3a3a3e, [x, 0, BZ - 0.26], { outline: 0.008 }));
    scene.add(box(0.09, BH, 0.09, 0x3a3a3e, [x, 0, BZ + 0.26], { outline: 0.008 }));
  }
  scene.add(box(BW - 0.2, 0.06, 0.7, 0x4a3a2a, [0, 0.24, BZ], { outline: 0.008 }));
  // a back board on the long bench: without it the crew behind it read as heads over a gap with their bodies
  // showing through the open shelf, which looks like two people standing in the bench
  scene.add(box(BW - 0.1, 0.62, 0.05, 0x53402e, [0, 0.58, BZ - 0.33], { outline: 0.01 }));
  // a low front rail, not a full board: it closes the bottom of the bench frame (where the crew's legs showed
  // through) without turning the bench into a wall across the room
  scene.add(box(BW - 0.1, 0.34, 0.05, 0x5c472f, [0, 0.41, BZ + 0.33], { outline: 0.01 }));
  const dials = [];
  for (let i = 0; i < N; i++) {
    const x = -1.5 + i * (3.0 / Math.max(1, N - 1));
    scene.add(cyl(0.075, 0.085, 0.10, 0x2f3236, [x, BH + 0.05, BZ + 0.12], { outline: 0.006 }));
    const face = new THREE.Mesh(new THREE.CircleGeometry(0.086, 24), basic(0xffffff, { map: dialFace(i * 1.7 + 3, i % 2 ? '#c0392b' : '#2f6fd0').tex }));
    face.position.set(x, BH + 0.105, BZ + 0.12); face.rotation.x = -0.5; scene.add(face);
    dials.push(face);
  }
  for (let i = 0; i < 5; i++) scene.add(box(0.14, 0.10, 0.16, [0x8a6a3a, 0x4a6a8a, 0x7a4a4a, 0x5a7a5a, 0x6a6a7a][i], [-1.95 + i * 0.22, BH + 0.05, BZ + 0.16], { outline: 0.005 }));
  scene.add(box(0.30, 0.16, 0.24, 0x3d4145, [1.85, BH + 0.08, BZ + 0.14], { outline: 0.008 }));
  scene.add(box(0.10, 0.30, 0.10, 0x50565c, [1.85, BH + 0.20, BZ + 0.14], { outline: 0.006 }));
  const lampArm = cyl(0.02, 0.02, 0.5, 0x6a6f75, [1.15, BH + 0.25, BZ + 0.18], { outline: 0.005 }); lampArm.rotation.z = 0.3; scene.add(lampArm);
  const lampHead = cyl(0.09, 0.13, 0.12, 0x8a9096, [0.95, BH + 0.48, BZ + 0.18], { outline: 0.008 }); scene.add(lampHead);
  scene.add(glow(0xffd9a0, 0.7, [0.95, BH + 0.40, BZ + 0.18], 0.8));
  scene.add(pointLight(0xffc98a, 2.6, 3.4, [0.95, BH + 0.44, BZ + 0.2]));
  // ---- bench B: the paint and tool bench, closer to the lens
  const CZ = 0.55, CH2 = 0.86;
  scene.add(box(1.9, 0.09, 0.66, 0x6a4a30, [-1.75, CH2, CZ], { outline: 0.012 }));
  for (const x of [-2.6, -0.95]) { scene.add(box(0.08, CH2, 0.08, 0x3a3a3e, [x, 0, CZ - 0.22], { outline: 0.007 })); scene.add(box(0.08, CH2, 0.08, 0x3a3a3e, [x, 0, CZ + 0.22], { outline: 0.007 })); }
  const pots = [0xd94f3a, 0xe0b23a, 0x3a7ad9, 0x3aa06a];
  for (let i = 0; i < (cfg.paint === false ? 0 : 4); i++) {
    scene.add(cyl(0.06, 0.055, 0.11, pots[i], [-2.35 + i * 0.17, CH2 + 0.06, CZ + 0.05], { outline: 0.006 }));
    scene.add(cyl(0.062, 0.062, 0.012, 0xf0ead8, [-2.35 + i * 0.17, CH2 + 0.12, CZ + 0.05], { outline: 0.004 }));
  }
  scene.add(cyl(0.075, 0.07, 0.16, 0x8a9298, [-1.55, CH2 + 0.08, CZ + 0.04], { outline: 0.007 }));
  for (let i = 0; i < 5; i++) {
    const b = cyl(0.008, 0.006, 0.34, [0xc9a24a, 0x8a4a2a, 0xd0d0c8, 0xb03a3a, 0x3a6a8a][i], [-1.60 + i * 0.028, CH2 + 0.24, CZ + 0.04], { outline: 0 });
    b.rotation.z = (i - 2) * 0.06; scene.add(b);
  }
  const swatch = canvasTex(256, 160, (g, w, h) => {
    g.fillStyle = '#efe7d6'; g.fillRect(0, 0, w, h); g.strokeStyle = INKC; g.lineWidth = 6; g.strokeRect(3, 3, w - 6, h - 6);
    for (let i = 0; i < 4; i++) for (let j = 0; j < 2; j++) { g.fillStyle = pots[(i + j) % 4]; g.fillRect(18 + i * 58, 18 + j * 66, 44, 50); }
  });
  scene.add(plane(0.46, 0.30, basic(0xffffff, { map: swatch.tex }), [-1.15, CH2 + 0.05, CZ - 0.02], [-1.15, 0, 0]));
  scene.add(box(0.5, 0.02, 0.32, 0x4a4a4e, [-1.15, CH2 + 0.06, CZ + 0.02], { outline: 0.005 }));
  // ---- hanging work lamps over the benches
  for (const x of [-1.5, 1.4]) {
    scene.add(cyl(0.006, 0.006, 0.9, 0x2a2a2e, [x, 3.55, -1.3], { outline: 0 }));
    const sh = cyl(0.10, 0.22, 0.18, 0x2f3438, [x, 3.05, -1.3], { outline: 0.01 }); scene.add(sh);
    scene.add(glow(0xffce8a, 0.8, [x, 2.96, -1.3], 0.9));
    scene.add(pointLight(0xffc27a, 3.2, 5.5, [x, 2.9, -1.3]));
  }
  // the lamps pool on the floor: two soft ellipses of warm light under the benches, so the ground the film
  // stands on is lit rather than a void under the furniture
  for (const [x, z, w2] of [[-1.5, -0.7, 3.2], [1.4, -0.6, 3.0], [0.2, 1.2, 2.6]]) {
    const pool = canvasTex(256, 256, (g, w, h) => {
      g.clearRect(0, 0, w, h);
      const gr = g.createRadialGradient(128, 128, 8, 128, 128, 128);
      gr.addColorStop(0, 'rgba(255,206,140,0.55)'); gr.addColorStop(0.55, 'rgba(255,186,110,0.22)');
      gr.addColorStop(1, 'rgba(255,170,90,0)');
      g.fillStyle = gr; g.fillRect(0, 0, w, h);
    });
    const p = new THREE.Mesh(new THREE.PlaneGeometry(w2, w2 * 0.72), new THREE.MeshBasicMaterial({ map: pool.tex, transparent: true, depthWrite: false, toneMapped: false }));
    p.rotation.x = -Math.PI / 2; p.position.set(x, 0.012, z); scene.add(p);
  }
  scene.add(new THREE.HemisphereLight(0x8a93a2, 0x3a3228, 0.72));
  // a soft fill from the lens side: a room lit only by practicals reads as a black void below the benches
  scene.add(pointLight(0xa8bcd6, 1.5, 9, [0, 2.2, 2.6]));
  // ---- the crew behind the benches: three background figures, so the room is worked in, not empty
  // no scenery crew in this room. Three background cards were tried and dropped: behind the bench they cleared
  // only the top of the head above the bench line and read as pale half-heads sitting on the bench, and in
  // front of it they read as heads at the lens. The room is worked in by the benches, the pots and the lamps,
  // and the film's own cast stands in it when the beat names someone. A person the sentence names is placed by
  // the briefs stage, not by the set.
  const cards = placeCast(scene, ctx, cfg.cast ?? {});
  return {
    scene, cards,
    update(st) {
      const T = st.T;
      // a dial needle that never moves is a prop; these creep on their own clock, slowly and out of step
      for (let i = 0; i < dials.length; i++) dials[i].rotation.z = Math.sin(T * 0.5 + i * 1.3) * 0.05;
    },
  };
}
