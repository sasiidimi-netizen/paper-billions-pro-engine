// v6 LIGHT: the compositor pass that turns a flat drawing into a lit room
//
// A flat palette cannot fake light, and a luma band cannot produce it. What reads as "lit" is four things done
// together, and all four are geometry rather than paint:
//
//   1. a NAMED SOURCE. Every set says where its light comes from: a window on the left, a pendant over the table, a
//      bulb in the vault. A scene with no named source has no light, only colour.
//   2. a WARM POOL. The light lands somewhere and falls off from there - a radial warm pass over the picture.
//   3. FALLOFF. Away from the source the room darkens, and it darkens towards a cool shadow rather than to black,
//      because a room with no fill light is a photograph with the flash off.
//   4. a SHADOW DIRECTION. Cast shadows lie away from the source, so the eye can see where the light is even in the
//      parts of the frame the source is not in.
//
// The pass runs over whatever has already been drawn, so every set and every prop gets it without being redrawn.

import { PALETTE } from './scene2d.js';

export const LIGHT_RIGS = {
  // x, y are fractions of the frame; the source is where the pool sits
  'window-left':  { x: 0.18, y: 0.20, warm: 0.62, pool: 0.34, ambient: 0.62, shadow: 1.0, tint: [255, 226, 170] },
  'window-right': { x: 0.82, y: 0.18, warm: 0.58, pool: 0.32, ambient: 0.60, shadow: -1.0, tint: [255, 232, 186] },
  'pendant':      { x: 0.50, y: 0.10, warm: 0.72, pool: 0.40, ambient: 0.52, shadow: 0.35, tint: [255, 208, 140] },
  'bulb':         { x: 0.50, y: 0.14, warm: 0.66, pool: 0.46, ambient: 0.44, shadow: 0.20, tint: [255, 216, 156] },
  'overcast':     { x: 0.50, y: 0.00, warm: 0.30, pool: 0.18, ambient: 0.78, shadow: 0.0, tint: [226, 236, 246] },
  // rigs that sit on a real object in the frame: the pool has a visible origin, which is what stops a glow reading
  // as a blob on an empty wall
  'desk-lamp':    { x: 0.62, y: 0.40, warm: 0.70, pool: 0.30, ambient: 0.46, shadow: 0.35, tint: [255, 196, 118] },
  'ceiling':      { x: 0.50, y: 0.08, warm: 0.70, pool: 0.42, ambient: 0.50, shadow: 0.30, tint: [255, 210, 145] },
  'screen':       { x: 0.50, y: 0.44, warm: 0.26, pool: 0.26, ambient: 0.50, shadow: 0.15, tint: [150, 200, 255] },
};
export const LIGHT_RIG_IDS = Object.keys(LIGHT_RIGS);

/**
 * A cast shadow that lies away from the source. The figure is not re-drawn: one soft parallelogram per body reads as
 * a shadow because the eye only needs the direction and the contact point.
 */
