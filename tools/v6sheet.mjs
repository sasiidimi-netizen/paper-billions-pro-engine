#!/usr/bin/env node
// v6sheet.mjs : render a topic spec as a 4-frame style sheet, through the composer, refusing to draw a frame that
// breaks a rule.
//
//   node tools/v6sheet.mjs --spec projects/v6demo/sheet_demo.json --out /tmp/v6sheet_demo
//
// The point of taking --spec: the same renderer draws any topic. The demo topic exists so the sheet can be produced
// from something that is NOT the film's subject, which is how we know the six rules live in the engine and not in the
// Kodak art direction.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.dirname(HERE);
const argv = process.argv.slice(2);
const flag = (n, d = null) => { const i = argv.indexOf(n); return i < 0 ? d : argv[i + 1]; };
const specPath = flag('--spec', path.join(ROOT, 'projects/v6demo/sheet_demo.json'));
const outDir = flag('--out', '/tmp/v6sheet');
const W = 1920, H = 1080;

const { checkSpec } = await import(path.join(HERE, 'v6rules.mjs'));
const spec = JSON.parse(fs.readFileSync(specPath, 'utf8'));
const res = checkSpec(spec);
if (res.violations.length) {
  for (const v of res.violations) console.error(`VIOLATION ${v.rule.padEnd(15)} ${v.frame}: ${v.detail}`);
  console.error(`v6sheet: refusing to draw, ${res.violations.length} rule violation(s)`);
  process.exit(3);
}
const frames = res.frames.map((f) => ({ kind: f.kind, resolved: f.resolved }));

let puppeteer;
try { ({ default: puppeteer } = await import('puppeteer')); } catch (e) { console.error('puppeteer missing'); process.exit(1); }

const html = `<!doctype html><html><body style="margin:0;background:#000">
<canvas id="c" width="${W}" height="${H}"></canvas>
<script type="module">
import { drawSceneGraph, drawPanelScene } from '/engine/js/v6/compose.js';
import { drawSplitPanels } from '/engine/js/v6/primitives.js';
import { grainAndVignette } from '/engine/js/v6/scene2d.js';
const c = document.getElementById('c'), ctx = c.getContext('2d');
const W = ${W}, H = ${H};
const frames = JSON.parse(document.getElementById('data').textContent);
window.__draw = (i) => {
  const f = frames[i];
  ctx.clearRect(0, 0, W, H);
  if (f.kind === 'split') {
    drawSplitPanels(ctx, W, H, f.resolved.layout, f.resolved.style, (c2, p, k) => drawPanelScene(c2, f.resolved.panels[k], p, W, H));
    grainAndVignette(ctx, W, H, 0.035);
  } else {
    drawSceneGraph(ctx, f.resolved);
  }
  return true;
};
window.__count = frames.length;
window.__ready = true;
</script>
<script type="application/json" id="data">${JSON.stringify(frames)}</script>
</body></html>`;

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
page.on('console', (m) => { const t = m.text(); if (!t.includes('404')) console.error('[page]', t); });
await page.goto(`http://127.0.0.1:${srv.address().port}/index.html`, { waitUntil: 'load' });
await page.waitForFunction('window.__ready === true', { timeout: 60000, polling: 200 });
fs.mkdirSync(outDir, { recursive: true });
const written = [];
for (let i = 0; i < frames.length; i++) {
  await page.evaluate((k) => window.__draw(k), i);
  const out = path.join(outDir, `${spec.frames[i].id}.png`);
  await page.screenshot({ path: out, clip: { x: 0, y: 0, width: W, height: H } });
  written.push(out);
}
await browser.close(); srv.close();
console.log(`v6sheet: ${written.length} frame(s), 0 rule violations`);
for (const w of written) console.log('  ', w);
