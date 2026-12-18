#!/usr/bin/env node
// armcheck - is the arm drawn, or is it a rod?
//
// A limb reads as drawn when it narrows from shoulder to wrist and bends at the elbow. A limb drawn as one stroke of
// constant width through a curve reads as a pole stuck on the body, and that is what shipped. This gate measures the
// arm the rig actually draws: the thickness of the limb down its length, and how far its centre line leaves the
// straight line between its ends. A rod has a flat profile and a straight centre line; both fail here.
//
//   node tools/armcheck.mjs            # the arm as it is now
//   node tools/armcheck.mjs --json
//
// It FAILS on a constant-width arm and on a straight arm. The demonstration for both is the commit before this gate:
// run it in a worktree of that commit and it reports a taper ratio near 1 and a bend near zero.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.dirname(HERE);
const ENGINE = path.join(ROOT, 'engine');
let puppeteer;
try { ({ default: puppeteer } = await import('puppeteer')); } catch (e) { console.error('puppeteer is not installed: npm install'); process.exit(1); }
const argv = process.argv.slice(2);
const ASJSON = argv.includes('--json');

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.woff2': 'font/woff2' };
const HARNESS = `<!doctype html><html><head><meta charset="utf-8">
<script type="importmap">{ "imports": { "three": "./node_modules/three/build/three.module.js", "three/addons/": "./node_modules/three/examples/jsm/" } }</script>
</head><body><canvas id="c" width="1024" height="1536"></canvas>
<script type="module">
import { drawPerson, bgPerson } from '/js/chars.js';
window.bgPerson = bgPerson;
const cv = document.getElementById('c'), g = cv.getContext('2d');
window.draw = (design, state) => {
  g.setTransform(1,0,0,1,0,0); g.clearRect(0,0,cv.width,cv.height);
  drawPerson(g, design, state);
  return g.getImageData(0,0,cv.width,cv.height).data;
};
window.__ready = true;
</script></body></html>`;

