#!/usr/bin/env node
// headturncheck - does the head turn, and does anything else move when it does?
//
// A head turn inside the card is drawn, not rigged: the features slide toward the turn side and their spacing closes
// up, while the skull and the shoulders stay where they are. Both halves can fail silently. If the field is wired to
// nothing the head does not turn and every frame still renders; if the whole card is rotated the shoulders turn too and
// it stops being a head turn. This gate measures both, on the rig's own person card.
//
//   node tools/headturncheck.mjs              # the turn as it is now
//   node tools/headturncheck.mjs --no-turn    # the state that should fail: the field wired to nothing
//
// It FAILS when the features do not move (nothing turned) and when the shoulders move (the body turned with the head).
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
const NOTURN = argv.includes('--no-turn');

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
  return { data: g.getImageData(0,0,cv.width,cv.height).data, w: cv.width, h: cv.height };
};
window.__ready = true;
</script></body></html>`;

const srv = await new Promise((res) => {
  const s = http.createServer((req, rsp) => {
    const url = decodeURIComponent(req.url.split('?')[0]);
    if (url === '/headturncheck.html') { rsp.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' }); return rsp.end(HARNESS); }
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
await page.goto(`http://127.0.0.1:${srv.address().port}/headturncheck.html`, { waitUntil: 'load' });
await page.waitForFunction('window.__ready === true', { timeout: 60000, polling: 200 });

const out = await page.evaluate(({ NOTURN }) => {
  const design = bgPerson(0, true);
  const r = design.headR, hx = 512, hy = design.headY;
  const L = { x: -0.6, y: -0.5, color: '#ffe2b8' };
  const base = { t: 0, mouth: design.restMouth || 'lip', light: L, brows: 'neutral', look: [0, 0] };
  const luma = (d, i) => (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255;
  // the eye band: the strip the eyes and the spectacles occupy, from just above the brow to just under the lens
  const EY = [Math.round(hy - r * 0.34), Math.round(hy + r * 0.12)];
  // the shoulder band: below the chin, where the torso is and no head feature reaches
  const SH = [Math.round(hy + r * 1.5), Math.round(hy + r * 2.6)];
  const bandDiff = (a, b, y0, y1, x0 = 0, x1 = a.w) => {
    let sum = 0, n = 0;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const i = (y * a.w + x) * 4; sum += Math.abs(luma(a.data, i) - luma(b.data, i)); n++; }
    return n ? sum / n : 0;
  };
  // Where the face's own ink sits, weighted by how dark it is: the features' centre of mass. The scan stops short of the
  // skull's outline on purpose - that outline is symmetric and does not move, and letting it in averages the features'
  // travel down to nothing (the first version of this gate read 0.4% of a head radius for a 14% shift).
  const INNER = [Math.round(hx - r * 0.55), Math.round(hx + r * 0.55)];
  const inkX = (a, y0, y1) => {
    let w = 0, s = 0;
    for (let y = y0; y < y1; y++) for (let x = INNER[0]; x < INNER[1]; x++) { const i = (y * a.w + x) * 4; const k = Math.max(0, 0.45 - luma(a.data, i)); w += k; s += k * x; }
    return w > 0 ? s / w : null;
  };
  // THE OUTLINE. A turn is carried by the silhouette, so the gate measures the silhouette: the drawn region inside the
  // head band, above the shoulders, as a mask. Two turns in opposite directions must differ across that mask by a
  // measurable amount, because a head that only has its features nudged inside an unchanged skull is not turning.
  const HB = [Math.round(hy - r * 1.10), Math.round(hy + r * 0.45)];
  const mask = (a) => { const m = new Uint8Array(a.w * (HB[1] - HB[0])); let n = 0;
    for (let y = HB[0]; y < HB[1]; y++) for (let x = 0; x < a.w; x++) { const i = (y * a.w + x) * 4; if (a.data[i + 3] > 8) { m[(y - HB[0]) * a.w + x] = 1; n++; } }
    return { m, n }; };
  const symDiff = (A, B) => { let d = 0; for (let i = 0; i < A.m.length; i++) if (A.m[i] !== B.m[i]) d++; return d; };
  const at = (turn) => window.draw(design, { ...base, headTurn: NOTURN ? 0 : turn });
  const zero = at(0);
  const mZero = mask(zero);
  const rows = [25, -25, 35].map((turn) => {
    const img = at(turn);
    const c0 = inkX(zero, EY[0], EY[1]), c1 = inkX(img, EY[0], EY[1]);
    const mi = mask(img);
    const sd = symDiff(mZero, mi);
    return { turn, inner: INNER, shift: (c1 === null || c0 === null) ? null : (c1 - c0), shiftPct: (c1 === null || c0 === null) ? null : (c1 - c0) / r * 100,
      eyeBandDiff: bandDiff(zero, img, EY[0], EY[1]), shoulderDiff: bandDiff(zero, img, SH[0], SH[1]),
      headR: r, maskArea: mi.n, maskDiffVsZero: sd, maskDiffPct: sd / (2 * r) / (2 * r) * 100,
      bandHeightPct: sd / (2 * r) / (2 * r) * 100 };
  });
  // the two extremes, opposite each other: this is the comparison that has to read as two different heads
  const plus = mask(at(25)), minus = mask(at(-25));
  const acrossDiff = symDiff(plus, minus);
  return { headR: r, eyeBand: EY, shoulderBand: SH, headBand: HB, rows,
    across: { diff: acrossDiff, headWidth: 2 * r, avgBandPx: acrossDiff / (2 * r), pctOfWidth: acrossDiff / (2 * r) / (2 * r) * 100 } };
}, { NOTURN });
const ACROSS_MIN_PCT = 8.0;   // the two extremes must differ across the head by at least this share of the head's width

