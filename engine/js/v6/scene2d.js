// v6 2D LAYERED SCENE COMPOSER
//
// The v6 engine draws every beat as a 2D illustrated scene on a canvas instead of building a 3D room. The
// reasons are measured, not aesthetic: the 3D films came out at mean luma 0.142 with 43.8% of the picture below
// 0.08 (the gate wants 0.28-0.65 and under 25% dark), the same hard-hat body was reused as every character,
// and any object a beat named had to exist as a 3D model before it could appear.
//
// A scene is data: a background, a midground, a foreground, and the figures. The camera rig moves a transform
// over the whole stack, so a pan, a push, a whip or a Dutch tilt is one matrix and costs nothing. Layers move at
// different rates, which is what makes the parallax read.
//
// Everything here is generic. No room, topic, era or character is named in this file.

export const PALETTE = {
  ink: '#191310',
  paper: '#efe3cf',
  paperDeep: '#d3c1a4',
  wall: '#d9c8a9',
  wallCool: '#d9e2e6',
  floor: '#bb9159',
  floorCool: '#9fa9ad',
  sky: '#cfe3ef',
  skyDeep: '#a8c8dc',
  wood: '#b9803f',
  woodDark: '#8a5a28',
  accent: ['#d4553a', '#3a6ea8', '#e0a534', '#4a8a5a', '#8a4a9a', '#c9762a'],
  skin: ['#f0c9a4', '#e0ab7d', '#c88a58', '#a86a3c', '#7d4a26'],
  hair: ['#241c16', '#4a3524', '#6d4a2a', '#2a2a2e', '#8a7a68'],
  shirt: ['#4a6f96', '#8a5a3a', '#5a7a52', '#7a4a5a', '#3d4a5a', '#a8a06a'],
};

const rnd = (seed) => { let s = seed % 2147483647; if (s <= 0) s += 2147483646; return () => (s = s * 16807 % 2147483647) / 2147483647; };

// ------------------------------------------------------------------ ink and fill
// two weights, not one: the silhouette is drawn heavy and interior detail light, which is the difference between
// an illustration and clipart where every stroke is the same thickness
const OUTER = 9, INNER = 3.5;
function ink(ctx, w = OUTER) { ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.lineWidth = w; ctx.strokeStyle = PALETTE.ink; }
function fillInk(ctx, fill, w = 6) {
  ctx.fillStyle = fill; ctx.fill();
  if (w > 0) { ink(ctx, w); ctx.stroke(); }
}

export function rect(ctx, x, y, w, h, fill, lw = 6) { ctx.beginPath(); ctx.rect(x, y, w, h); fillInk(ctx, fill, lw); }
export function roundRect(ctx, x, y, w, h, r, fill, lw = 6) {
  ctx.beginPath(); ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); fillInk(ctx, fill, lw);
}
export function poly(ctx, pts, fill, lw = 6) {
  ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]);
  for (const p of pts.slice(1)) ctx.lineTo(p[0], p[1]);
  ctx.closePath(); fillInk(ctx, fill, lw);
}

// ------------------------------------------------------------------ a figure, drawn in 2D layers
// The identity comes from a descriptor, so two figures in one shot cannot come out the same unless the
// descriptor is the same - which is the duplicate rule, enforced at the source rather than gated afterwards.
export function figureDescriptor(d = {}) {
  return {
    skin: d.skin ?? PALETTE.skin[0],
    hair: d.hair ?? PALETTE.hair[0],
    hairStyle: d.hairStyle ?? 'short',
    glasses: !!d.glasses,
    shirt: d.shirt ?? PALETTE.shirt[0],
    shirtStyle: d.shirtStyle ?? 'shirt',
    hat: d.hat ?? null,
    hatColor: d.hatColor ?? null,
    build: d.build ?? 1.0,
    moustache: !!d.moustache,
    face: d.face ?? 'oval',
  };
}

