#!/usr/bin/env node
// v6still.mjs : render one v6 2D scene to a PNG, so the composer can be looked at before anything is built on it.
//   node tools/v6still.mjs --out /tmp/v6.png [--scene tools/v6_scenes.json] [--name first]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.dirname(HERE);
let puppeteer; try { ({ default: puppeteer } = await import('puppeteer')); } catch (e) { console.error('puppeteer missing'); process.exit(1); }
const argv = process.argv.slice(2);
const flag = (n, d = null) => { const i = argv.indexOf(n); if (i < 0) return d; return argv[i + 1]; };
const out = flag('--out', '/tmp/v6.png');
const scenesPath = flag('--scene', path.join(ROOT, 'tools', 'v6_scenes.json'));
const name = flag('--name', 'first');
const W = 1920, H = 1080;
const scenes = JSON.parse(fs.readFileSync(scenesPath, 'utf8'));
const scene = scenes[name] || Object.values(scenes)[0];
const sheetArg = (() => { const i = argv.indexOf('--sheet'); return i < 0 ? null : (argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : 'props'); })();
const BUILD_SHEET = [
  // 24 builds chosen to be as different as the space allows: skin, hair colour and shape, glasses, shirt, build,
  // hat, moustache. If a viewer reads 24 people from this sheet the library is real; if they read six recoloured
  // people it is not, and that is the honest test of a combinatoric count.
  { skin: '#f0c9a4', hair: '#241c16', hairStyle: 'short',    glasses: true,  shirt: '#4a6f96', shirtStyle: 'tie',   build: 1.00, hat: null,      moustache: false },
  { skin: '#e0ab7d', hair: '#6d4a2a', hairStyle: 'bob',      glasses: false, shirt: '#8a5a3a', shirtStyle: 'shirt', build: 0.96, hat: null,      moustache: false },
  { skin: '#c88a58', hair: '#2a2a2e', hairStyle: 'curly',    glasses: false, shirt: '#5a7a52', shirtStyle: 'shirt', build: 1.04, hat: 'hardhat', moustache: true  },
  { skin: '#a86a3c', hair: '#8a7a68', hairStyle: 'receding', glasses: true,  shirt: '#3d4a5a', shirtStyle: 'suit',  build: 1.00, hat: null,      moustache: false },
  { skin: '#7d4a26', hair: '#241c16', hairStyle: 'long',     glasses: false, shirt: '#a8a06a', shirtStyle: 'shirt', build: 0.92, hat: null,      moustache: false },
  { skin: '#f0c9a4', hair: '#4a3524', hairStyle: 'ponytail', glasses: false, shirt: '#7a4a5a', shirtStyle: 'shirt', build: 0.96, hat: null,      moustache: false },
  { skin: '#e0ab7d', hair: '#241c16', hairStyle: 'bald',     glasses: true,  shirt: '#4a6f96', shirtStyle: 'tie',   build: 1.04, hat: null,      moustache: true  },
  { skin: '#c88a58', hair: '#4a3524', hairStyle: 'flat',     glasses: false, shirt: '#8a5a3a', shirtStyle: 'tie',   build: 1.00, hat: 'cap',     moustache: false },
  { skin: '#a86a3c', hair: '#2a2a2e', hairStyle: 'short',    glasses: false, shirt: '#5a7a52', shirtStyle: 'suit',  build: 0.92, hat: null,      moustache: false },
  { skin: '#7d4a26', hair: '#6d4a2a', hairStyle: 'curly',    glasses: true,  shirt: '#a8a06a', shirtStyle: 'shirt', build: 1.00, hat: null,      moustache: false },
  { skin: '#f0c9a4', hair: '#8a7a68', hairStyle: 'bob',      glasses: true,  shirt: '#3d4a5a', shirtStyle: 'suit',  build: 1.04, hat: null,      moustache: false },
  { skin: '#e0ab7d', hair: '#241c16', hairStyle: 'long',     glasses: false, shirt: '#7a4a5a', shirtStyle: 'shirt', build: 0.92, hat: 'cap',     moustache: false },
  { skin: '#c88a58', hair: '#4a3524', hairStyle: 'receding', glasses: false, shirt: '#4a6f96', shirtStyle: 'shirt', build: 1.00, hat: null,      moustache: true  },
  { skin: '#a86a3c', hair: '#2a2a2e', hairStyle: 'ponytail', glasses: true,  shirt: '#8a5a3a', shirtStyle: 'tie',   build: 0.96, hat: null,      moustache: false },
  { skin: '#7d4a26', hair: '#8a7a68', hairStyle: 'short',    glasses: false, shirt: '#5a7a52', shirtStyle: 'shirt', build: 1.04, hat: 'hardhat', moustache: false },
  { skin: '#f0c9a4', hair: '#4a3524', hairStyle: 'flat',     glasses: false, shirt: '#a8a06a', shirtStyle: 'tie',   build: 0.92, hat: null,      moustache: false },
  { skin: '#e0ab7d', hair: '#6d4a2a', hairStyle: 'bald',     glasses: false, shirt: '#3d4a5a', shirtStyle: 'suit',  build: 1.00, hat: null,      moustache: true  },
  { skin: '#c88a58', hair: '#241c16', hairStyle: 'curly',    glasses: true,  shirt: '#7a4a5a', shirtStyle: 'shirt', build: 0.96, hat: null,      moustache: false },
  { skin: '#a86a3c', hair: '#4a3524', hairStyle: 'bob',      glasses: false, shirt: '#4a6f96', shirtStyle: 'shirt', build: 1.04, hat: null,      moustache: false },
  { skin: '#7d4a26', hair: '#2a2a2e', hairStyle: 'receding', glasses: true,  shirt: '#8a5a3a', shirtStyle: 'suit',  build: 1.00, hat: null,      moustache: false },
  { skin: '#f0c9a4', hair: '#8a7a68', hairStyle: 'ponytail', glasses: false, shirt: '#5a7a52', shirtStyle: 'shirt', build: 0.92, hat: 'cap',     moustache: false },
  { skin: '#e0ab7d', hair: '#241c16', hairStyle: 'long',     glasses: true,  shirt: '#a8a06a', shirtStyle: 'suit',  build: 1.00, hat: null,      moustache: false },
  { skin: '#c88a58', hair: '#6d4a2a', hairStyle: 'short',    glasses: false, shirt: '#3d4a5a', shirtStyle: 'tie',   build: 1.04, hat: null,      moustache: true  },
  { skin: '#a86a3c', hair: '#8a7a68', hairStyle: 'flat',     glasses: false, shirt: '#7a4a5a', shirtStyle: 'shirt', build: 0.96, hat: null,      moustache: false },
];
const html = sheetArg === 'props' ? `<!doctype html><html><body style="margin:0;background:#000">
<canvas id="c" width="${W}" height="${H}"></canvas>
<script type="module">
import { PALETTE, grainAndVignette } from '/engine/js/v6/scene2d.js';
import { PROPS, PROP_IDS, drawProp } from '/engine/js/v6/props.js';
const c = document.getElementById('c'); const ctx = c.getContext('2d');
ctx.fillStyle = PALETTE.paper; ctx.fillRect(0, 0, ${W}, ${H});
const cols = 7, rows = Math.ceil(PROP_IDS.length / cols);
const cw = ${W} / cols, ch = (${H} - 90) / rows;
ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
PROP_IDS.forEach((id, i) => {
  const x = (i % cols) * cw, y = Math.floor(i / cols) * ch + 30;
  const spec = PROPS[id];
  const boxH = ch * 0.56, boxW = Math.min(cw * 0.8, boxH * (spec.w / spec.h));
  drawProp(ctx, id, x + (cw - boxW) / 2, y + ch * 0.06, boxW, boxH, {});
  ctx.fillStyle = PALETTE.ink; ctx.font = '19px Arial';
  ctx.fillText(id, x + cw / 2, y + ch * 0.80);
});
ctx.textAlign = 'left'; ctx.font = '22px Arial'; ctx.fillStyle = PALETTE.ink;
ctx.fillText('v6 prop library: ' + PROP_IDS.length + ' props, drawn from data', 24, ${H} - 22);
grainAndVignette(ctx, ${W}, ${H}, 0.06);
window.__ready = true;
</script></body></html>` : `<!doctype html><html><body style="margin:0;background:#000">
<canvas id="c" width="${W}" height="${H}"></canvas>
<script type="module">
import { PALETTE, drawFigure, grainAndVignette } from '/engine/js/v6/scene2d.js';
const c = document.getElementById('c'); const ctx = c.getContext('2d');
ctx.fillStyle = PALETTE.paper; ctx.fillRect(0, 0, ${W}, ${H});
const builds = ${JSON.stringify(BUILD_SHEET)};
const cols = 12, rows = Math.ceil(builds.length / cols);
const cw = ${W} / cols, ch = (${H} - 90) / rows;
builds.forEach((d, i) => {
  const x = (i % cols) * cw + cw / 2, y = Math.floor(i / cols) * ch + ch * 0.94;
  drawFigure(ctx, x, y, ch * 0.86, d, { arms: 0.02, elbow: 0.02 });
  ctx.fillStyle = PALETTE.ink; ctx.font = '16px Arial'; ctx.textAlign = 'center';
  ctx.fillText(String(i + 1), x, y + 18);
});
ctx.textAlign = 'left'; ctx.font = '22px Arial'; ctx.fillStyle = PALETTE.ink;
ctx.fillText('v6 character builds: ' + builds.length + ' chosen for maximum difference', 24, ${H} - 22);
grainAndVignette(ctx, ${W}, ${H}, 0.06);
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
page.on('console', (m) => console.error('[page]', m.text()));
await page.goto(`http://127.0.0.1:${srv.address().port}/index.html`, { waitUntil: 'load' });
await page.waitForFunction('window.__ready === true', { timeout: 60000, polling: 200 });
await page.screenshot({ path: out, clip: { x: 0, y: 0, width: W, height: H } });
await browser.close(); srv.close();
console.log('wrote', out);
