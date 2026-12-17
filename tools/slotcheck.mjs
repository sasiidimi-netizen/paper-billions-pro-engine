#!/usr/bin/env node
// SLOTCHECK - does every person on screen fit the frame they are in?
//
// The cast builder stands people where a set's own cast stands, and the sets were dressed for a camera
// nobody had measured. This reads the resolved briefs and every character the project places in each set -
// generated or the set's own - projects each FIGURE through that shot's own camera, and fails the build on
// the ways a person reads wrong:
//   clipped    part of the figure is off the left, right or top edge (a waist-up crop at the bottom is how a
//              medium shot frames someone, so that alone is allowed)
//   edge       the head sits inside the frame but within the safe margin, so it reads as about to be cut
//   too big    the head is past the cap for that framing (62% close/over_shoulder, 40% wide and medium)
//   too small  the head is under 6% of frame height: an unreadable speck
//
//   node tools/slotcheck.mjs --project projects/netflix [--size 1280x720] [--json] [--table]
import fs from 'node:fs';
import path from 'node:path';

const args = {};
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i];
  if (a.startsWith('--')) args[a.slice(2)] = process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[++i] : true;
}
const proj = path.resolve(args.project || 'projects/netflix');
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
    if (z <= 0.02) return null;
    const nx = dot(v, r) / (z * tanY * aspect), ny = dot(v, u) / (z * tanY);
    return [(nx * 0.5 + 0.5) * W, (0.5 - ny * 0.5) * H];
  };
}

function boxes(P, pos, worldH, design) {
  const d = design || {};
  const x = pos[0] ?? 0, y = pos[1] ?? 0, z = pos[2] ?? 0;
  const cy = y + worldH * (FOOT - (d.headY ?? 560)) / CH;
  const hr = worldH * (d.headR ?? 205) / CH;
  const hw = worldH * ((d.body?.w ?? 420)) / CH / 2;
  const hpts = [[x - hr, cy + hr, z], [x + hr, cy + hr, z], [x - hr, cy - hr, z], [x + hr, cy - hr, z]].map(P);
  const fpts = [[x - hw, cy + hr, z], [x + hw, cy + hr, z], [x - hw, y, z], [x + hw, y, z]].map(P);
  if ([...hpts, ...fpts].some((q) => !q)) return null;
  const bb = (pts) => {
    const xs = pts.map((q) => q[0]), ys = pts.map((q) => q[1]);
    return { l: Math.min(...xs), r: Math.max(...xs), t: Math.min(...ys), b: Math.max(...ys) };
  };
  return { head: bb(hpts), body: bb(fpts) };
}

const rows = [];
let fails = 0;
for (const sh of shots) {
  if (!sh.cam) continue;
  const placed = (project.sets?.[sh.set]?.cast) || {};
  const hidden = new Set(sh.hide || []);
  const P = projector(sh.cam);
  const inFrame = [];
  for (const [id, p] of Object.entries(placed)) {
    if (hidden.has(id)) continue;
    const def = castFile[id] || {};
    const d = def.design || {};
    if (d.bgPerson) continue;                        // generated extras are staged by the set, not the brief
    const worldH = p.worldH ?? def.worldH ?? 1.6;
    const b = boxes(P, p.pos || [0, 0, 0], worldH, d);
    if (!b) continue;
    const { head, body } = b;
    const outside = body.r < 0 || body.l > W || body.b < 0 || body.t > H;
    if (outside) continue;                           // staged elsewhere in the set, not on screen
    const headPx = head.b - head.t;
    const clipped = body.l < 0 || body.r > W || body.t < 0;
    const margin = Math.min(head.l, head.r === 0 ? 0 : W - head.r, head.t, H - head.b);
    const cx = (head.l + head.r) / 2, cy = (head.t + head.b) / 2;
    // the head box, not its centre: a face 75 px from the edge reads as about to be cut even though its
    // centre is comfortably inside
    const nearEdge = !clipped && margin < MARGIN * W;
    let verdict = 'ok';
    if (clipped) verdict = 'clipped';
    else if (nearEdge) verdict = 'edge';
    else if (headPx > (MAX_FRAC[sh.preset] ?? MAX_FRAC.default) * H) verdict = 'too big';
    else if (headPx < MIN_FRAC * H) verdict = 'too small';
    if (verdict !== 'ok') fails++;
    inFrame.push({ id, verdict, margin });
    rows.push({ shot: sh.id, set: sh.set, preset: sh.preset, cast: id, head_px: Math.round(headPx), verdict,
      margin_px: Math.round(margin), margin_pct: +(margin / W).toFixed(3) });
  }
  if (inFrame.length) {
    const smallest = Math.min(...inFrame.map((r) => r.margin));
    rows.push({ shot: sh.id, set: sh.set, preset: sh.preset, summary: true, chars: inFrame.length,
      smallest_margin_px: Math.round(smallest), smallest_margin_pct: +(smallest / W).toFixed(3) });
  }
}
const bad = rows.filter((r) => !r.summary && r.verdict !== 'ok');
if (args.json) console.log(JSON.stringify({ project: proj, size: `${W}x${H}`, fails, rows }, null, 1));
else {
  if (args.table) for (const r of rows.filter((x) => x.summary)) console.log(`  ${r.shot} ${String(r.set).padEnd(11)} ${String(r.preset).padEnd(13)} ${r.chars} in frame, smallest edge margin ${r.smallest_margin_px}px (${(r.smallest_margin_pct * 100).toFixed(1)}%)`);
  for (const r of bad) console.log(`FAIL ${r.verdict.padEnd(9)} ${r.shot} ${String(r.set).padEnd(11)} ${r.cast.padEnd(10)} head ${String(r.head_px).padStart(4)}px, margin ${r.margin_px}px`);
  const shotsChecked = new Set(rows.filter((r) => !r.summary).map((r) => r.shot)).size;
  console.log(`slotcheck: ${rows.filter((r) => !r.summary).length} figures over ${shotsChecked} shots, ${fails} fail`);
}
process.exit(fails ? 1 : 0);
