// 3D set helpers: CEL-SHADED lit materials (MeshToonMaterial with a hard 3-step ramp, so walls, desks, racks and props get the
// flat two-tone shading the characters have), boxes with an inked outline (inverted hull; the screen-space brush ink pass in
// main.js draws the rest), canvas textures, glow sprites.
import * as THREE from 'three';

export const INK = 0x050406;   // same black the card draws its own lines with: 0x121014 measured 4.6/255 after the grade
export const inkMat = new THREE.MeshBasicMaterial({ color: INK, side: THREE.BackSide });
// the cel ramp: shadow tone, a narrow mid band, lit tone (nearest filtering = hard terminators)
const ramp = (() => { // the shadow band carries the object's colour, not just its silhouette: at 92 a shadowed face rendered as a hole
// with an outline round it, which is what makes a dark chair read as a wireframe. 132 keeps the cel step and lets
// every set's fill show through the shadow.
  const d = new Uint8Array([132, 132, 132, 255, 196, 196, 196, 255, 255, 255, 255, 255]); const t = new THREE.DataTexture(d, 3, 1, THREE.RGBAFormat); t.minFilter = t.magFilter = THREE.NearestFilter; t.generateMipmaps = false; t.needsUpdate = true; return t; })();
export const CEL_RAMP = ramp;

export function mat(color, o = {}) {
  return new THREE.MeshToonMaterial({ color, gradientMap: ramp, emissive: o.emissive ?? 0x000000, emissiveIntensity: o.ei ?? 1, map: o.map ?? null, emissiveMap: o.emissiveMap ?? null, transparent: !!o.transparent, opacity: o.opacity ?? 1 });
}
// No object face may render as a hole. A colour darker than the face floor is lifted toward white until its
// brightest channel reaches the floor, so a dark chair shows its own colour and its outline is the edge of a
// shape you can already see. Lamps, screens and fire pass their own materials and are not touched.
const FACE_FLOOR = 0.45;
export function liftFace(c) {
  if (typeof c !== 'number') return c;
  const r = (c >> 16) & 255, g = (c >> 8) & 255, b = c & 255;
  const l = Math.max(r, g, b) / 255;
  if (l >= FACE_FLOOR || l < 0.004) return c;
  const k = FACE_FLOOR / l, cl = (v) => Math.min(255, Math.round(v * k));
  return (cl(r) << 16) | (cl(g) << 8) | cl(b);
}
export function basic(color, o = {}) {
  return new THREE.MeshBasicMaterial({ color, map: o.map ?? null, transparent: !!o.transparent, opacity: o.opacity ?? 1, depthWrite: o.depthWrite ?? true, side: o.side ?? THREE.FrontSide, toneMapped: false, blending: o.add ? THREE.AdditiveBlending : THREE.NormalBlending });
}

// ---- FLAT ELEVATION. The reference is drawn as though every box faces the camera square on: a front face and a top
// face, and no side. Ours showed a third face, and on a thin object that third face is a 3 px near-black band along the
// bottom and right edge - the slab's own side, unlit, at 35/255 against a 252/255 top. Re-colouring it would keep the
// perspective and only make the error quieter, so the side is not drawn at all.
// This is per object and NOT a lens: a long lens or an orthographic camera would flatten the floor's convergence too, and
// the reference genuinely has converging floor seams. Per object is the only version that can keep one and drop the other.
// An object whose side carries information - a rack seen down an aisle, a stair - asks for its sides back with
// "sides": true, so this is a default with an opt-out and not a deletion.
function quadGeom(quads) {
  const pos = [], nor = [], uv = [];
  for (const q of quads) { for (const v of q.p) pos.push(...v); for (const n of q.n) nor.push(...n); for (const t of q.t) uv.push(...t); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return g;
}
export function flatBoxGeom(w, h, d, grow = 0) {
  const hw = w / 2 + grow, hh = h / 2 + grow, hd = d / 2 + grow;
  const z = [0, 0, 1], y = [0, 1, 0];
  return quadGeom([
    { p: [[-hw, -hh, hd], [hw, -hh, hd], [hw, hh, hd], [-hw, -hh, hd], [hw, hh, hd], [-hw, hh, hd]],
      n: [z, z, z, z, z, z], t: [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]] },
    { p: [[-hw, hh, hd], [hw, hh, hd], [hw, hh, -hd], [-hw, hh, hd], [hw, hh, -hd], [-hw, hh, -hd]],
      n: [y, y, y, y, y, y], t: [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]] },
  ]);
}

