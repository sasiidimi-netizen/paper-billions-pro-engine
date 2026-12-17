#!/usr/bin/env node
// SLOTCHECK - does every person the briefs placed actually fit the frame they were placed in?
//
// The cast builder stands people where a set's own cast stands, and that is a guess about a camera it never
// looked through. This reads the resolved briefs and the project's cast placements, projects each head through
// that shot's own camera, and fails the build on the four ways a placed person reads wrong:
//   clipped   part of the head is outside the frame (a waist-up figure cut by the edge)
//   edge      the head sits inside the frame but within the safe margin, so it reads as about to be cut
//   too big   the head is more than 40% of frame height (the person is in the camera's face)
//   too small the head is under 6% of frame height (an unreadable speck)
// A person entirely off frame is reported as off-frame and is not a failure: the set staged them elsewhere.
//
//   node tools/slotcheck.mjs --project projects/container [--size 1280x720] [--json]
import fs from 'node:fs';
import path from 'node:path';

const args = {};
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i];
  if (a.startsWith('--')) args[a.slice(2)] = process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[++i] : true;
}
const proj = path.resolve(args.project || 'projects/container');
const read = (f, d) => { try { return JSON.parse(fs.readFileSync(path.join(proj, f), 'utf8')); } catch { return d; } };
const project = read('project.json', null);
const shotsFile = read('shots.json', null);
if (!project || !shotsFile) { console.error(`slotcheck: ${proj} has no project.json or shots.json`); process.exit(2); }
const castFile = project.cast ? read(project.cast, {}) : {};
const shots = shotsFile.shots || shotsFile;

function sizeOf(v) {
  if (Array.isArray(v) && v.length >= 2) return [Number(v[0]), Number(v[1])];
  if (v && typeof v === 'object') return [Number(v.w ?? v.width), Number(v.h ?? v.height)];
  const m = String(v || '').match(/(\d+)\s*[x,*]\s*(\d+)/);
  return m ? [Number(m[1]), Number(m[2])] : [1280, 720];
}
const [W, H] = sizeOf(args.size || project.size);
const MARGIN = 0.06, MIN_FRAC = 0.06;
// How big a head may be depends on the framing: a close-up or an over-the-shoulder is meant to put a head in
// the near part of the frame, while a wide or medium shot that fills with a face is the person crowding the
// lens. One number for both flags every legitimate over-the-shoulder as a fault.
const MAX_FRAC = { close: 0.62, over_shoulder: 0.62, default: 0.40 };
const CH = 1536, FOOT = 1500;                       // the character canvas: head radius and eye line are in its pixels

// camera as the renderer builds it: PerspectiveCamera(fov, W/H) at pos looking at look, up +Y
function projector({ pos, look, fov }) {
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const norm = (a) => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
  const f = norm(sub(look, pos)), r = norm(cross(f, [0, 1, 0])), u = cross(r, f);
  const tanY = Math.tan((fov || 45) * Math.PI / 360), aspect = W / H;
  return (p) => {
    const v = sub(p, pos), z = dot(v, f);
    if (z <= 0.02) return null;                     // behind the camera
    const nx = dot(v, r) / (z * tanY * aspect), ny = dot(v, u) / (z * tanY);
    return [(nx * 0.5 + 0.5) * W, (0.5 - ny * 0.5) * H];
  };
}

const rows = [];
let fails = 0;
for (const sh of shots) {
  if (!sh.cam) continue;
  const placed = (project.sets?.[sh.set]?.cast) || {};
  if (!Object.keys(placed).length) continue;
  const P = projector(sh.cam);
  for (const [id, p] of Object.entries(placed)) {
    if ((sh.hide || []).includes(id)) continue;
    const def = castFile[id] || {};
    const d = def.design || {};
    if (d.bgPerson) continue;                        // generated extras are staged by the set, not the brief
    const worldH = p.worldH ?? def.worldH ?? 1.6;
    const cy = (p.pos?.[1] ?? 0) + worldH * (FOOT - (d.headY ?? 560)) / CH;
    const r = worldH * (d.headR ?? 205) / CH;
    const x = p.pos?.[0] ?? 0, z = p.pos?.[2] ?? 0;
    const pts = [[x - r, cy + r, z], [x + r, cy + r, z], [x - r, cy - r, z], [x + r, cy - r, z]].map(P);
    if (pts.some((q) => !q)) continue;
    const xs = pts.map((q) => q[0]), ys = pts.map((q) => q[1]);
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cyy = (Math.min(...ys) + Math.max(...ys)) / 2;
    const headPx = Math.max(...ys) - Math.min(...ys);
    const box = { l: Math.min(...xs), r: Math.max(...xs), t: Math.min(...ys), b: Math.max(...ys) };
    const outside = box.r < 0 || box.l > W || box.b < 0 || box.t > H;
    const clipped = !outside && (box.l < 0 || box.r > W || box.t < 0 || box.b > H);
    const marginX = MARGIN * W, marginY = MARGIN * H;
    const nearEdge = !outside && !clipped && (cx < marginX || cx > W - marginX || cyy < marginY || cyy > H - marginY);
    let verdict = 'ok';
    if (clipped) verdict = 'clipped';
    else if (outside) verdict = 'off-frame';
    else if (nearEdge) verdict = 'edge';
    else if (headPx > (MAX_FRAC[sh.preset] ?? MAX_FRAC.default) * H) verdict = 'too big';
    else if (headPx < MIN_FRAC * H) verdict = 'too small';
    if (['clipped', 'edge', 'too big', 'too small'].includes(verdict)) fails++;
    rows.push({ shot: sh.id, set: sh.set, cast: id, head_px: Math.round(headPx), head_frac: +(headPx / H).toFixed(3), verdict });
  }
}
const bad = rows.filter((r) => r.verdict !== 'ok' && r.verdict !== 'off-frame');
if (args.json) console.log(JSON.stringify({ project: proj, size: `${W}x${H}`, checked: rows.length, fails, rows }, null, 1));
else {
  const by = {};
  for (const r of rows) by[r.verdict] = (by[r.verdict] || 0) + 1;
  for (const r of bad) console.log(`FAIL ${r.verdict.padEnd(9)} ${r.shot} ${String(r.set).padEnd(11)} ${r.cast.padEnd(10)} head ${String(r.head_px).padStart(4)}px (${(r.head_frac * 100).toFixed(0)}% of frame height)`);
  console.log(`slotcheck: ${rows.length} placed heads over ${new Set(rows.map((r) => r.shot)).size} shots, ${fails} fail, ${JSON.stringify(by)}`);
}
process.exit(fails ? 1 : 0);
