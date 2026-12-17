#!/usr/bin/env node
// facecheck - does a face still carry its features at the size it lands on screen?
//
// The lesson of the 6am film: a face can lose a feature to a threshold or to a fallback, and both are silent. This gate
// draws the rig's own person card, downsamples the head to the projected sizes a film actually uses, and measures
// whether the features are still there. It FAILS on a featureless face, which is the state that shipped.
//
//   node tools/facecheck.mjs                 # the fallback design as it is now
//   node tools/facecheck.mjs --old           # the fallback as it was before the fix: no glasses, flat mouth
//   node tools/facecheck.mjs --sizes 45,90,145,200,353 --json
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
const flag = (n, d = null) => { const i = argv.indexOf(n); if (i < 0) return d; const v = argv[i + 1]; argv.splice(i, 2); return v; };
const OLD = argv.includes('--old');
const ASJSON = argv.includes('--json');
const sizes = (flag('--sizes', '45,90,145,200,353')).split(',').map(Number);
// What must survive at each size: the film's heads run 145-353 px, so the working band is 145 and up. Below 90 a face is
// a background figure and only the silhouette and the eyes are expected.
const MUST = [{ min: 145, features: ['glasses', 'mouth', 'brows', 'pupils'] },
              { min: 90, features: ['glasses', 'mouth'] },
              { min: 45, features: ['mouth'] }];

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.woff2': 'font/woff2' };
const HARNESS = `<!doctype html><html><head><meta charset="utf-8">
<script type="importmap">{ "imports": { "three": "./node_modules/three/build/three.module.js", "three/addons/": "./node_modules/three/examples/jsm/" } }</script>
</head><body><canvas id="c" width="1024" height="1536"></canvas>
<script type="module">
import { drawPerson, bgPerson } from '/js/chars.js';
window.bgPerson = bgPerson;
const cv = document.getElementById('c'), g = cv.getContext('2d');
// draw the person card, then take the head region and downscale it to the projected head size
window.probe = (design, state, headPx) => {
  g.setTransform(1,0,0,1,0,0); g.clearRect(0,0,cv.width,cv.height);
  drawPerson(g, design, state);
  const r = design.headR, hx = 512 + (state.headDx||0), hy = design.headY + (state.bob||0);
  const box = [hx - r*1.2, hy - r*1.35, r*2.4, r*2.7];
  const out = document.createElement('canvas');
  const scale = headPx / (r*2*0.98);           // headPx is the head's diameter on screen
  out.width = Math.max(8, Math.round(box[2]*scale)); out.height = Math.max(8, Math.round(box[3]*scale));
  const og = out.getContext('2d'); og.imageSmoothingQuality = 'high';
  og.drawImage(cv, box[0], box[1], box[2], box[3], 0, 0, out.width, out.height);
  return og.getImageData(0, 0, out.width, out.height);
};
window.__ready = true;
</script></body></html>`;

const srv = await new Promise((res) => {
  const s = http.createServer((req, rsp) => {
    const url = decodeURIComponent(req.url.split('?')[0]);
    if (url === '/facecheck.html') { rsp.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' }); return rsp.end(HARNESS); }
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
await page.goto(`http://127.0.0.1:${srv.address().port}/facecheck.html`, { waitUntil: 'load' });
await page.waitForFunction('window.__ready === true', { timeout: 60000, polling: 200 });

const result = await page.evaluate(({ sizes, OLD }) => {
  const base = bgPerson(0, true);
  // --old rebuilds the design the film shipped with: no glasses, no jaw, a flat line for a mouth, brows under the lens
  const design = OLD ? { ...base, glasses: null, face: {}, restMouth: 'flat', browY: 0.26, eyeScale: 1 } : base;
  const L = { x: -0.6, y: -0.5, color: '#ffe2b8' };
  const luma = (d, i) => (0.2126*d[i] + 0.7152*d[i+1] + 0.0722*d[i+2]) / 255;
  // A FEATURE IS MEASURED BY WHAT IT ADDS. Draw the same head twice, once with the feature and once without, and take
  // the mean absolute difference inside the band that feature lives in. A band-wide ink fraction cannot tell a pair of
  // spectacles from a dark hairline - the first version of this gate passed on a face with no glasses at all.
  const diff = (a, b, y0, y1) => {
    const W = a.width, H = a.height, da = a.data, db = b.data;
    let sum = 0, n = 0;
    for (let y = Math.round(y0*H); y < Math.round(y1*H); y++) for (let x = 0; x < W; x++) { const i = (y*W + x)*4; sum += Math.abs(luma(da, i) - luma(db, i)); n++; }
    return n ? sum/n : 0;
  };
  const draw = (d, st, headPx) => window.probe(d, st, headPx);
  const st0 = { t: 0, mouth: design.restMouth || 'lip', light: L, brows: 'neutral' };
  const measure = (headPx) => {
    const withAll = draw(design, st0, headPx);
    const noGlasses = draw({ ...design, glasses: null }, st0, headPx);
    const noMouth = draw({ ...design, restMouth: 'flat' }, { ...st0, mouth: 'flat' }, headPx);
    const noBrows = draw({ ...design, browY: 1.6 }, st0, headPx);
    const closed = draw(design, { ...st0, eyes: 'closed' }, headPx);
    return { headPx, w: withAll.width, h: withAll.height,
      glasses: diff(withAll, noGlasses, 0.46, 0.58),
      mouth: diff(withAll, noMouth, 0.60, 0.70),
      brows: diff(withAll, noBrows, 0.30, 0.38),
      eyes: diff(withAll, closed, 0.46, 0.58) };
  };
  return sizes.map((s) => measure(s));
}, { sizes, OLD });

// A feature is "present" if the ink it contributes in its own band is at least this share of the face, and it survives
// as a distinct blob. These are deliberately low: the gate is for a face that has lost a feature entirely.
// What a feature must add, in mean absolute luma inside its own band, for the face to count as having it. A pair of
// spectacles that survives contributes several percent; a feature that vanished contributes nothing at all.
const NEED = { glasses: 0.010, mouth: 0.004, brows: 0.002, eyes: 0.004 };
let failed = false;
const rows = result.map((m) => {
  const need = MUST.find((r) => m.headPx >= r.min);
  const checks = [];
  const have = (f) => (m[f] ?? 0) >= (NEED[f] ?? 0.001);
  for (const f of ['glasses', 'mouth', 'brows', 'eyes']) {
    const must = need ? need.features.includes(f) : false;
    checks.push({ f, must, ok: have(f), got: m[f].toFixed(3) });
    if (must && !have(f)) failed = true;
  }
  return { headPx: m.headPx, w: m.w, h: m.h, checks };
});
if (ASJSON) console.log(JSON.stringify({ old: OLD, rows }, null, 1));
else {
  console.log(`facecheck: the ${OLD ? 'OLD (pre-fix) ' : ''}fallback design, head downsampled to the sizes a film uses`);
  for (const r of rows) {
    const s = r.checks.map((c) => `${c.f.padEnd(7)} ${c.ok ? 'yes' : 'NO '} +${c.got}${c.must ? '*' : ' '}`).join(' ');
    console.log(`  head ${String(r.headPx).padStart(3)} px  ->  ${String(r.w).padStart(3)}x${String(r.h).padStart(3)}  ${s}`);
  }
  console.log('  * a feature the film\'s framing requires (heads run 145-353 px)');
  console.log((failed ? 'FAIL' : 'PASS') + ' every required face feature survives at the sizes the film uses');
}
await browser.close(); srv.close();
process.exit(failed ? 1 : 0);