// What counts as a turn: the features' centre of mass has to move by at least this share of the head radius, and the
// direction has to follow the sign of the field. The shoulder band has to be untouched - a head turn that moves the
// body is a facing, and the two are different verbs.
const MIN_SHIFT_PCT = 2.0;
let failed = false;
const rows = out.rows.map((m) => {
  const moved = m.shiftPct !== null && Math.abs(m.shiftPct) >= MIN_SHIFT_PCT;
  const rightWay = m.shiftPct !== null && Math.sign(m.shiftPct) === Math.sign(m.turn);
  const bodyStill = m.shoulderDiff === 0;
  const outlineMoved = m.maskDiffPct >= 1.0;   // per-turn: the outline itself changed, not just the face inside it
  const ok = moved && rightWay && bodyStill && outlineMoved;
  if (!ok) failed = true;
  return { ...m, moved, rightWay, bodyStill, outlineMoved, ok };
});
// the headline test: +25 against -25. A head turn whose two extremes share an outline does not read as a turn, however
// far the features slid inside it.
const acrossOk = out.across.pctOfWidth >= ACROSS_MIN_PCT;
if (!acrossOk) failed = true;
if (ASJSON) console.log(JSON.stringify({ noTurn: NOTURN, headR: out.headR, across: out.across, rows }, null, 1));
else {
  console.log(`headturncheck: the head turns, the shoulders do not${NOTURN ? '  [--no-turn: the field wired to nothing]' : ''}`);
  console.log(`  head radius ${out.headR} px, eye band y ${out.eyeBand[0]}-${out.eyeBand[1]}, shoulder band y ${out.shoulderBand[0]}-${out.shoulderBand[1]}`);
  for (const m of rows) {
    const sh = m.shiftPct === null ? 'no ink' : `${m.shiftPct >= 0 ? '+' : ''}${m.shiftPct.toFixed(1)}% of head radius`;
    console.log(`  turn ${String(m.turn).padStart(4)} deg -> features ${sh.padEnd(20)} ${m.moved ? 'yes' : 'NO '}${m.rightWay ? '' : ' (wrong way)'}  outline changed ${m.maskDiffPct.toFixed(1)}% of head area ${m.outlineMoved ? 'yes' : 'NO '}  shoulders ${m.shoulderDiff.toFixed(4)} ${m.bodyStill ? 'still' : 'MOVED'}`);
  }
  console.log(`  +25 against -25: the two head outlines differ across ${out.across.avgBandPx.toFixed(1)} px of an average row, ${out.across.pctOfWidth.toFixed(1)}% of the head width (needs ${ACROSS_MIN_PCT}%) ${acrossOk ? 'yes' : 'NO'}`);
  console.log('  a turn needs the features to move at least ' + MIN_SHIFT_PCT + '% of the head radius the right way, the outline to change, the two extremes to differ across the head width, and the shoulder band untouched');
  console.log((failed ? 'FAIL' : 'PASS') + ' the head turns inside the card and the shoulders stay front');
}
await browser.close(); srv.close();
process.exit(failed ? 1 : 0);
