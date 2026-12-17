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
    expression: d.expression ?? 'smile',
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

// where a held prop goes, in the same units drawFigure uses, so a shot can put an object in a hand instead of
// near it
export function handPoint(x, groundY, h, pose = {}, side = 1) {
  const HEAD = 0.43 * h, headR = HEAD / 2, headCy = groundY - h + headR + h * 0.015;
  const neckY = headCy + headR * 0.80;
  const torsoW = h * 0.20;
  const hipY = groundY - h * 0.30;
  if ((pose.hands || null) === 'hold') {
    return { x: x + side * torsoW * 0.22, y: neckY + h * 0.19 + h * 0.015 };
  }
  return { x: x + side * torsoW * 0.52, y: hipY - h * 0.02 };
}

export function drawHandOver(ctx, x, y, h, desc = {}) {
  const d = figureDescriptor(desc);
  const r = Math.max(6, h * 0.026);
  ctx.save();
  const g = ctx.createRadialGradient(x - r * 0.3, y - r * 0.3, r * 0.2, x, y, r * 1.3);
  g.addColorStop(0, shade(d.skin, 1.12));
  g.addColorStop(1, shade(d.skin, 0.84));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.ellipse(x, y, r * 1.05, r * 1.15, -0.15, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = PALETTE.ink; ctx.lineWidth = Math.max(2.2, h * 0.0038); ctx.stroke();
  // the thumb, over the prop
  ctx.beginPath();
  ctx.ellipse(x + r * 0.55, y - r * 0.35, r * 0.42, r * 0.62, -0.5, 0, Math.PI * 2);
  ctx.fillStyle = shade(d.skin, 1.04); ctx.fill();
  ctx.strokeStyle = PALETTE.ink; ctx.lineWidth = Math.max(1.8, h * 0.003); ctx.stroke();
  // the fold of the fingers
  ctx.beginPath();
  ctx.moveTo(x - r * 0.6, y + r * 0.35);
  ctx.quadraticCurveTo(x, y + r * 0.7, x + r * 0.6, y + r * 0.3);
  ctx.strokeStyle = shade(d.skin, 0.55); ctx.lineWidth = Math.max(1.4, h * 0.0024); ctx.stroke();
  ctx.restore();
}

// ------------------------------------------------------------------ hair anchored to the skull
// A hair shape is built from two arcs: the OUTER edge follows the top of the skull, and the INNER edge is a hairline
// expressed as a fraction of the head half-height above the head centre. Because both are measured against the skull,
// a hairline can never slide down the face. The version before this drew a shape whose inner edge crossed the brow,
// which is why it read as a headband across the forehead rather than as hair.
function skullY(hh, cy, t, out = 1) {
  return cy - hh * Math.sqrt(Math.max(0, 1 - Math.min(1, Math.abs(t)) ** 2)) * out;
}
function hairFromSkull(ctx, hw, hh, cy, hairline, out = 1.05, steps = 30) {
  ctx.beginPath();
  for (let i = 0; i <= steps; i++) {
    const t = -1 + (2 * i) / steps, x = t * hw * out, y = skullY(hh, cy, t, out);
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  for (let i = steps; i >= 0; i--) {
    const t = -1 + (2 * i) / steps;
    ctx.lineTo(t * hw, cy - hh * Math.max(0.02, hairline(t)));
  }
  ctx.closePath();
}
// hairline(t) for t in [-1, 1] across the head: how far above the head centre the hair stops
export const HAIRLINES = {
  short: (t) => 0.12 + 0.46 * Math.cos(t * Math.PI / 2) + 0.05 * Math.sin(t * 2.4),
  flat: (t) => 0.16 + 0.42 * Math.cos(t * Math.PI / 2) + 0.10 * t,
  receding: (t) => 0.34 + 0.40 * Math.cos(t * Math.PI / 2),
  bald: (t) => 0.44 + 0.34 * Math.cos(t * Math.PI / 2),
};

export function drawFigure(ctx, x, groundY, h, desc, pose = {}) {
  // Proportions are the style. A head at 43% of the figure's height with a bean torso and thin noodle limbs reads as
  // an illustrated character; a small head on a rectangular torso reads as a Flash puppet, which is what the first
  // version was. Everything below follows from these four numbers.
  const d = figureDescriptor(desc);
  const bt = BODY_TYPES[pose.bodyType || d.silhouette || 'straight'] || BODY_TYPES.straight;
  const fc = FACES[d.face] || FACES.oval;
  const HEAD = 0.43 * h;                       // head diameter
  const headR = HEAD / 2 * bt.head;
  const headCy = groundY - h + headR + h * 0.015;
  const hipY = groundY - h * 0.30;
  const neckY = headCy + headR * 0.80;
  const torsoW = h * 0.20 * bt.shoulder;
  const lean = pose.lean ?? 0;
  const INK = Math.max(2.5, h * 0.0042);       // ~3 px on a 700 px figure at 1080p
  ctx.save();
  ctx.translate(x, 0);
  ctx.rotate(lean);

  // ---- legs: thin, slightly curved, with a knee rather than a rectangle
  const legW = Math.max(2.2, h * 0.016 * bt.legW);
  const hipShift = (pose.hipShift ?? 0) * torsoW * 0.10;
  for (const side of [-1, 1]) {
    const hx = side * torsoW * 0.42 + hipShift;
    const fx = side * torsoW * 0.52 + hipShift;
    ctx.beginPath();
    ctx.moveTo(hx, hipY);
    ctx.quadraticCurveTo(hx + side * legW * 0.9, (hipY + groundY) / 2, fx, groundY - h * 0.02);
    ctx.lineCap = 'round';
    ctx.strokeStyle = PALETTE.ink; ctx.lineWidth = legW + INK * 1.5; ctx.stroke();
    ctx.strokeStyle = '#3b3630'; ctx.lineWidth = legW; ctx.stroke();
    // a shoe, so the leg does not end in mid-air
    ctx.beginPath();
    ctx.ellipse(fx + side * h * 0.006, groundY - h * 0.008, h * 0.026, h * 0.014, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#241d19'; ctx.fill();
    ctx.strokeStyle = PALETTE.ink; ctx.lineWidth = INK * 0.8; ctx.stroke();
  }
  if (pose.legs === 'weight') {
    const crossX = -torsoW * 0.12;
    ctx.beginPath();
    ctx.moveTo(-torsoW * 0.40 + hipShift, hipY);
    ctx.quadraticCurveTo(-torsoW * 0.30 + hipShift, (hipY + groundY) / 2, crossX, groundY - h * 0.02);
    ctx.strokeStyle = PALETTE.ink; ctx.lineWidth = legW + INK * 1.5; ctx.lineCap = 'round'; ctx.stroke();
    ctx.strokeStyle = '#3b3630'; ctx.lineWidth = legW; ctx.stroke();
  }

  contactShadow(ctx, 0, groundY, h, 1.0);
  if (pose.shadowAlpha) {
    // a second, tighter shadow right under the shoes: in a dark room the soft one disappears and the figure floats
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(0, groundY, h * 0.13, h * 0.022, 0, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(12,8,4,${pose.shadowAlpha})`;
    ctx.fill();
    ctx.restore();
  }

  // ---- torso: a rounded bean, shaded with a soft gradient from the lit side
  const grad = ctx.createLinearGradient(-torsoW * 0.6, neckY, torsoW * 0.8, hipY);
  grad.addColorStop(0, shade(d.shirt, 1.14));
  grad.addColorStop(0.55, d.shirt);
  grad.addColorStop(1, shade(d.shirt, 0.74));
  ctx.beginPath();
  ctx.moveTo(-torsoW * 0.62, neckY + h * 0.01);
  ctx.bezierCurveTo(-torsoW * 0.86, neckY + h * 0.07, -torsoW * 0.66, hipY - h * 0.04, -torsoW * 0.36, hipY);
  ctx.bezierCurveTo(-torsoW * 0.12, hipY + h * 0.016, torsoW * 0.12, hipY + h * 0.016, torsoW * 0.36, hipY);
  ctx.bezierCurveTo(torsoW * 0.66, hipY - h * 0.04, torsoW * 0.86, neckY + h * 0.07, torsoW * 0.62, neckY + h * 0.01);
  ctx.quadraticCurveTo(0, neckY - h * 0.02, -torsoW * 0.62, neckY + h * 0.01);
  ctx.closePath();
  ctx.fillStyle = grad; ctx.fill();
  ctx.strokeStyle = PALETTE.ink; ctx.lineWidth = INK; ctx.lineJoin = 'round'; ctx.stroke();
  // collar
  ctx.beginPath();
  ctx.moveTo(-torsoW * 0.30, neckY + h * 0.012);
  ctx.quadraticCurveTo(0, neckY + h * 0.075, torsoW * 0.30, neckY + h * 0.012);
  ctx.strokeStyle = shade(d.shirt, 0.62); ctx.lineWidth = INK * 0.8; ctx.stroke();
  if (d.shirtStyle === 'tie') {
    ctx.beginPath();
    ctx.moveTo(0, neckY + h * 0.03);
    ctx.lineTo(h * 0.014, neckY + h * 0.06);
    ctx.lineTo(0, neckY + h * 0.20);
    ctx.lineTo(-h * 0.014, neckY + h * 0.06);
    ctx.closePath();
    ctx.fillStyle = PALETTE.accent[0]; ctx.fill();
    ctx.strokeStyle = PALETTE.ink; ctx.lineWidth = INK * 0.7; ctx.stroke();
  }

  // ---- arms: thin curved strokes with a hand at the end, and a pose decides where the hand is
  const armW = Math.max(2.0, h * 0.015);
  const shoulderY = neckY + h * 0.055;
  const upper = h * 0.16, fore = h * 0.15;
  const handMode = pose.hands || null;
  for (const side of [-1, 1]) {
    const swing = (pose.arms ?? 0.10) * side;
    let ex, ey, wx, wy;
    const sx = side * torsoW * 0.74;
    if (handMode === 'folded') {
      ex = side * torsoW * 0.58; ey = neckY + h * 0.16;
      wx = -side * torsoW * 0.30; wy = neckY + h * 0.13;
    } else if (handMode === 'pockets') {
      ex = side * torsoW * 0.62; ey = neckY + h * 0.18;
      wx = side * torsoW * 0.34; wy = hipY - h * 0.02;
    } else if (handMode === 'hip') {
      ex = side * torsoW * 0.86; ey = neckY + h * 0.15;
      wx = side * torsoW * 0.52; wy = hipY - h * 0.05;
    } else if (handMode === 'hold') {
      // both hands forward at chest height, where a prop will be placed between them
      ex = side * torsoW * 0.60; ey = neckY + h * 0.15;
      wx = side * torsoW * 0.22; wy = neckY + h * 0.19;
    } else {
      // the upper arm leaves the body before the elbow drops: without that outward bend the arm is glued to the
      // torso and the figure reads as a mascot
      const out = 0.16 + Math.abs(swing) * 0.5;
      ex = sx + side * upper * out;
      ey = shoulderY + upper * 0.94;
      wx = ex - side * fore * 0.10;
      wy = ey + fore;
    }
    const path = () => {
      ctx.beginPath();
      ctx.moveTo(sx, shoulderY);
      ctx.quadraticCurveTo(sx + side * armW * 0.6, (shoulderY + ey) / 2, ex, ey);
      ctx.quadraticCurveTo(ex + (wx - ex) * 0.35, ey + (wy - ey) * 0.65, wx, wy);
    };
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    path(); ctx.strokeStyle = PALETTE.ink; ctx.lineWidth = armW + INK * 1.6; ctx.stroke();
    path(); ctx.strokeStyle = shade(d.shirt, 0.96); ctx.lineWidth = armW; ctx.stroke();
    // the hand: a small rounded shape with a thumb, sized to the arm
    const hr = armW * 1.25;
    ctx.beginPath();
    ctx.ellipse(wx, wy + hr * 0.5, hr, hr * 1.15, 0, 0, Math.PI * 2);
    const hg = ctx.createRadialGradient(wx - hr * 0.3, wy + hr * 0.2, hr * 0.2, wx, wy + hr * 0.5, hr * 1.2);
    hg.addColorStop(0, shade(d.skin, 1.1));
    hg.addColorStop(1, shade(d.skin, 0.86));
    ctx.fillStyle = hg; ctx.fill();
    ctx.strokeStyle = PALETTE.ink; ctx.lineWidth = INK * 0.85; ctx.stroke();
  }

  // ---- head: big, round or oval, shaded with a warm key from the upper left
  const hw = headR * fc.wide, hh = headR * fc.tall;
  ctx.beginPath();
  ctx.moveTo(-hw, headCy);
  ctx.bezierCurveTo(-hw, headCy - hh * 0.70, -hw * 0.60, headCy - hh, 0, headCy - hh);
  ctx.bezierCurveTo(hw * 0.60, headCy - hh, hw, headCy - hh * 0.70, hw, headCy);
  ctx.bezierCurveTo(hw * 1.02, headCy + hh * (0.52 + 0.20 * fc.jaw), hw * (0.52 + 0.22 * fc.jaw), headCy + hh * 0.98, 0, headCy + hh * 0.98);
  ctx.bezierCurveTo(-hw * (0.52 + 0.22 * fc.jaw), headCy + hh * 0.98, -hw * 1.02, headCy + hh * (0.52 + 0.20 * fc.jaw), -hw, headCy);
  ctx.closePath();
  const face = ctx.createRadialGradient(-hw * 0.35, headCy - hh * 0.45, hh * 0.12, 0, headCy, hh * 1.25);
  face.addColorStop(0, shade(d.skin, 1.16));
  face.addColorStop(0.55, d.skin);
  face.addColorStop(1, shade(d.skin, 0.80));
  ctx.fillStyle = face; ctx.fill();
  ctx.strokeStyle = PALETTE.ink; ctx.lineWidth = INK * 1.15; ctx.stroke();

  // ---- hair: a sculpted silhouette with its own gradient, anchored to the skull arc
  ctx.save();
  const hairGrad = ctx.createLinearGradient(-hw, headCy - hh, hw, headCy + hh * 0.2);
  hairGrad.addColorStop(0, shade(d.hair, 1.35));
  hairGrad.addColorStop(0.5, d.hair);
  hairGrad.addColorStop(1, shade(d.hair, 0.75));
  const hs = d.hairStyle;
  const hl = HAIRLINES[hs];
  if (hl) {
    hairFromSkull(ctx, hw, hh, headCy, hl, hs === 'short' ? 1.06 : 1.03);
  } else if (hs === 'bob') {
    hairFromSkull(ctx, hw, hh, headCy, (t) => 0.10 + 0.40 * Math.cos(t * Math.PI / 2), 1.10);
    for (const side of [-1, 1]) {
      ctx.moveTo(side * hw * 1.06, headCy - hh * 0.10);
      ctx.bezierCurveTo(side * hw * 1.14, headCy + hh * 0.40, side * hw * 1.00, headCy + hh * 0.66, side * hw * 0.74, headCy + hh * 0.70);
      ctx.bezierCurveTo(side * hw * 0.92, headCy + hh * 0.40, side * hw * 0.98, headCy + hh * 0.16, side * hw * 0.98, headCy - hh * 0.06);
    }
  } else if (hs === 'long') {
    hairFromSkull(ctx, hw, hh, headCy, (t) => 0.08 + 0.40 * Math.cos(t * Math.PI / 2), 1.10);
    for (const side of [-1, 1]) {
      ctx.moveTo(side * hw * 1.08, headCy - hh * 0.08);
      ctx.bezierCurveTo(side * hw * 1.16, headCy + hh * 0.60, side * hw * 1.02, headCy + hh * 1.05, side * hw * 0.70, headCy + hh * 1.18);
      ctx.bezierCurveTo(side * hw * 0.90, headCy + hh * 0.80, side * hw * 0.96, headCy + hh * 0.30, side * hw * 0.96, headCy - hh * 0.04);
    }
  } else if (hs === 'curly') {
    for (let i = -2; i <= 2; i++) {
      ctx.moveTo(i * hw * 0.42 + hw * 0.42, headCy - hh * 0.72);
      ctx.arc(i * hw * 0.42, headCy - hh * 0.72, hw * 0.42, 0, Math.PI * 2);
    }
    ctx.moveTo(-hw * 1.02, headCy - hh * 0.12);
    ctx.arc(-hw * 0.86, headCy - hh * 0.34, hw * 0.34, 0, Math.PI * 2);
    ctx.moveTo(hw * 1.02, headCy - hh * 0.12);
    ctx.arc(hw * 0.86, headCy - hh * 0.34, hw * 0.34, 0, Math.PI * 2);
  } else if (hs === 'ponytail') {
    hairFromSkull(ctx, hw, hh, headCy, (t) => 0.12 + 0.40 * Math.cos(t * Math.PI / 2), 1.08);
    ctx.moveTo(hw * 0.92, headCy - hh * 0.42);
    ctx.bezierCurveTo(hw * 1.70, headCy - hh * 0.05, hw * 1.34, headCy + hh * 0.85, hw * 1.04, headCy + hh * 0.92);
    ctx.bezierCurveTo(hw * 1.10, headCy + hh * 0.30, hw * 1.00, headCy + hh * 0.02, hw * 0.86, headCy - hh * 0.20);
  }
  ctx.fillStyle = hairGrad; ctx.fill();
  ctx.strokeStyle = PALETTE.ink; ctx.lineWidth = INK; ctx.stroke();
  // a receding hairline is two side tufts and a thin temple line, never a band across the forehead
  if (hs === 'receding' || hs === 'bald') {
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.ellipse(side * hw * 0.88, headCy - hh * 0.14, hw * 0.19, hh * 0.25, side * 0.30, 0, Math.PI * 2);
      ctx.fillStyle = hairGrad; ctx.fill();
      ctx.strokeStyle = PALETTE.ink; ctx.lineWidth = INK * 0.9; ctx.stroke();
    }
  }
  // a side part, so a flat style reads as combed hair rather than a helmet
  if (hs === 'flat') {
    ctx.beginPath();
    ctx.moveTo(hw * 0.16, headCy - hh * 0.62);
    ctx.quadraticCurveTo(hw * 0.02, headCy - hh * 0.86, -hw * 0.30, headCy - hh * 0.90);
    ctx.strokeStyle = shade(d.hair, 0.55); ctx.lineWidth = INK * 0.7; ctx.stroke();
  }
  ctx.restore();

  // ---- face: brows, eyes with a highlight, a nose, and a mouth that changes with the beat
  const eyeY = headCy + hh * 0.02, eyeX = hw * 0.40, eyeR = hw * 0.105;
  const brow = d.expression === 'worried' ? -0.28 : d.expression === 'shock' ? -0.42 : 0.10;
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(side * eyeX - hw * 0.16, eyeY - hh * 0.26);
    ctx.quadraticCurveTo(side * eyeX, eyeY - hh * (0.26 + brow * 0.5), side * eyeX + hw * 0.16, eyeY - hh * (0.26 - brow * 0.4));
    ctx.strokeStyle = PALETTE.ink; ctx.lineWidth = INK * 0.9; ctx.lineCap = 'round'; ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(side * eyeX, eyeY, eyeR, eyeR * 1.15, 0, 0, Math.PI * 2);
    ctx.fillStyle = PALETTE.ink; ctx.fill();
    ctx.beginPath();
    ctx.arc(side * eyeX - eyeR * 0.3, eyeY - eyeR * 0.4, eyeR * 0.34, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,255,255,0.85)'; ctx.fill();
  }
  ctx.beginPath();
  ctx.moveTo(0, eyeY + hh * 0.12);
  ctx.quadraticCurveTo(hw * 0.06, eyeY + hh * 0.24, -hw * 0.03, eyeY + hh * 0.26);
  ctx.strokeStyle = shade(d.skin, 0.62); ctx.lineWidth = INK * 0.8; ctx.stroke();
  const mouthY = eyeY + hh * 0.42, mw = hw * (0.26 + 0.16 * fc.jaw);
  ctx.beginPath();
  if (d.expression === 'worried') {
    ctx.moveTo(-mw, mouthY + hh * 0.06);
    ctx.quadraticCurveTo(0, mouthY - hh * 0.05, mw, mouthY + hh * 0.06);
  } else if (d.expression === 'shock') {
    ctx.ellipse(0, mouthY + hh * 0.02, mw * 0.55, mw * 0.78, 0, 0, Math.PI * 2);
    ctx.fillStyle = shade(d.skin, 0.45); ctx.fill();
  } else if (d.expression === 'flat') {
    ctx.moveTo(-mw * 0.8, mouthY);
    ctx.lineTo(mw * 0.8, mouthY);
  } else {
    ctx.moveTo(-mw, mouthY - hh * 0.02);
    ctx.quadraticCurveTo(0, mouthY + hh * 0.16, mw, mouthY - hh * 0.02);
  }
  ctx.strokeStyle = PALETTE.ink; ctx.lineWidth = INK * 0.95; ctx.lineCap = 'round'; ctx.stroke();
  if (d.moustache) {
    ctx.beginPath();
    ctx.ellipse(0, mouthY - hh * 0.10, hw * 0.34, hh * 0.08, 0, 0, Math.PI * 2);
    ctx.fillStyle = d.hair; ctx.fill();
    ctx.strokeStyle = PALETTE.ink; ctx.lineWidth = INK * 0.6; ctx.stroke();
  }
  if (d.glasses) {
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.ellipse(side * eyeX, eyeY, eyeR * 2.5, eyeR * 2.1, 0, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(196,226,238,0.42)'; ctx.fill();
      ctx.strokeStyle = PALETTE.ink; ctx.lineWidth = INK * 0.9; ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(side * eyeX - eyeR * 1.6, eyeY - eyeR * 0.8);
      ctx.lineTo(side * eyeX - eyeR * 0.3, eyeY + eyeR * 1.0);
      ctx.strokeStyle = 'rgba(255,255,255,0.62)'; ctx.lineWidth = INK * 0.8; ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(side * eyeX + eyeR * 0.4, eyeY - eyeR * 1.2);
      ctx.lineTo(side * eyeX + eyeR * 1.1, eyeY - eyeR * 0.5);
      ctx.strokeStyle = 'rgba(255,255,255,0.40)'; ctx.lineWidth = INK * 0.6; ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(-eyeX + eyeR * 2.2, eyeY); ctx.lineTo(eyeX - eyeR * 2.2, eyeY);
    ctx.strokeStyle = PALETTE.ink; ctx.lineWidth = INK * 0.8; ctx.stroke();
  }
  if (d.hat === 'hardhat') {
    ctx.beginPath();
    ctx.ellipse(0, headCy - hh * 0.72, hw * 1.18, hh * 0.52, 0, Math.PI, Math.PI * 2);
    ctx.fillStyle = d.hatColor || PALETTE.accent[2]; ctx.fill();
    ctx.strokeStyle = PALETTE.ink; ctx.lineWidth = INK; ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(0, headCy - hh * 0.70, hw * 1.32, hh * 0.10, 0, 0, Math.PI * 2);
    ctx.fillStyle = d.hatColor || PALETTE.accent[2]; ctx.fill();
    ctx.strokeStyle = PALETTE.ink; ctx.lineWidth = INK * 0.8; ctx.stroke();
  } else if (d.hat === 'cap') {
    ctx.beginPath();
    ctx.ellipse(0, headCy - hh * 0.66, hw * 1.04, hh * 0.50, 0, Math.PI, Math.PI * 2);
    ctx.fillStyle = d.hatColor || PALETTE.accent[1]; ctx.fill();
    ctx.strokeStyle = PALETTE.ink; ctx.lineWidth = INK; ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(hw * 0.42, headCy - hh * 0.62, hw * 0.72, hh * 0.09, 0, 0, Math.PI * 2);
    ctx.fillStyle = d.hatColor || PALETTE.accent[1]; ctx.fill();
    ctx.strokeStyle = PALETTE.ink; ctx.lineWidth = INK * 0.8; ctx.stroke();
  }
  ctx.restore();
}

// lighten or darken a hex colour, for the shading gradients
function shade(hex, k) {
  if (!hex || typeof hex !== 'string' || hex[0] !== '#') return hex;
  const n = parseInt(hex.slice(1), 16);
  const r = Math.min(255, Math.round(((n >> 16) & 255) * k));
  const g = Math.min(255, Math.round(((n >> 8) & 255) * k));
  const b = Math.min(255, Math.round((n & 255) * k));
  return `rgb(${r},${g},${b})`;
}


// ------------------------------------------------------------------ background plates
// A set can be drawn, or it can be a picture. Everything the engine already does - the light pass, the cast, the
// foreground, grain - stays exactly the same either way, which is the point: swapping the art of a background is a
// file, not a rewrite. The plate is scaled to COVER the frame and cropped, never stretched, so a 4:3 still and a
// 21:9 still both work.
export function drawPlate(ctx, W, H, img, opts = {}) {
  const iw = img.naturalWidth || img.width || 0;
  const ih = img.naturalHeight || img.height || 0;
  if (!iw || !ih) return null;
  const scale = Math.max(W / iw, H / ih) * (opts.zoom ?? 1);
  const dw = iw * scale, dh = ih * scale;
  const dx = (W - dw) * (opts.anchorX ?? 0.5);
  const dy = (H - dh) * (opts.anchorY ?? 0.5);
  ctx.save();
  ctx.drawImage(img, dx, dy, dw, dh);
  // a plate arrives with its own light already in it, so the engine's light pass must not double it. A dim and a
  // tint are here so a plate can be brought into the film's palette instead of fighting it.
  if (opts.dim) { ctx.fillStyle = `rgba(18,14,10,${opts.dim})`; ctx.fillRect(0, 0, W, H); }
  if (opts.tint) { ctx.globalCompositeOperation = 'multiply'; ctx.fillStyle = opts.tint; ctx.fillRect(0, 0, W, H); }
  ctx.restore();
  return { dx, dy, dw, dh, scale, horizon: dy + dh * (opts.horizon ?? 0.62) };
}

// ------------------------------------------------------------------ a room, in three layers
export function drawRoom(ctx, W, H, opts = {}) {
  const warm = opts.warm ?? true;
  const wall = opts.wall || (warm ? PALETTE.wall : PALETTE.wallCool);
  const floor = opts.floor || (warm ? PALETTE.floor : PALETTE.floorCool);
  const horizon = H * 0.62;

  // background: wall, a window band, a soft sky
  ctx.fillStyle = wall; ctx.fillRect(0, 0, W, horizon);
  const wx = W * (opts.windowX ?? 0.08), wy = H * 0.12, ww = W * 0.34, wh = H * 0.34;
  if (opts.window !== false) {
    rect(ctx, wx, wy, ww, wh, PALETTE.sky, 6);
    ctx.save(); ctx.beginPath(); ctx.rect(wx, wy, ww, wh); ctx.clip();
    if (opts.skyline) {
      // a city at dusk: sky gradient, building masses at two depths, and warm lit windows. Placed on a seeded grid,
      // not a loop of offsets - the old version walked a diagonal and read as a trail of dots across the glass.
      const r = rnd(opts.skySeed ?? 11);
      const sky = ctx.createLinearGradient(0, wy, 0, wy + wh);
      sky.addColorStop(0, '#1c2a44'); sky.addColorStop(0.55, '#4c4468'); sky.addColorStop(1, '#b07a52');
      ctx.fillStyle = sky; ctx.fillRect(wx, wy, ww, wh);
      for (let layer = 0; layer < 2; layer++) {
        const base = wy + wh * (0.70 + layer * 0.16), col = layer ? '#141a26' : '#1e2634';
        let x = wx - ww * 0.05;
        while (x < wx + ww) {
          const bw = ww * (0.06 + r() * 0.10), bh = wh * (0.16 + r() * (layer ? 0.34 : 0.26));
          ctx.fillStyle = col; ctx.fillRect(x, base - bh, bw, bh);
          ctx.fillStyle = layer ? 'rgba(255,206,140,0.75)' : 'rgba(255,224,170,0.55)';
          for (let wy2 = base - bh + wh * 0.03; wy2 < base - wh * 0.02; wy2 += wh * 0.055) {
            for (let wxi = x + bw * 0.16; wxi < x + bw * 0.84; wxi += bw * 0.28) {
              if (r() > 0.42) ctx.fillRect(wxi, wy2, bw * 0.14, wh * 0.022);
            }
          }
          x += bw + ww * 0.008;
        }
      }
      // a few out-of-focus lights in front of the buildings, so the glass has depth
      for (let i = 0; i < 14; i++) {
        const bx = wx + r() * ww, by = wy + wh * (0.30 + r() * 0.60), br = wh * (0.012 + r() * 0.022);
        const g2 = ctx.createRadialGradient(bx, by, 0, bx, by, br);
        g2.addColorStop(0, 'rgba(255,228,170,0.55)'); g2.addColorStop(1, 'rgba(255,228,170,0)');
        ctx.fillStyle = g2; ctx.beginPath(); ctx.arc(bx, by, br, 0, Math.PI * 2); ctx.fill();
      }
    } else {
      ctx.fillStyle = PALETTE.skyDeep;
      ctx.beginPath(); ctx.ellipse(wx + ww * 0.3, wy + wh * 0.85, ww * 0.5, wh * 0.35, 0, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(wx + ww * 0.85, wy + wh * 0.95, ww * 0.45, wh * 0.4, 0, 0, Math.PI * 2); ctx.fill();
    }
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
  if (opts.reflect) {
    // a dark floor reflects the bright thing in the room. One vertical smear under the window does more for depth
    // than any amount of extra floor detail.
    const rx = wx + ww * 0.5;
    const rg = ctx.createLinearGradient(rx, horizon, rx, H);
    rg.addColorStop(0, 'rgba(255,206,150,0.26)');
    rg.addColorStop(0.45, 'rgba(255,190,130,0.10)');
    rg.addColorStop(1, 'rgba(255,190,130,0)');
    ctx.fillStyle = rg;
    ctx.beginPath();
    ctx.moveTo(rx - ww * 0.42, horizon); ctx.lineTo(rx + ww * 0.42, horizon);
    ctx.lineTo(rx + ww * 0.30, H); ctx.lineTo(rx - ww * 0.30, H);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.05)';
    for (let i = 1; i < 5; i++) ctx.fillRect(rx - ww * 0.36, horizon + (H - horizon) * (i / 5), ww * 0.72, H * 0.004);
  }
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
export function drawScene(ctx, W, H, scene, lightFn = null) {
  ctx.save();
  ctx.fillStyle = PALETTE.paper; ctx.fillRect(0, 0, W, H);
  // a set is either drawn or photographed: if the shot carries a plate, the plate IS the set, and the light pass,
  // the cast, the furniture and the foreground are drawn over it exactly as before
  const plate = scene.plate ? drawPlate(ctx, W, H, scene.plate, scene.plateOpts || {}) : null;
  const horizon = plate ? plate.horizon : drawRoom(ctx, W, H, scene.room || {});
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
    // a prop can say whose hands are holding it: the hands are then drawn over the prop, which is the difference
    // between an object in a hand and an object pasted in front of a figure
    if (pr.handOver) {
      const ho = pr.handOver;
      for (const side of [-1, 1]) {
        const hp = handPoint(ho.x, ho.groundY, ho.h, { hands: 'hold' }, side);
        drawHandOver(ctx, hp.x, hp.y + ho.h * 0.012, ho.h, ho.design);
      }
    }
  }
  // the light pass runs over everything drawn so far, so one rig lights a whole set without redrawing it
  if (lightFn && scene.light) lightFn(ctx, W, H, scene.light);
  grainAndVignette(ctx, W, H, scene.grain ?? 0.05);
  ctx.restore();
}