// box with outline. pos = centre of the bottom face unless o.center
export function box(w, h, d, material, pos = [0, 0, 0], o = {}) {
  const g = new THREE.Group();
  const sides = o.sides === true;
  const m = new THREE.Mesh(sides ? new THREE.BoxGeometry(w, h, d) : flatBoxGeom(w, h, d),
    typeof material === 'object' && material.isMaterial ? material : mat(liftFace(material), o));
  // a solid form casts by default: a room where nothing casts is a room of stickers. The ink hull is a slightly larger
  // copy of the same box, so it never casts (the shadow would be a bigger silhouette than the drawing).
  m.castShadow = o.cast ?? true; m.receiveShadow = o.receive ?? true;
  g.add(m);
  const t = (o.outline ?? 0.012) * 1.5;
  // THE HULL HAS TO BE THE SAME FORM AS THE MESH. A full box hull around a front-and-top mesh draws the side's outline
  // with nothing inside it - an outline around nothing, which is worse than the band it replaced.
  if (t > 0) { const hull = new THREE.Mesh(sides ? new THREE.BoxGeometry(w + 2 * t, h + 2 * t, d + 2 * t) : flatBoxGeom(w, h, d, t), inkMat); hull.userData.hull = true; hull.castShadow = false; g.add(hull); }
  g.position.set(pos[0], pos[1] + (o.center ? 0 : h / 2), pos[2]);
  g.userData.mesh = m;
  return g;
}
export function cyl(rt, rb, h, material, pos = [0, 0, 0], o = {}) {
  const g = new THREE.Group();
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, o.seg ?? 28, 1, !!o.open), typeof material === 'object' && material.isMaterial ? material : mat(material, o));
  m.castShadow = o.cast ?? true; m.receiveShadow = o.receive ?? true;
  g.add(m);
  const t = (o.outline ?? 0.012) * 1.5;
  if (t > 0) { const hull = new THREE.Mesh(new THREE.CylinderGeometry(rt + t, rb + t, h + 2 * t, o.seg ?? 28, 1, !!o.open), inkMat); hull.userData.hull = true; hull.castShadow = false; g.add(hull); }
  g.position.set(pos[0], pos[1] + h / 2, pos[2]);
  g.userData.mesh = m;
  return g;
}
// a room needs a floor: a wall with air under it is a card, not a room. Every set calls this so the wall meets a
// surface the camera can see, and the desk stands on something.
export function floorPlane(w, d, color, y = 0, o = {}) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat(color, o));
  m.rotation.x = -Math.PI / 2; m.position.set(0, y, 0);
  return m;
}
export function plane(w, h, material, pos = [0, 0, 0], rot = [0, 0, 0]) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), material);
  m.position.set(...pos); m.rotation.set(...rot);
  return m;
}

// a canvas texture you can redraw: ct.draw((g, w, h) => ...)
export function canvasTex(w, h, drawFn, o = {}) {
  const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h;
  const g = canvas.getContext('2d');
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  if (o.repeat) { tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(...o.repeat); }
  const ct = { canvas, g, tex, w, h, key: null, draw(fn, key) { if (key !== undefined && key === ct.key) return; ct.key = key; g.save(); fn(g, w, h); g.restore(); tex.needsUpdate = true; } };
  if (drawFn) ct.draw(drawFn);
  return ct;
}

