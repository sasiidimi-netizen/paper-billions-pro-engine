// SIGNS - words painted onto a surface, never floated in an empty box.
//
// The reference film never shows a label hanging in space: a name is painted on a tank plate, a clipboard, a
// plaque, a banner, a sail, a crate stencil. This module draws that surface. It takes 1-4 words plus the unit
// the script declared and returns a plane you parent to a prop, so the label is part of the object it names.
//
//   const plate = makeSign('ONGC - CRUDE', { w: 1.2, h: 0.28, bg: '#e8e0cc' });
//   plate.position.set(0, 1.1, 0.26); tank.add(plate);
//
// A label longer than four words is refused rather than shrunk: a sign that has to shrink to fit is not a sign.
import * as THREE from 'three';

const INK = '#221a14';
const PAPER = '#f2e9d6';

function face(text, { px = 640, hpx = 160, ink = INK, bg = null, weight = 700, align = 'center', caps = true } = {}) {
  const c = document.createElement('canvas');
  c.width = px; c.height = hpx;
  const g = c.getContext('2d');
  if (bg) { g.fillStyle = bg; g.fillRect(0, 0, c.width, c.height); }
  const s = caps ? String(text).toUpperCase() : String(text);
  g.fillStyle = ink; g.textBaseline = 'middle'; g.textAlign = align === 'left' ? 'left' : 'center';
  let size = Math.round(hpx * 0.58);
  const x = align === 'left' ? c.width * 0.045 : c.width / 2;
  for (; size > 10; size -= 2) {
    g.font = `${weight} ${size}px "Helvetica Neue", Arial, sans-serif`;
    if (g.measureText(s).width <= c.width * 0.9) break;
  }
  g.fillText(s, x, c.height * 0.56);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  return tex;
}

export function makeSign(text, { w = 0.9, h = 0.22, ink = INK, bg = null, weight = 700, align = 'center',
  caps = true, px = 640, hpx = 160, opacity = 1 } = {}) {
  // a dash or a slash is punctuation, not a word: 'NETFLIX - DVD BY MAIL' is four words
  const words = String(text || '').trim().split(/\s+/).filter((w) => w && !/^[-\/|]+$/.test(w));
  if (!words.length) throw new Error('sign: empty label');
  if (words.length > 4) throw new Error(`sign: "${text}" is ${words.length} words - a painted sign carries 1 to 4`);
  const tex = face(words.join(' '), { px, hpx, ink, bg, weight, align, caps });
  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: !bg, opacity, toneMapped: false, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  mesh.userData.sign = words.join(' ');
  return mesh;
}

// a sign hung on a wall or a post: the board behind it, the sign on the board
export function signBoard(text, { w = 1.1, h = 0.34, post = true, board = 0x3a2a1c, ink = INK, bg = PAPER } = {}) {
  const g = new THREE.Group();
  const back = new THREE.Mesh(new THREE.BoxGeometry(w * 1.08, h * 1.25, 0.04),
    new THREE.MeshBasicMaterial({ color: board, toneMapped: false }));
  g.add(back);
  const s = makeSign(text, { w, h, ink, bg });
  s.position.z = 0.025;
  g.add(s);
  if (post) {
    const p = new THREE.Mesh(new THREE.BoxGeometry(0.06, h * 1.6, 0.06), new THREE.MeshBasicMaterial({ color: board, toneMapped: false }));
    p.position.y = -h * 1.35;
    g.add(p);
  }
  return g;
}

// a label the script declared: {label, value, unit} -> the words a sign shows
export function labelWords(decl) {
  if (!decl) return '';
  const label = String(decl.label ?? decl.name ?? '').trim();
  const value = decl.value ?? decl.v ?? '';
  const unit = String(decl.unit ?? decl.u ?? '').trim();
  const v = value === '' || value == null ? '' : String(value);
  const words = [label, v && unit ? `${v} ${unit}` : v].filter(Boolean).join(' ').trim();
  return words.split(/\s+/).slice(0, 4).join(' ');
}

// Place the labels a script declared. A sign goes on the surface behind the action - a wall plaque, a board
// over a door, a plate on a tank - never in an empty box over the picture. The briefs pass
// cfg.signs = [{text, x, y, z, w, h, rotY, board}]; anything left out lands on the back wall.
export function placeSigns(list) {
  const g = new THREE.Group();
  for (const s of [].concat(list || [])) {
    const text = s.text || s.label || '';
    if (!text) continue;
    const w = s.w ?? 1.2, h = s.h ?? 0.3;
    const sign = s.board === false ? makeSign(text, { w, h, ink: s.ink, bg: s.bg })
      : signBoard(text, { w, h, post: s.post !== false, board: s.boardColor, ink: s.ink, bg: s.bg });
    sign.userData.setSign = text;          // the geometry check finds set text by this tag
    sign.position.set(s.x ?? 0, s.y ?? 1.55, s.z ?? -2.2);
    sign.rotation.y = s.rotY ?? 0;
    g.add(sign);
  }
  return g;
}
