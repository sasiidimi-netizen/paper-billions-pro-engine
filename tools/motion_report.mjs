#!/usr/bin/env node
// motion_report - the per-shot motion table, measured rather than asked for.
//
// A film can be checked shot by shot for everything except whether the picture is moving, so that number was measured by
// hand from rendered frames at three-frame intervals, at the cost of a run, with a caveat attached. This prints it:
//
//   shot  frames  median frame-to-frame change  camera travel (% of distance to subject)  locked
//
// Two halves, from two places that each own one fact. The camera half comes from the engine (out/shot-motion.json,
// written by render_chunks from the shot table the drift gate already computes: travel and the locked flag). The
// picture half is measured here, from the frames actually rendered, as the mean absolute luma difference between
// consecutive frames, downsampled to 192x108 and taken as the median over sampled pairs across the shot.
//
//   node tools/motion_report.mjs --project projects/radium
//   node tools/motion_report.mjs --project projects/radium --pairs 12 --json
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.dirname(HERE);
let puppeteer;
try { ({ default: puppeteer } = await import('puppeteer')); } catch (e) { console.error('puppeteer is not installed: npm install'); process.exit(1); }
const argv = process.argv.slice(2);
const flag = (n, d = null) => { const i = argv.indexOf(n); if (i < 0) return d; const v = argv[i + 1]; argv.splice(i, 2); return v; };
const projDir = path.resolve(flag('--project') || '');
const ASJSON = argv.includes('--json');
const PAIRS = parseInt(flag('--pairs', '8'), 10);
if (!projDir || !fs.existsSync(path.join(projDir, 'project.json'))) { console.error('error: --project DIR with a project.json is required'); process.exit(1); }

const motionFile = path.join(projDir, 'out', 'shot-motion.json');
if (!fs.existsSync(motionFile)) {
  console.error(`error: missing ${motionFile} - render at least one frame first; the engine writes the camera half of this table when it starts`);
  process.exit(1);
}
const M = JSON.parse(fs.readFileSync(motionFile, 'utf8'));
const framesDir = M.frames_dir || path.join(projDir, 'out', 'frames');
const ext = M.ext || 'png';
const shots = M.shots || [];
if (!shots.length) { console.error('error: the engine wrote no shots to ' + motionFile); process.exit(1); }

const framePath = (f) => path.join(framesDir, `f${String(f).padStart(5, '0')}.${ext}`);
const have = (f) => fs.existsSync(framePath(f));

const HARNESS = `<!doctype html><html><head><meta charset="utf-8"></head><body>
<canvas id="c" width="192" height="108"></canvas>
<script>
const cv = document.getElementById('c'), g = cv.getContext('2d', { willReadFrequently: true });
const load = (src) => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('load ' + src)); i.src = src; });
// the mean absolute luma difference between two frames, downsampled: the same measure a person makes by eye, at a size
// where dust and grain do not drown the number
window.diff = async (a, b) => {
  const A = await load(a), B = await load(b);
  g.clearRect(0, 0, 192, 108); g.drawImage(A, 0, 0, 192, 108); const da = g.getImageData(0, 0, 192, 108).data;
  g.clearRect(0, 0, 192, 108); g.drawImage(B, 0, 0, 192, 108); const db = g.getImageData(0, 0, 192, 108).data;
  let s = 0;
  for (let i = 0; i < da.length; i += 4) {
    s += Math.abs((0.2126 * da[i] + 0.7152 * da[i + 1] + 0.0722 * da[i + 2]) - (0.2126 * db[i] + 0.7152 * db[i + 1] + 0.0722 * db[i + 2]));
  }
  return s / (192 * 108);
};
window.__ready = true;
</script></body></html>`;

const MIME = { '.html': 'text/html', '.png': 'image/png', '.jpg': 'image/jpeg' };
const srv = await new Promise((res) => {
  const s = http.createServer((req, rsp) => {
    const url = decodeURIComponent(req.url.split('?')[0]);
    if (url === '/motion.html') { rsp.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' }); return rsp.end(HARNESS); }
    if (url.startsWith('/frames/')) {
      const p = path.join(framesDir, path.basename(url));
      if (!fs.existsSync(p)) { rsp.writeHead(404); return rsp.end(); }
      rsp.writeHead(200, { 'Content-Type': MIME[path.extname(p).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' });
      return fs.createReadStream(p).pipe(rsp);
    }
    rsp.writeHead(404); rsp.end();
  });
  s.listen(0, '127.0.0.1', () => res(s));
});
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader', '--force-color-profile=srgb'],
  defaultViewport: { width: 192, height: 108, deviceScaleFactor: 1 }, protocolTimeout: 300000 });
const page = await browser.newPage();
page.on('pageerror', (e) => console.error('[pageerror]', e.message));
await page.goto(`http://127.0.0.1:${srv.address().port}/motion.html`, { waitUntil: 'load' });
await page.waitForFunction('window.__ready === true', { timeout: 60000, polling: 100 });

const rows = [];
for (const sh of shots) {
  const rendered = [];
  for (let f = sh.f0; f <= sh.f1; f++) if (have(f)) rendered.push(f);
  if (rendered.length < 2) { rows.push({ ...sh, rendered: rendered.length, median: null, pairs: 0 }); continue; }
  // sample consecutive pairs spread across the shot, so a shot that only moves at one end is not averaged away
  const want = Math.min(PAIRS, rendered.length - 1);
  const step = Math.max(1, Math.floor((rendered.length - 1) / want));
  const diffs = [];
  for (let i = 0; i + step < rendered.length && diffs.length < want; i += step) {
    const a = rendered[i], b = rendered[i + step];
    const d = await page.evaluate(({ a, b, ext }) => {
      const u = (f) => '/frames/f' + String(f).padStart(5, '0') + '.' + ext;
      return window.diff(u(a), u(b)).catch(() => null);
    }, { a, b, ext });
    if (d != null) diffs.push(d);
  }
  diffs.sort((x, y) => x - y);
  rows.push({ ...sh, rendered: rendered.length, pairs: diffs.length, median: diffs.length ? diffs[Math.floor(diffs.length / 2)] : null });
}
await browser.close(); srv.close();

const fmt = (v, d = 2) => (v == null ? '  -  ' : v.toFixed(d).padStart(6));
const lines = [];
lines.push('# per-shot motion, measured from the frames on disk');
lines.push('# shot        frames  median frame-to-frame change  camera travel (% of distance)  locked');
for (const r of rows) {
  lines.push(`  ${String(r.id).padEnd(10)} ${String(r.rendered).padStart(6)}  ${fmt(r.median)} / 255               ${fmt(r.travelPct)}%                      ${r.locked ? 'yes' : 'no'}`);
}
const body = lines.join('\n');
const rep = path.join(projDir, 'out', 'motion-report.txt');
fs.mkdirSync(path.dirname(rep), { recursive: true });
fs.writeFileSync(rep, body + '\n');
if (ASJSON) console.log(JSON.stringify({ shots: rows }, null, 1));
else { console.log(body); console.log(`written to ${rep}`); }