// ---- surface: paper grain and a two-tone wash for a large flat face -------------------------------------------
// A wall that is one flat tone reads as paper, and the reference never has one. This is the smallest honest break
// that keeps the cel law: the tone does not gradient across the form, it carries a fine grain (the hand-made surface)
// and, if asked, a second tone washed across part of it with a soft edge - a painted backdrop, not a 3D gradient.
export function surfaceTex(baseHex, o = {}) {
  const W = 256, H = 256;
  const ct = canvasTex(W, H, (g) => {
    g.fillStyle = baseHex; g.fillRect(0, 0, W, H);
    const grain = o.grain ?? 0.10;
    if (grain > 0) {
      const n = 2600;
      for (let i = 0; i < n; i++) {
        const x = Math.random() * W, y = Math.random() * H, r = 0.5 + Math.random() * 1.6;
        const a = (Math.random() - 0.5) * grain * 0.55;
        g.fillStyle = a > 0 ? `rgba(255,255,255,${a})` : `rgba(0,0,0,${-a})`;
        g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
      }
    }
    if (o.wash) {
      const y0 = (o.wash.from ?? 0) * H, y1 = (o.wash.to ?? 0.55) * H;
      const grd = g.createLinearGradient(0, y0, 0, y1);
      const a = o.wash.opacity ?? 0.38;
      grd.addColorStop(0, `rgba(${(o.wash.rgb >> 16) & 255},${(o.wash.rgb >> 8) & 255},${o.wash.rgb & 255},0)`);
      grd.addColorStop(0.35, `rgba(${(o.wash.rgb >> 16) & 255},${(o.wash.rgb >> 8) & 255},${o.wash.rgb & 255},${a})`);
      grd.addColorStop(1, `rgba(${(o.wash.rgb >> 16) & 255},${(o.wash.rgb >> 8) & 255},${o.wash.rgb & 255},0)`);
      g.fillStyle = grd; g.fillRect(0, y0, W, y1 - y0);
    }
  });
  return ct.tex;
}
const hexOf = (c) => '#' + (c >>> 0).toString(16).padStart(6, '0');

// soft round glow (fake bokeh / lamp bloom), additive
const glowTexCache = new Map();
export function glowTex(soft = 0.5) {
  if (glowTexCache.has(soft)) return glowTexCache.get(soft);
  const ct = canvasTex(128, 128, (g) => {
    const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(soft, 'rgba(255,255,255,0.55)'); r.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = r; g.fillRect(0, 0, 128, 128);
  });
  glowTexCache.set(soft, ct.tex); return ct.tex;
}
export function glow(color, size, pos, opacity = 0.8, soft = 0.35) {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(soft), color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
  s.scale.set(size, size, 1); s.position.set(...pos);
  return s;
}
// a round disc "bokeh ball" (crisp-edged soft disc) for out-of-focus city lights
export function bokehDisc(color, size, pos, opacity = 0.5) {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(0.8), color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
  s.scale.set(size, size, 1); s.position.set(...pos);
  return s;
}

// ---- contact shadow: a soft dark pool on the floor under a form ------------------------------------------------
// The key light's shadow answers "where is the light", and it can fall out of frame or behind the object. A contact
// pool answers "what is this standing on", which is the question a flat cel fill cannot answer on its own. Additive
// nothing, transparent, depth-write off, drawn a few millimetres above the floor so it never z-fights with it.
const contactTexCache = new Map();
function contactTex(soft = 0.5) {
  if (contactTexCache.has(soft)) return contactTexCache.get(soft);
  const ct = canvasTex(128, 128, (g) => {
    const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    r.addColorStop(0, 'rgba(0,0,0,0.85)');
    r.addColorStop(Math.min(0.9, soft * 0.6), 'rgba(0,0,0,0.55)');
    r.addColorStop(soft, 'rgba(0,0,0,0.18)');
    r.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = r; g.fillRect(0, 0, 128, 128);
  });
  contactTexCache.set(soft, ct.tex); return ct.tex;
}
export function contactShadow(w, d, o = {}) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d),
    new THREE.MeshBasicMaterial({ map: contactTex(o.soft ?? 0.6), transparent: true, opacity: o.opacity ?? 0.55,
      depthWrite: false, toneMapped: false, color: 0x000000 }));
  m.rotation.x = -Math.PI / 2;
  m.position.set(o.x ?? 0, o.y ?? 0.006, o.z ?? 0);
  m.renderOrder = 1;
  m.castShadow = false; m.receiveShadow = false;
  m.userData.contact = true;
  return m;
}

export function pointLight(color, intensity, distance, pos, decay = 1.6) {
  const l = new THREE.PointLight(color, intensity, distance, decay); l.position.set(...pos); return l;
}
