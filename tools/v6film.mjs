#!/usr/bin/env node
// v6film.mjs : the film renderer. Every shot goes through the same composer the style sheet uses, so the film is
// evidence that the rules are in the engine rather than in the art direction of one film.
//
//   node tools/v6film.mjs --spec projects/kodakfilm/v6_shots.json --out projects/kodakfilm/out/v6_film.mp4
//   node tools/v6film.mjs --spec ... --shots k_c1b0 --seconds 2 --out /tmp/test.mp4     # one shot, for checking
//
// A shot is a scene spec plus a camera move. The move is generated from the shot, not typed per frame: a push, a pan
// or a tilt over the shot's own duration. Frames are drawn in the page at 1920x1080, written as PNG, and encoded with
// ffmpeg at 30 fps; the audio master is muxed in when --audio is given.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.dirname(HERE);
const argv = process.argv.slice(2);
const flag = (n, d = null) => { const i = argv.indexOf(n); return i < 0 ? d : argv[i + 1]; };
const specPath = flag('--spec', path.join(ROOT, 'projects/kodakfilm/v6_shots.json'));
const outPath = flag('--out', path.join(ROOT, 'projects/kodakfilm/out/v6_film.mp4'));
const only = flag('--shots', null);
const secondsOverride = flag('--seconds', null);
const audioPath = flag('--audio', null);
const frameDir = flag('--frames', '/tmp/v6film_frames');
const FPS = 30, W = 1920, H = 1080;

const { descriptorFor } = await import(path.join(ROOT, 'engine/js/v6/cast.js'));
const { checkSpec } = await import(path.join(HERE, 'v6rules.mjs'));

// ------------------------------------------------------------------ sets: data, one entry per set
// A set names a mood, a view, its furniture and where its lights are. Nothing here is a coordinate for a prop: props
// are anchored to a surface slot or to a hand, and the composer resolves them.
const SETS = {
  workshop: {
    mood: 'sepia', view: { kind: 'daylight', windowX: 0.04 },
    furniture: [{ id: 'workbench', band: 'front', x: 0.02, y: 0.60, w: 0.64, h: 0.34 },
                { id: 'filingWall', band: 'back', x: 0.74, y: 0.24, w: 0.20, h: 0.34 },
                { id: 'chair', band: 'back', x: 0.02, y: 0.56, w: 0.09, h: 0.26 }],
    lights: [{ type: 'window', anchor: 'view', color: 'window' }],
    slots: { camera: { on: 'workbench', u: 0.20, w: 0.15, h: 0.11 }, document: { on: 'workbench', u: 0.56, w: 0.09, h: 0.12 },
             filmReel: { on: 'workbench', u: 0.40, w: 0.09, h: 0.09 }, filmStrip: { on: 'workbench', u: 0.44, w: 0.20, h: 0.05 } },
  },
  boardroom: {
    mood: 'amber', view: { kind: 'daylight', windowX: 0.60 },
    furniture: [{ id: 'boardTable', band: 'front', x: 0.14, y: 0.58, w: 0.72, h: 0.28 },
                { id: 'chair', band: 'back', x: 0.20, y: 0.40, w: 0.10, h: 0.30 },
                { id: 'chair', band: 'back', x: 0.48, y: 0.38, w: 0.11, h: 0.32 },
                { id: 'chair', band: 'back', x: 0.74, y: 0.40, w: 0.10, h: 0.30 }],
    wallProps: [{ id: 'pendantLamp', x: 0.46, y: -0.02, w: 0.14, h: 0.30 }],
    lights: [{ type: 'pendant', anchor: 'prop:pendantLamp', color: 'warm' }],
    slots: { document: { on: 'boardTable', u: 0.30, w: 0.09, h: 0.12 }, ledger: { on: 'boardTable', u: 0.62, w: 0.11, h: 0.09 },
             newspaper: { on: 'boardTable', u: 0.44, w: 0.12, h: 0.14 }, moneyBag: { on: 'boardTable', u: 0.78, w: 0.07, h: 0.08 } },
  },
  lab: {
    mood: 'steel', view: { kind: 'daylight', windowX: 0.58 },
    furniture: [{ id: 'labBench', band: 'front', x: 0.16, y: 0.58, w: 0.68, h: 0.32 },
                { id: 'chair', band: 'back', x: 0.04, y: 0.56, w: 0.09, h: 0.26 }],
    lights: [{ type: 'window', anchor: 'view', color: 'window' }],
    slots: { camera: { on: 'labBench', u: 0.24, w: 0.15, h: 0.11 }, gear: { on: 'labBench', u: 0.60, w: 0.08, h: 0.08 },
             scale: { on: 'labBench', u: 0.78, w: 0.08, h: 0.09 } },
  },
  duskroom: {
    mood: 'dusk', view: { kind: 'skyline', windowX: 0.05, reflect: true },
    furniture: [{ id: 'desk', band: 'front', x: 0.22, y: 0.70, w: 0.70, h: 0.32 }],
    wallProps: [{ id: 'clock', x: 0.86, y: 0.18, w: 0.08, h: 0.14 }],
    lights: [{ type: 'lamp', anchor: 'prop:deskLamp', color: 'amber' }],
    slots: { deskLamp: { on: 'desk', u: 0.12, w: 0.115, h: 0.225 }, mug: { on: 'desk', u: 0.34, w: 0.05, h: 0.065 },
             stackPaper: { on: 'desk', u: 0.62, w: 0.10, h: 0.065 }, smartphone: { on: 'desk', u: 0.50, w: 0.05, h: 0.09 },
             document: { on: 'desk', u: 0.80, w: 0.07, h: 0.09 } },
  },
  paper: {
    mood: 'paper', view: { kind: 'none' },
    furniture: [{ id: 'desk', band: 'front', x: -0.02, y: 0.72, w: 1.04, h: 0.26 }],
    wallProps: [{ id: 'pendantLamp', x: 0.42, y: -0.02, w: 0.16, h: 0.34 }],
    lights: [{ type: 'pendant', anchor: 'prop:pendantLamp', color: 'warm' }],
    slots: { mug: { on: 'desk', u: 0.94, w: 0.06, h: 0.075 }, stackPaper: { on: 'desk', u: 0.06, w: 0.10, h: 0.07 },
             document: { on: 'desk', u: 0.30, w: 0.07, h: 0.09 } },
  },
  vault: {
    mood: 'vault', view: { kind: 'none' },
    furniture: [{ id: 'vaultDoor', band: 'back', x: 0.40, y: 0.18, w: 0.24, h: 0.44 },
                { id: 'counter', band: 'front', x: 0.10, y: 0.62, w: 0.70, h: 0.28 }],
    wallProps: [{ id: 'bulb', x: 0.48, y: 0.06, w: 0.06, h: 0.10 }],
    lights: [{ type: 'lamp', anchor: 'prop:bulb', color: 'amber' }],
    slots: { moneyBag: { on: 'counter', u: 0.30, w: 0.07, h: 0.08 }, ledger: { on: 'counter', u: 0.62, w: 0.11, h: 0.09 } },
  },
};
const SET_FOR = (name) => SETS[name] || SETS.workshop;