export function castShadow(ctx, x, groundY, h, dir = 1.0, alpha = 0.30, width = 1.0) {
  const len = h * 0.62 * Math.abs(dir || 0.6);
  const tipX = x + Math.sign(dir || 1) * len;
  const baseW = h * 0.16 * width;
  const tipW = baseW * 0.45;
  const g = ctx.createLinearGradient(x, groundY, tipX, groundY);
  g.addColorStop(0, `rgba(26,18,10,${alpha})`);
  g.addColorStop(0.55, `rgba(26,18,10,${alpha * 0.45})`);
  g.addColorStop(1, 'rgba(26,18,10,0)');
  ctx.save();
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(x - baseW / 2, groundY);
  ctx.lineTo(x + baseW / 2, groundY);
  ctx.lineTo(tipX + tipW / 2, groundY - h * 0.02);
  ctx.lineTo(tipX - tipW / 2, groundY - h * 0.02);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/**
 * The compositor pass. Call it after the room, the furniture and the cast are drawn, and before grain.
 * Nothing here knows what the scene is about; it only knows where the light is.
 */
export function applyLight(ctx, W, H, rigId = 'window-left', opts = {}) {
  const rig = LIGHT_RIGS[rigId] || LIGHT_RIGS['window-left'];
  // the source can be placed by the shot, so the pool lands on the lamp that is actually in the picture
  const sx = (opts.x ?? rig.x) * W, sy = (opts.y ?? rig.y) * H;
  const [r, g, b] = rig.tint;
  const strength = opts.strength ?? 1.0;
  // 'pool' draws only where the light lands (walls, furniture, floor) and is run BEFORE the cast, so a figure standing
  // in front of the source occludes the pool instead of being painted by it. 'ambient' draws only the falloff and the
  // vignette and is run AFTER the cast, so the figures are shaded by the same room without a lantern on the chest.
  const mode = opts.mode || 'all';
  if (mode !== 'ambient') {
  ctx.save();
  // 3. FALLOFF: darken away from the source, towards a cool shadow, never to black
  const radius = Math.hypot(W, H) * 0.78;
  const fall = ctx.createRadialGradient(sx, sy, H * 0.10, sx, sy, radius);
  const amb = 1 - rig.ambient;
  fall.addColorStop(0, 'rgba(255,255,255,1)');
  fall.addColorStop(0.42, `rgba(${Math.round(255 * (1 - amb * 0.35))},${Math.round(250 * (1 - amb * 0.4))},${Math.round(242 * (1 - amb * 0.5))},1)`);
  fall.addColorStop(1, `rgba(${Math.round(255 * (1 - amb))},${Math.round(248 * (1 - amb * 1.05))},${Math.round(240 * (1 - amb * 0.9))},1)`);
  ctx.globalCompositeOperation = 'multiply';
  ctx.globalAlpha = 0.85 * strength;
  ctx.fillStyle = fall;
  ctx.fillRect(0, 0, W, H);

  // 2. WARM POOL: where the light actually lands
  ctx.globalCompositeOperation = 'lighter';
  const pool = ctx.createRadialGradient(sx, sy, 0, sx, sy, H * (0.45 + rig.pool));
  pool.addColorStop(0, `rgba(${r},${g},${b},${0.34 * rig.warm * strength})`);
  pool.addColorStop(0.45, `rgba(${r},${g},${b},${0.16 * rig.warm * strength})`);
  pool.addColorStop(1, `rgba(${r},${g},${b},0)`);
  ctx.globalAlpha = 1;
  ctx.fillStyle = pool;
  ctx.fillRect(0, 0, W, H);

  // a brighter core right at the source, in the source's own colour. A WHITE core is what reads as a floating blob:
  // it has no colour, so the eye cannot tell what emitted it.
  const ct = opts.coreTint || rig.tint;
  const core = ctx.createRadialGradient(sx, sy, 0, sx, sy, H * (opts.coreSize ?? 0.12));
  core.addColorStop(0, `rgba(${ct[0]},${ct[1]},${ct[2]},${0.26 * strength})`);
  core.addColorStop(1, `rgba(${ct[0]},${ct[1]},${ct[2]},0)`);
  ctx.fillStyle = core;
  ctx.fillRect(0, 0, W, H);
  ctx.restore();
  }
  if (mode === 'pool') return rig;

  // 4. a light vignette in the shadow colour, so the corners sit down without going muddy
  ctx.save();
  const vg = ctx.createRadialGradient(W * 0.5, H * 0.48, H * 0.35, W * 0.5, H * 0.5, H * 0.95);
  vg.addColorStop(0, 'rgba(0,0,0,0)');
  vg.addColorStop(1, 'rgba(22,16,10,0.34)');
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, W, H);
  ctx.restore();
  return rig;
}

/**
 * The visible glow at a practical light: a lamp shade, a bulb, a screen. Draw it where the emitter is, then the light
 * pass at the same point, and the pool belongs to an object instead of floating on a wall.
 */
export function lightEmitter(ctx, x, y, r, tint = [255, 210, 150], alpha = 0.55) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, `rgba(${tint[0]},${tint[1]},${tint[2]},${alpha})`);
  g.addColorStop(0.35, `rgba(${tint[0]},${tint[1]},${tint[2]},${alpha * 0.45})`);
  g.addColorStop(1, `rgba(${tint[0]},${tint[1]},${tint[2]},0)`);
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

/** Where a figure's shadow should point, given the rig. */
export function shadowDirFor(rigId) {
  const rig = LIGHT_RIGS[rigId] || LIGHT_RIGS['window-left'];
  return rig.shadow;
}