const srv = await new Promise((res) => {
  const s = http.createServer((req, rsp) => {
    const url = decodeURIComponent(req.url.split('?')[0]);
    if (url === '/armcheck.html') { rsp.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' }); return rsp.end(HARNESS); }
    const p = url.startsWith('/node_modules/') ? path.join(ROOT, url) : path.join(ENGINE, url);
    if (!fs.existsSync(p) || fs.statSync(p).isDirectory()) { rsp.writeHead(404); return rsp.end(); }
    rsp.writeHead(200, { 'Content-Type': MIME[path.extname(p).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    fs.createReadStream(p).pipe(rsp);
  });
  s.listen(0, '127.0.0.1', () => res(s));
});
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader', '--force-color-profile=srgb'],
  defaultViewport: { width: 1024, height: 1536, deviceScaleFactor: 1 }, protocolTimeout: 300000 });
const page = await browser.newPage();
page.on('pageerror', (e) => console.error('[pageerror]', e.message));
await page.goto(`http://127.0.0.1:${srv.address().port}/armcheck.html`, { waitUntil: 'load' });
await page.waitForFunction('window.__ready === true', { timeout: 60000, polling: 200 });

const out = await page.evaluate(() => {
  const design = bgPerson(0, true);
  const B = design.body, w = B.w, top = B.top, bot = B.bot;
  const cx = 512, shY = top + (bot - top) * 0.2, legTop = bot - (bot - top) * 0.06;
  // the rig's own 'down' pose, in card pixels - the arm hangs outside the body silhouette
  const arm = { e: [cx - w * 0.36 - w * 0.26, (shY + legTop) / 2 + 10], h: [cx - w * 0.64, legTop + 30], hand: 'open' };
  const L = { x: -0.6, y: -0.5, color: '#ffe2b8' };
  const d = window.draw(design, { t: 0, mouth: design.restMouth || 'lip', light: L, brows: 'neutral', look: [0, 0], armL: arm, armR: null });
  const W = 1024, H = 1536;
  const alpha = (x, y) => (x < 0 || y < 0 || x >= W || y >= H) ? 0 : d[(y * W + x) * 4 + 3];
  // Sample along the limb's own axis and measure across it. A horizontal scan clips the arm where it passes behind the
  // body and reads the fingers as wrist, which is how the first version of this gate measured a 40 px wrist.
  const pts = [[cx - w * 0.36, shY], arm.e, arm.h];
  const segs = []; let total = 0;
  for (let i = 1; i < pts.length; i++) { const L = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); segs.push({ a: pts[i - 1], b: pts[i], L, s: total }); total += L; }
  const atT = (t) => { const dd = t * total; for (const sg of segs) { if (dd <= sg.s + sg.L || sg === segs[segs.length - 1]) { const u = Math.min(1, (dd - sg.s) / sg.L); return { p: [sg.a[0] + (sg.b[0] - sg.a[0]) * u, sg.a[1] + (sg.b[1] - sg.a[1]) * u], dir: [(sg.b[0] - sg.a[0]) / sg.L, (sg.b[1] - sg.a[1]) / sg.L] }; } } };
  const samples = [];
  // stop short of the hand at the far end: fingers spread wider than the forearm, and reading them as the wrist made a
  // taper look like a rod the other way round
  for (let i = 1; i <= 40; i++) {
    const t = 0.13 + (i / 41) * 0.72, q = atT(t);
    const nx = -q.dir[1], ny = q.dir[0];   // across the limb
    const walk = (sgn) => { let r = 0; while (r < 90) { r += 1; if (alpha(Math.round(q.p[0] + nx * r * sgn), Math.round(q.p[1] + ny * r * sgn)) <= 8) return r; } return 90; };
    const a = walk(-1), b = walk(1), width = a + b;
    if (width >= 89) continue;              // the limb is inside the body here; its width is not measurable
    if (width < 3) continue;                // off the limb entirely
    samples.push({ t, y: Math.round(q.p[1]), width, c: q.p[0] + nx * (b - a) / 2 });
  }
  const rows = samples;
  const span = rows.length ? Math.round(Math.abs(rows[rows.length - 1].y - rows[0].y)) : 0;
  const med = (a) => { const s = a.slice().sort((p, q) => p - q); return s.length ? s[Math.floor(s.length / 2)] : 0; };
  const q = Math.max(2, Math.round(rows.length * 0.25));
  const shoulderT = med(rows.slice(0, q).map((r) => r.width));
  const wristT = med(rows.slice(-q).map((r) => r.width));
  const a0 = rows[0], a1 = rows[rows.length - 1];
  let bend = 0, bendAt = 0;
  for (const r of rows) {
    const tt = (r.y - a0.y) / Math.max(1, a1.y - a0.y);
    const dv = Math.abs(r.c - (a0.c + (a1.c - a0.c) * tt));
    if (dv > bend) { bend = dv; bendAt = r.y; }
  }
  return { arm, rows: rows.length, span, shoulderT, wristT, taperRatio: shoulderT ? wristT / shoulderT : null, bend, bendAt,
    ends: [a0.c, a1.c], elbowAt: Math.round(arm.e[1]) };
});

// What counts as a drawn arm: the wrist is measurably thinner than the shoulder, and the limb's centre line leaves the
// straight line between its ends at the elbow. A rod passes neither.
const TAPER_MAX = 0.86;     // wrist / shoulder; 1.0 is a rod
const BEND_MIN = 6;         // card pixels; 0 is a rod
const taperOk = out.taperRatio !== null && out.taperRatio <= TAPER_MAX;
const bendOk = out.bend >= BEND_MIN;
const failed = !(taperOk && bendOk);
if (ASJSON) console.log(JSON.stringify({ ...out, taperMax: TAPER_MAX, bendMin: BEND_MIN, taperOk, bendOk }, null, 1));
else {
  console.log('armcheck: is the arm drawn, or is it a rod');
  console.log(`  scanned ${out.rows} rows over ${out.span} px of arm, x left of the body's edge`);
  console.log(`  shoulder ${out.shoulderT.toFixed(1)} px wide -> wrist ${out.wristT.toFixed(1)} px  ratio ${out.taperRatio.toFixed(2)} (needs <= ${TAPER_MAX}) ${taperOk ? 'yes' : 'NO'}`);
  console.log(`  centre line leaves the straight line by ${out.bend.toFixed(1)} px at y ${out.bendAt} (needs >= ${BEND_MIN}) ${bendOk ? 'yes' : 'NO'}`);
  console.log((failed ? 'FAIL' : 'PASS') + ' the arm tapers to the wrist and bends at the elbow');
}
await browser.close(); srv.close();
process.exit(failed ? 1 : 0);