// where a figure stands, by how many are in the shot: a shot of one puts them near the middle, a shot of two splits
const PLACE = { 1: [0.50], 2: [0.34, 0.70], 3: [0.26, 0.52, 0.76] };

const spec = JSON.parse(fs.readFileSync(specPath, 'utf8'));
const shots = (spec.shots || spec.frames).filter((s) => !only || only.split(',').includes(s.id));

// ---- cast: one descriptor per role for the whole film, distinct by construction
const cast = {};
const avoid = [];
let seed = 0;
for (const shot of shots) {
  for (const role of shot.cast || []) {
    if (!cast[role]) {
      const d = descriptorFor(role, avoid, seed++);
      avoid.push(d.key);
      cast[role] = d;
    }
  }
}

// ---- shot -> scene spec, then camera move
function shotSpec(shot) {
  const set = SET_FOR(shot.set);
  const roles = shot.cast || [];
  const places = PLACE[Math.min(3, Math.max(1, roles.length))];
  const figures = roles.map((role, i) => ({
    role, x: places[i] ?? 0.5, groundY: 0.98, h: roles.length > 1 ? 0.86 : 0.90,
    pose: { hands: (shot.holds || []).length && i === 0 ? 'hold' : 'relaxed' },
    design: cast[role],
  }));
  const handProps = [];
  const surfaceProps = [];
  const held = (shot.holds || [])[0];
  if (held && figures.length) {
    const slot = (set.slots || {})[held];
    handProps.push({ id: held, role: figures[0].role, w: slot ? slot.w + 0.05 : 0.18, h: slot ? slot.h + 0.04 : 0.13 });
  }
  (shot.props || []).forEach((id, i) => {
    if (id === held) return;
    const slot = (set.slots || {})[id];
    if (slot) surfaceProps.push({ id, ...slot });
    else {
      const first = Object.values(set.slots || {})[0];
      if (first) surfaceProps.push({ id, on: first.on, u: 0.24 + i * 0.18, w: 0.08, h: 0.10 });
    }
  });
  return {
    id: shot.id, mood: set.mood, view: set.view,
    furniture: set.furniture, wallProps: set.wallProps || [], lights: set.lights,
    cast: figures, handProps, surfaceProps,
    docs: shot.docs || [],
    primitive: shot.primitive,
    duration: shot.duration_s || shot.duration || 3,
  };
}

// a camera move is generated per shot: pushes on single-subject shots, lateral drifts on two-handers, a slow tilt on
// wide rooms. It never exceeds a 6% overscan, so nothing is drawn outside the frame.
function cameraFor(shot, i) {
  const kind = (shot.cast || []).length > 1 ? 'pan' : i % 3 === 0 ? 'push' : i % 3 === 1 ? 'tilt' : 'pan';
  return { kind, amount: kind === 'push' ? 0.07 : 0.05 };
}