export function contactShadow(ctx, x, groundY, h, spread = 1.0) {
  // without this a figure is pasted onto the background; with it they stand in the room. Three ellipses of
  // decreasing alpha read as a soft shadow without needing a blur filter.
  const rx = h * 0.17 * spread, ry = h * 0.028 * spread;
  for (const [k, a] of [[1.0, 0.10], [0.72, 0.12], [0.45, 0.14]]) {
    ctx.beginPath(); ctx.ellipse(x, groundY, rx * k, ry * k, 0, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(24,16,10,${a})`; ctx.fill();
  }
}

// ------------------------------------------------------------------ silhouettes and idle poses
// The descriptor count was never the ceiling: one body with many heads is one person in many hats. A silhouette
// is a shape of body - how wide the shoulders are, how much the torso tapers to the waist, how thick the legs are
// - and a pose is what that body is doing while it waits. Both are DATA, like props: adding a silhouette is an
// entry here, not a change to the renderer.
export const BODY_TYPES = {
  straight: { shoulder: 1.00, waist: 0.96, legW: 1.00, head: 1.00, label: 'straight' },
  broad:    { shoulder: 1.34, waist: 1.20, legW: 1.34, head: 0.93, label: 'broad' },
  slim:     { shoulder: 0.80, waist: 0.70, legW: 0.72, head: 1.09, label: 'slim' },
};
export const BODY_TYPE_IDS = Object.keys(BODY_TYPES);

// A face is a shape before it is a feature. One head across three bodies is one person in three builds, which is
// the same ceiling as one body with many hats, one level up. jaw is how square the chin is, tall is how long the
// face runs, and brow lifts or drops the whole face under the hair.
export const FACES = {
  oval:   { wide: 1.00, tall: 1.06, jaw: 0.62, brow: 0.00, label: 'oval' },
  square: { wide: 1.10, tall: 0.98, jaw: 1.00, brow: -0.02, label: 'square' },
  long:   { wide: 0.84, tall: 1.22, jaw: 0.52, brow: 0.03, label: 'long' },
  round:  { wide: 1.08, tall: 0.94, jaw: 0.80, brow: 0.00, label: 'round' },
};
export const FACE_IDS = Object.keys(FACES);

// An idle pose is mostly where the hands are. 'hang' follows the shoulder swing the way a relaxed arm does;
// the others name the elbow and the wrist, and the same continuous path is drawn through them, so a folded arm
// has no seam either.
export const POSES = {
  stand:   { arms: 0.10 },
  relaxed: { arms: 0.02 },
  weight:  { arms: 0.06, legs: 'weight', hipShift: 0.5 },
  folded:  { hands: 'folded' },
  pockets: { hands: 'pockets' },
  hip:     { hands: 'hip' },
};
export const POSE_IDS = Object.keys(POSES);

function handTargets(mode, side, bodyW, bodyTop, bodyH, upper, fore, swing, bend) {
  const sx = side * (bodyW / 2);
  const shoulderY = bodyTop + bodyH * 0.07;
  if (mode === 'folded') {
    // both forearms across the chest, one over the other: elbows out, wrists past the centre line
    return { sx, shoulderY, ex: side * bodyW * 0.52, ey: bodyTop + bodyH * 0.54,
             wx: -side * bodyW * 0.34, wy: bodyTop + bodyH * 0.44 };
  }
  if (mode === 'pockets') {
    // hands at the pockets, elbows slightly back: the wrist sits at the hip line, not in front of the belly
    return { sx, shoulderY, ex: side * bodyW * 0.52, ey: bodyTop + bodyH * 0.56,
             wx: side * bodyW * 0.30, wy: bodyTop + bodyH * 0.94 };
  }
  if (mode === 'hip') {
    // one hand on the hip: elbow out and up, wrist at the waist
    return { sx, shoulderY, ex: side * bodyW * 0.86, ey: bodyTop + bodyH * 0.50,
             wx: side * bodyW * 0.50, wy: bodyTop + bodyH * 0.70 };
  }
  // hanging: the whole arm near vertical with the hand just outside the hip, which is what a relaxed stand is
  const swingA = (swing + bend) * -1;              // pose.arms is a small outward lean, not an elbow bend
  const ex = sx + side * Math.sin(Math.abs(swingA)) * upper * 0.35;
  const ey = shoulderY + Math.cos(swingA) * upper;
  return { sx, shoulderY, ex, ey, wx: ex + side * Math.sin(Math.abs(swingA)) * fore * 0.35,
           wy: ey + Math.cos(swingA) * fore };
}

export function drawFigure(ctx, x, groundY, h, desc, pose = {}) {
  const d = figureDescriptor(desc);
  const bt = BODY_TYPES[pose.bodyType || d.silhouette || 'straight'] || BODY_TYPES.straight;
  const headR = h * 0.115 * d.build * bt.head;
  const bodyH = h * 0.44;
  const legH = h * 0.36;
  const bodyTop = groundY - legH - bodyH;
  const headCy = bodyTop - headR * 0.92;
  const bodyW = h * 0.20 * d.build * bt.shoulder;
  const waistW = bodyW * bt.waist;
  const lean = pose.lean ?? 0;
  ctx.save();
  ctx.translate(x, 0);
  ctx.rotate(lean);

  // legs
  const legW = h * 0.055 * bt.legW;
  const hipShift = (pose.hipShift ?? 0) * bodyW * 0.10;
  rect(ctx, -bodyW * 0.42 + hipShift, groundY - legH, legW, legH, '#33302c', OUTER);
  rect(ctx, bodyW * 0.42 - legW + hipShift, groundY - legH, legW, legH, '#33302c', OUTER);
  // shoes
  rect(ctx, -bodyW * 0.42 - 4 + hipShift, groundY - h * 0.022, legW + 12, h * 0.024, '#241d19', 4);
  rect(ctx, bodyW * 0.42 - legW - 8 + hipShift, groundY - h * 0.022, legW + 12, h * 0.024, '#241d19', 4);
  if (pose.legs === 'weight') {
    // weight on one leg: the other knee turns in and the foot crosses under the body
    const crossX = -bodyW * 0.10;
    ctx.beginPath();
    ctx.moveTo(-bodyW * 0.40 + hipShift, groundY - legH);
    ctx.quadraticCurveTo(-bodyW * 0.34 + hipShift, groundY - legH * 0.5, crossX, groundY - h * 0.02);
    ctx.strokeStyle = PALETTE.ink; ctx.lineWidth = legW + OUTER * 0.9; ctx.lineCap = 'round'; ctx.stroke();
    ctx.strokeStyle = '#33302c'; ctx.lineWidth = legW; ctx.stroke();
    rect(ctx, crossX - legW * 0.7, groundY - h * 0.022, legW + 10, h * 0.024, '#241d19', 4);
  }

  // body: a shirt with a collar and, for a suit, lapels
  contactShadow(ctx, 0, groundY, h, 1.0);
  ctx.beginPath();
  ctx.moveTo(-waistW / 2, bodyTop + bodyH);
  ctx.quadraticCurveTo(-bodyW / 2, bodyTop + bodyH * 0.62, -bodyW / 2, bodyTop + bodyH * 0.12);
  ctx.quadraticCurveTo(-bodyW / 2, bodyTop, 0, bodyTop);
  ctx.quadraticCurveTo(bodyW / 2, bodyTop, bodyW / 2, bodyTop + bodyH * 0.12);
  ctx.quadraticCurveTo(bodyW / 2, bodyTop + bodyH * 0.62, waistW / 2, bodyTop + bodyH);
  ctx.closePath();
  fillInk(ctx, d.shirt, OUTER);
  // arms: ONE continuous limb, drawn as a stroked path with round joins and an ink outline under it. Two tubes
  // with a seam at the elbow is what made the previous frame read as a mannequin.
  const armW = h * 0.048;
  const shoulderY = bodyTop + bodyH * 0.07;
  const upper = bodyH * 0.42, fore = bodyH * 0.38;
  const handMode = pose.hands || null;
  for (const side of [-1, 1]) {
    const swing = (pose.arms ?? 0.10) * side * -1;
    const bend = (pose.elbow ?? 0.18) * side * -1;
    const t = handTargets(handMode, side, bodyW - armW * 1.1, bodyTop, bodyH, upper, fore, swing, bend);
    const { sx, ex, ey, wx, wy } = t;
    const shoulderY = t.shoulderY;
    // the sleeve stops short of the wrist so its round cap tucks under the palm instead of poking out below the
    // hand as a second, blue shape
    const ang = Math.atan2(wy - ey, wx - ex);
    const px2 = wx - Math.cos(ang) * armW * 0.85, py2 = wy - Math.sin(ang) * armW * 0.85;
    const path = () => {
      ctx.beginPath();
      ctx.moveTo(sx, shoulderY);
      ctx.quadraticCurveTo((sx + ex) / 2 + side * armW * 0.05, (shoulderY + ey) / 2, ex, ey);
      ctx.quadraticCurveTo(ex + (px2 - ex) * 0.4, ey + (py2 - ey) * 0.6, px2, py2);
    };
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    path(); ctx.strokeStyle = PALETTE.ink; ctx.lineWidth = armW + OUTER * 0.9; ctx.stroke();
    path(); ctx.strokeStyle = d.shirt; ctx.lineWidth = armW; ctx.stroke();
    // a hand, not a cap: a mitten palm with a thumb, so the figure can point at a prop or hold a document
    // a hand, sized to the forearm it ends: a palm no wider than the sleeve, four fingers as one rounded mass,
    // a thumb that touches the palm, and two short lines that say where the fingers fold. A palm wider than the
    // arm reads as an oven mitt, which is what the first version looked like at film scale.
    const hr = armW * 0.62;
    ctx.save(); ctx.translate(wx, wy); ctx.rotate(Math.atan2(wy - ey, wx - ex) + Math.PI / 2);
    ctx.beginPath();
    ctx.moveTo(-hr, 0);
    ctx.quadraticCurveTo(-hr * 1.02, hr * 1.5, -hr * 0.55, hr * 1.86);
    ctx.quadraticCurveTo(0, hr * 2.06, hr * 0.55, hr * 1.86);
    ctx.quadraticCurveTo(hr * 1.02, hr * 1.5, hr, 0);
    ctx.closePath(); fillInk(ctx, d.skin, INNER + 1.2);
    // the thumb sits on the palm edge and leans in, so it is part of the hand rather than a lump beside it
    ctx.beginPath();
    ctx.ellipse(-hr * 0.78, hr * 0.78, hr * 0.34, hr * 0.62, -0.62, 0, Math.PI * 2);
    fillInk(ctx, d.skin, INNER);
    ink(ctx, Math.max(1.2, hr * 0.13));
    // the fold of the fingers, low on the palm
    ctx.beginPath();
    ctx.moveTo(-hr * 0.48, hr * 1.34);
    ctx.quadraticCurveTo(0, hr * 1.58, hr * 0.48, hr * 1.30);
    ctx.stroke();
    // the line where the thumb meets the palm
    ctx.beginPath();
    ctx.moveTo(-hr * 0.46, hr * 0.10);
    ctx.quadraticCurveTo(-hr * 0.66, hr * 0.60, -hr * 0.50, hr * 1.02);
    ctx.stroke();
    ctx.restore();
  }

  // collar and tie
  poly(ctx, [[-bodyW * 0.16, bodyTop + 2], [0, bodyTop + bodyH * 0.14], [bodyW * 0.16, bodyTop + 2]],
       '#f6efe2', 3);
  if (d.shirtStyle === 'tie') {
    poly(ctx, [[-h * 0.012, bodyTop + bodyH * 0.12], [h * 0.012, bodyTop + bodyH * 0.12],
               [h * 0.016, bodyTop + bodyH * 0.5], [0, bodyTop + bodyH * 0.56], [-h * 0.016, bodyTop + bodyH * 0.5]],
         PALETTE.accent[0], 3);
  }

  // head
  const fc = FACES[d.face] || FACES.oval;
  const hw = headR * fc.wide, hh = headR * fc.tall, cy = headCy + headR * fc.brow;
  ctx.beginPath();
  ctx.moveTo(-hw, cy);
  ctx.bezierCurveTo(-hw, cy - hh * 0.66, -hw * 0.62, cy - hh * 0.98, 0, cy - hh * 0.98);
  ctx.bezierCurveTo(hw * 0.62, cy - hh * 0.98, hw, cy - hh * 0.66, hw, cy);
  ctx.bezierCurveTo(hw, cy + hh * (0.34 + 0.22 * fc.jaw), hw * (0.18 + 0.34 * fc.jaw), cy + hh,
                    0, cy + hh);
  ctx.bezierCurveTo(-hw * (0.18 + 0.34 * fc.jaw), cy + hh, -hw, cy + hh * (0.34 + 0.22 * fc.jaw),
                    -hw, cy);
  ctx.closePath();
  fillInk(ctx, d.skin, OUTER);
  // hair
  ctx.save();
  ctx.beginPath();
  if (d.hairStyle === 'bob') {
    ctx.ellipse(0, headCy - headR * 0.30, headR * 1.06, headR * 1.02, 0, Math.PI, Math.PI * 2);
    ctx.moveTo(-headR * 1.02, headCy - headR * 0.34);
    ctx.quadraticCurveTo(-headR * 1.24, headCy + headR * 0.55, -headR * 0.86, headCy + headR * 0.72);
    ctx.lineTo(-headR * 0.62, headCy - headR * 0.1);
    ctx.moveTo(headR * 1.02, headCy - headR * 0.34);
    ctx.quadraticCurveTo(headR * 1.24, headCy + headR * 0.55, headR * 0.86, headCy + headR * 0.72);
    ctx.lineTo(headR * 0.62, headCy - headR * 0.1);
  } else if (d.hairStyle === 'long') {
    ctx.ellipse(0, headCy - headR * 0.26, headR * 1.08, headR * 1.04, 0, Math.PI, Math.PI * 2);
    ctx.moveTo(-headR * 1.04, headCy - headR * 0.3);
    ctx.quadraticCurveTo(-headR * 1.3, headCy + headR * 1.0, -headR * 0.7, headCy + headR * 1.25);
    ctx.lineTo(-headR * 0.5, headCy - headR * 0.1);
    ctx.moveTo(headR * 1.04, headCy - headR * 0.3);
    ctx.quadraticCurveTo(headR * 1.3, headCy + headR * 1.0, headR * 0.7, headCy + headR * 1.25);
    ctx.lineTo(headR * 0.5, headCy - headR * 0.1);
  } else if (d.hairStyle === 'curly') {
    for (let i = -2; i <= 2; i++) {
      ctx.arc(i * headR * 0.42, headCy - headR * 0.62, headR * 0.44, 0, Math.PI * 2);
    }
    ctx.moveTo(-headR * 1.0, headCy - headR * 0.1);
    ctx.arc(-headR * 0.82, headCy - headR * 0.35, headR * 0.36, 0, Math.PI * 2);
    ctx.moveTo(headR * 1.0, headCy - headR * 0.1);
    ctx.arc(headR * 0.82, headCy - headR * 0.35, headR * 0.36, 0, Math.PI * 2);
  } else if (d.hairStyle === 'ponytail') {
    ctx.ellipse(0, headCy - headR * 0.34, headR * 1.04, headR * 0.94, 0, Math.PI, Math.PI * 2);
    ctx.moveTo(headR * 0.9, headCy - headR * 0.5);
    ctx.quadraticCurveTo(headR * 1.7, headCy - headR * 0.1, headR * 1.2, headCy + headR * 0.9);
    ctx.quadraticCurveTo(headR * 1.05, headCy + headR * 0.2, headR * 0.86, headCy - headR * 0.2);
  } else if (d.hairStyle === 'receding') {
    ctx.ellipse(0, headCy - headR * 0.52, headR * 0.98, headR * 0.52, 0, Math.PI, Math.PI * 2);
    ctx.moveTo(-headR * 0.95, headCy - headR * 0.5);
    ctx.arc(-headR * 0.9, headCy - headR * 0.1, headR * 0.34, Math.PI * 0.9, Math.PI * 1.9);
    ctx.moveTo(headR * 0.95, headCy - headR * 0.5);
    ctx.arc(headR * 0.9, headCy - headR * 0.1, headR * 0.34, Math.PI * 1.1, Math.PI * 2.1);
  } else if (d.hairStyle === 'bald') {
    ctx.ellipse(0, headCy - headR * 0.56, headR * 0.9, headR * 0.38, 0, Math.PI, Math.PI * 2);
  } else if (d.hairStyle === 'flat') {
    ctx.moveTo(-headR, headCy - headR * 0.2);
    ctx.lineTo(-headR * 0.95, headCy - headR * 0.95);
    ctx.lineTo(headR * 0.95, headCy - headR * 0.95);
    ctx.lineTo(headR, headCy - headR * 0.2);
    ctx.closePath();
  } else {
    ctx.ellipse(0, headCy - headR * 0.30, headR * 1.02, headR * 0.88, 0, Math.PI, Math.PI * 2);
  }
  ctx.fillStyle = d.hair; ctx.fill(); ctx.restore();
  // glasses
  if (d.glasses) {
    ink(ctx, Math.max(2, h * 0.006));
    for (const s of [-1, 1]) {
      ctx.beginPath(); ctx.arc(s * headR * 0.42, headCy, headR * 0.30, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.beginPath(); ctx.moveTo(-headR * 0.12, headCy); ctx.lineTo(headR * 0.12, headCy); ctx.stroke();
  }
  // eyes
  ink(ctx, Math.max(2, h * 0.005));
  for (const s of [-1, 1]) {
    ctx.beginPath(); ctx.arc(s * headR * 0.42, headCy - headR * 0.04, headR * 0.09, 0, Math.PI * 2);
    ctx.fillStyle = PALETTE.ink; ctx.fill();
  }
  // nose: the one feature that makes a face a face at film scale, and it follows the face's width
  ink(ctx, Math.max(1.6, headR * 0.07));
  ctx.beginPath();
  ctx.moveTo(0, headCy + headR * 0.02);
  ctx.quadraticCurveTo(headR * 0.05 * fc.wide, headCy + headR * 0.16, -headR * 0.02, headCy + headR * 0.20);
  ctx.stroke();
  // mouth: wider on a wide jaw, narrower on a long face
  const mw = headR * (0.24 + 0.16 * fc.jaw);
  ctx.beginPath();
  ctx.arc(0, headCy + headR * 0.42, mw, 0.15 * Math.PI, 0.85 * Math.PI);
  ctx.stroke();
  if (d.moustache) {
    ctx.beginPath(); ctx.ellipse(0, headCy + headR * 0.34, headR * 0.46, headR * 0.16, 0, 0, Math.PI * 2);
    ctx.fillStyle = d.hair; ctx.fill();
  }
  // hat: only a role that names one wears one
  if (d.hat === 'hardhat') {
    ctx.beginPath(); ctx.ellipse(0, headCy - headR * 0.62, headR * 1.2, headR * 0.62, 0, Math.PI, Math.PI * 2);
    fillInk(ctx, d.hatColor || PALETTE.accent[2], 4);
    rect(ctx, -headR * 1.35, headCy - headR * 0.66, headR * 2.7, headR * 0.16, d.hatColor || PALETTE.accent[2], 4);
  } else if (d.hat === 'cap') {
    ctx.beginPath(); ctx.ellipse(0, headCy - headR * 0.55, headR * 1.06, headR * 0.6, 0, Math.PI, Math.PI * 2);
    fillInk(ctx, d.hatColor || PALETTE.accent[1], 4);
    rect(ctx, -headR * 0.2, headCy - headR * 0.62, headR * 1.5, headR * 0.16, d.hatColor || PALETTE.accent[1], 4);
  }
  ctx.restore();
}

// ------------------------------------------------------------------ a room, in three layers
export function drawRoom(ctx, W, H, opts = {}) {
  const warm = opts.warm ?? true;
  const wall = warm ? PALETTE.wall : PALETTE.wallCool;
  const floor = warm ? PALETTE.floor : PALETTE.floorCool;
  const horizon = H * 0.62;

  // background: wall, a window band, a soft sky
  ctx.fillStyle = wall; ctx.fillRect(0, 0, W, horizon);
  if (opts.window !== false) {
    const wx = W * 0.08, wy = H * 0.12, ww = W * 0.34, wh = H * 0.34;
    rect(ctx, wx, wy, ww, wh, PALETTE.sky, 6);
    ctx.save(); ctx.beginPath(); ctx.rect(wx, wy, ww, wh); ctx.clip();
    ctx.fillStyle = PALETTE.skyDeep;
    ctx.beginPath(); ctx.ellipse(wx + ww * 0.3, wy + wh * 0.85, ww * 0.5, wh * 0.35, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(wx + ww * 0.85, wy + wh * 0.95, ww * 0.45, wh * 0.4, 0, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    ink(ctx, 6); ctx.beginPath();
    ctx.moveTo(wx + ww / 2, wy); ctx.lineTo(wx + ww / 2, wy + wh);
    ctx.moveTo(wx, wy + wh * 0.55); ctx.lineTo(wx + ww, wy + wh * 0.55); ctx.stroke();
    // a sill with depth: a floating rectangle reads as a picture on the wall, not a window
    rect(ctx, wx - ww * 0.05, wy + wh, ww * 1.1, H * 0.022, PALETTE.paperDeep, 6);
  }
  // a second plane on the wall and a shadow gradient: one flat wall reads as a void behind the figures
  const wg = ctx.createLinearGradient(0, 0, 0, horizon);
  wg.addColorStop(0, 'rgba(255,255,255,0.10)');
  wg.addColorStop(1, 'rgba(60,40,20,0.16)');
  ctx.fillStyle = wg; ctx.fillRect(0, 0, W, horizon);
  if (opts.picture !== false) {
    const px = W * 0.66, py = H * 0.16, pw = W * 0.16, ph = H * 0.20;
    rect(ctx, px, py, pw, ph, PALETTE.woodDark, 7);
    rect(ctx, px + pw * 0.08, py + ph * 0.10, pw * 0.84, ph * 0.80, PALETTE.sky, 4);
    ctx.save(); ctx.beginPath(); ctx.rect(px + pw * 0.08, py + ph * 0.10, pw * 0.84, ph * 0.80); ctx.clip();
    ctx.fillStyle = PALETTE.accent[2];
    ctx.beginPath(); ctx.ellipse(px + pw * 0.5, py + ph * 0.82, pw * 0.42, ph * 0.34, 0, Math.PI, 0); ctx.fill();
    ctx.restore();
  }
  // skirting: the line where a wall meets a floor, and the cheapest thing that stops a room looking unfinished
  rect(ctx, 0, horizon - H * 0.035, W, H * 0.035, PALETTE.paperDeep, 6);
  // floor
  ctx.fillStyle = floor; ctx.fillRect(0, horizon, W, H - horizon);
  ink(ctx, OUTER); ctx.beginPath(); ctx.moveTo(0, horizon); ctx.lineTo(W, horizon); ctx.stroke();
  // floorboards
  ink(ctx, 3); ctx.globalAlpha = 0.35;
  for (let i = 1; i < 11; i++) {
    const y = horizon + (H - horizon) * (i / 11) ** 1.6;
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
  }
  ctx.globalAlpha = 1;
  return horizon;
}

// ------------------------------------------------------------------ the camera rig
export function cameraTransform(ctx, W, H, cam = {}) {
  const zoom = cam.zoom ?? 1;
  const cx = cam.x ?? W / 2, cy = cam.y ?? H / 2;
  ctx.translate(W / 2, H / 2);
  ctx.rotate((cam.rot ?? 0) * Math.PI / 180);
  ctx.scale(zoom, zoom);
  ctx.translate(-cx, -cy);
}

// ------------------------------------------------------------------ grain and vignette: the paper feel
export function grainAndVignette(ctx, W, H, amount = 0.13, seed = 7) {
  const r = rnd(seed);
  ctx.save();
  ctx.globalAlpha = amount;
  for (let i = 0; i < 26000; i++) {
    const x = r() * W, y = r() * H, s = 1 + r() * 1.6;
    ctx.fillStyle = r() > 0.5 ? '#ffffff' : '#000000';
    ctx.fillRect(x, y, s, s);
  }
  ctx.restore();
  const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.max(W, H) * 0.72);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(1, 'rgba(20,14,8,0.30)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
}

// the prop library is imported lazily so this file has no dependency cycle at module load
let _drawProp = null;
function drawPropRef(ctx, pr) {
  if (!_drawProp) return;
  _drawProp(ctx, pr.id, pr.x, pr.y, pr.w, pr.h, pr);
}
export function setPropRenderer(fn) { _drawProp = fn; }

// ------------------------------------------------------------------ a whole scene, drawn once
export function drawScene(ctx, W, H, scene) {
  ctx.save();
  ctx.fillStyle = PALETTE.paper; ctx.fillRect(0, 0, W, H);
  const horizon = drawRoom(ctx, W, H, scene.room || {});
  const layer = (want) => (scene.props || []).filter((pr) => (pr.layer || 'mid') === want);
  for (const pr of layer('back')) {
    try { drawPropRef(ctx, pr); } catch (e) { console.warn('prop ' + pr.id + ' failed:', e.message); }
  }
  for (const pr of layer('mid')) {
    // furniture sits behind the cast unless a shot says otherwise, so 'mid' is drawn before the figures
    try { drawPropRef(ctx, pr); } catch (e) { console.warn('prop ' + pr.id + ' failed:', e.message); }
  }
  for (const fig of (scene.figures || [])) {
    drawFigure(ctx, fig.x, fig.groundY ?? horizon + (H - horizon) * 0.55, fig.h ?? H * 0.5, fig.design, fig.pose || {});
  }
  for (const pr of layer('front')) {
    try { drawPropRef(ctx, pr); } catch (e) { console.warn('prop ' + pr.id + ' failed:', e.message); }
  }
  grainAndVignette(ctx, W, H, scene.grain ?? 0.13);
  ctx.restore();
}