const scenes = shots.map((s, i) => ({ ...shotSpec(s), cam: cameraFor(s, i) }));
const check = checkSpec({ shots: scenes });
if (check.violations.length) {
  for (const v of check.violations) console.error(`VIOLATION ${v.rule.padEnd(15)} ${v.frame}: ${v.detail}`);
  console.error(`v6film: refusing to render, ${check.violations.length} rule violation(s)`);
  process.exit(3);
}
const resolved = check.frames.map((f, i) => ({ R: f.resolved, cam: scenes[i].cam, duration: scenes[i].duration }));

// ------------------------------------------------------------------ draw frames
let puppeteer;
try { ({ default: puppeteer } = await import('puppeteer')); } catch (e) { console.error('puppeteer missing'); process.exit(1); }
const html = `<!doctype html><html><body style="margin:0;background:#000">
<canvas id="c" width="${W}" height="${H}"></canvas>
<script type="module">
import { drawSceneGraph } from '/engine/js/v6/compose.js';
const c = document.getElementById('c'), ctx = c.getContext('2d');
const W = ${W}, H = ${H};
window.__frame = (R, zoom, dx, dy) => {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, W, H);
  ctx.save();
  ctx.translate(W / 2 + dx, H / 2 + dy);
  ctx.scale(zoom, zoom);
  ctx.translate(-W / 2, -H / 2);
  drawSceneGraph(ctx, R);
  ctx.restore();
  return true;
};
window.__ready = true;
</script></body></html>`;
const srv = http.createServer((req, rsp) => {
  const url = req.url.split('?')[0];
  if (url === '/' || url === '/index.html') { rsp.writeHead(200, { 'Content-Type': 'text/html' }); return rsp.end(html); }
  const p = path.join(ROOT, url);
  if (!fs.existsSync(p)) { rsp.writeHead(404); return rsp.end(); }
  rsp.writeHead(200, { 'Content-Type': url.endsWith('.js') ? 'text/javascript' : 'application/octet-stream' });
  fs.createReadStream(p).pipe(rsp);
});
await new Promise((r) => srv.listen(0, '127.0.0.1', r));
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader'], defaultViewport: { width: W, height: H } });
const page = await browser.newPage();
page.on('pageerror', (e) => console.error('[pageerror]', e.message));
await page.goto(`http://127.0.0.1:${srv.address().port}/index.html`, { waitUntil: 'load' });
await page.waitForFunction('window.__ready === true', { timeout: 60000, polling: 200 });

fs.mkdirSync(frameDir, { recursive: true });
let n = 0, drawn = 0;
const t0 = Date.now();
for (const { R, cam, duration } of resolved) {
  const dur = secondsOverride ? Math.min(Number(secondsOverride), duration) : duration;
  const frames = Math.max(1, Math.round(dur * FPS));
  for (let f = 0; f < frames; f++) {
    const t = frames > 1 ? f / (frames - 1) : 0;
    const zoom = cam.kind === 'push' ? 1 + cam.amount * t : 1 + cam.amount;
    const dx = cam.kind === 'pan' ? (t - 0.5) * W * cam.amount : 0;
    const dy = cam.kind === 'tilt' ? (0.5 - t) * H * cam.amount : 0;
    const file = path.join(frameDir, `f${String(n).padStart(5, '0')}.jpg`);
    // RESUMABLE: a frame already on disk is kept, so a run that ends mid-render costs one frame, not the film
    if (!fs.existsSync(file)) {
      await page.evaluate((r, z, x, y) => window.__frame(r, z, x, y), R, zoom, dx, dy);
      // jpeg at 95 is about three times faster to write than png at 1080p and keeps the grain; the film is encoded
      // to h264 afterwards either way
      await page.screenshot({ path: file, type: 'jpeg', quality: 95 });
      drawn++;
    }
    n++;
  }
}
await browser.close(); srv.close();
const total = n, have = fs.readdirSync(frameDir).filter((f) => /^f\d+\.jpg$/.test(f)).length;
console.error(`v6film: ${drawn} new frame(s) in ${((Date.now() - t0) / 1000).toFixed(1)}s, ${have}/${total} on disk`);
if (have < total) { console.error(`v6film: incomplete, ${total - have} frame(s) to draw - run again to resume`); process.exit(4); }

const args = ['-y', '-v', 'error', '-framerate', String(FPS), '-i', path.join(frameDir, 'f%05d.jpg')];
if (audioPath && fs.existsSync(audioPath)) args.push('-i', audioPath, '-c:a', 'aac', '-b:a', '192k', '-shortest');
args.push('-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', outPath);
fs.mkdirSync(path.dirname(outPath), { recursive: true });
execFileSync('ffmpeg', args, { stdio: 'inherit' });
console.log(`v6film: ${outPath} (${n} frames, ${(n / FPS).toFixed(2)}s, ${FPS} fps, ${W}x${H})`);
