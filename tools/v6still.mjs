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
const PROPS_HTML = `<!doctype html><html><body style="margin:0;background:#000">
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
</script></body></html>`;
const BUILDS_HTML = `<!doctype html><html><body style="margin:0;background:#000">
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
const BODIES_HTML = `<!doctype html><html><body style="margin:0;background:#000">
<canvas id="c" width="${W}" height="${H}"></canvas>
<script type="module">
import { PALETTE, drawFigure, grainAndVignette, BODY_TYPES, BODY_TYPE_IDS, POSES, POSE_IDS } from '/engine/js/v6/scene2d.js';
const c = document.getElementById('c'); const ctx = c.getContext('2d');
ctx.fillStyle = PALETTE.paper; ctx.fillRect(0, 0, ${W}, ${H});
// one descriptor, so nothing in this sheet differs except the silhouette and the pose
const d = { skin: '#d9a06a', hair: '#2a2018', hairStyle: 'short', glasses: false, shirt: '#5f7d8c',
            shirtStyle: 'shirt', build: 1.0, hat: null, moustache: false };
const cols = POSE_IDS.length, rows = BODY_TYPE_IDS.length;
const left = 150, top = 120, cw = (${W} - left - 40) / cols, ch = (${H} - top - 90) / rows;
ctx.fillStyle = PALETTE.ink; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = 'bold 24px Arial';
POSE_IDS.forEach((pid, j) => ctx.fillText(pid, left + j * cw + cw / 2, top - 60));
BODY_TYPE_IDS.forEach((bid, i) => {
  ctx.save(); ctx.translate(70, top + i * ch + ch / 2); ctx.rotate(-Math.PI / 2);
  ctx.fillStyle = PALETTE.ink; ctx.font = 'bold 24px Arial'; ctx.textAlign = 'center';
  ctx.fillText(BODY_TYPES[bid].label, 0, 0); ctx.restore();
  POSE_IDS.forEach((pid, j) => {
    const x = left + j * cw + cw / 2, gy = top + i * ch + ch * 0.93;
    ctx.strokeStyle = 'rgba(60,40,20,0.18)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(x - cw * 0.42, gy); ctx.lineTo(x + cw * 0.42, gy); ctx.stroke();
    drawFigure(ctx, x, gy, ch * 0.82, d, { ...POSES[pid], bodyType: bid });
  });
});
ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic'; ctx.font = '22px Arial'; ctx.fillStyle = PALETTE.ink;
ctx.fillText('v6 silhouettes x idle poses: ' + BODY_TYPE_IDS.length + ' bodies, ' + POSE_IDS.length + ' poses, one descriptor', 24, ${H} - 22);
grainAndVignette(ctx, ${W}, ${H}, 0.06);
window.__ready = true;
</script></body></html>`;
const PRIM_HTML = `<!doctype html><html><body style="margin:0;background:#000">
<canvas id="c" width="${W}" height="${H}"></canvas>
<script type="module">
import { PALETTE, drawRoom, drawFigure, grainAndVignette } from '/engine/js/v6/scene2d.js';
import { drawSplitPanels, SPLIT_LAYOUT_IDS, PANEL_STYLES, PANEL_STYLE_IDS, drawCorkboard,
         CORK_TONE_IDS, PIN_LAYOUT_IDS, STRING_PATTERN_IDS, CORK_VARIANTS } from '/engine/js/v6/primitives.js';
const c = document.getElementById('c'); const ctx = c.getContext('2d');
ctx.fillStyle = PALETTE.paper; ctx.fillRect(0, 0, ${W}, ${H});
const d1 = { skin: '#d9a06a', hair: '#2a2018', hairStyle: 'short', glasses: false, shirt: '#5f7d8c',
             shirtStyle: 'shirt', build: 1.0, hat: null, moustache: false, silhouette: 'straight' };
const d2 = { skin: '#8a5a34', hair: '#4a3320', hairStyle: 'bob', glasses: true, shirt: '#7a4a5a',
             shirtStyle: 'tie', build: 1.02, hat: null, moustache: false, silhouette: 'broad' };
// --- split panels: every layout, with the same two-shot inside it so the layout is the only difference
const cols = 4, rows = 2, bw = ${W} / cols, bh = (${H} * 0.56) / rows;
SPLIT_LAYOUT_IDS.forEach((id, i) => {
  const bx = (i % cols) * bw, by = Math.floor(i / cols) * bh;
  ctx.save(); ctx.beginPath(); ctx.rect(bx + 4, by + 4, bw - 8, bh - 8); ctx.clip();
  ctx.translate(bx + 4, by + 4);
  const w = bw - 8, h = bh - 8;
  drawSplitPanels(ctx, w, h, id, 'ink', (c2, p, k) => {
    drawRoom(c2, p.w, p.h, { window: k % 2 === 0, picture: k % 3 === 0 });
    const figH = p.h * 0.62;
    drawFigure(c2, p.w * 0.34, p.h * 0.92, figH, d1, { arms: 0.06 });
    drawFigure(c2, p.w * 0.70, p.h * 0.92, figH * 0.94, d2, { arms: 0.04, bodyType: 'broad' });
  });
  ctx.restore();
  ctx.strokeStyle = 'rgba(0,0,0,0.25)'; ctx.lineWidth = 2; ctx.strokeRect(bx + 4, by + 4, bw - 8, bh - 8);
  ctx.fillStyle = PALETTE.ink; ctx.font = 'bold 17px Arial'; ctx.textAlign = 'left'; ctx.textBaseline = 'top';
  ctx.fillText(id, bx + 12, by + 10);
});
// --- evidence corkboard: four variants, same evidence, different board
const items = [{ prop: 'document', label: 'INVOICE' }, { prop: 'patent', label: 'PATENT' },
               { prop: 'cheque', label: 'CHEQUE' }, { prop: 'camera', label: 'CAMERA' },
               { prop: 'newspaper', label: 'PRESS' }, { prop: 'mapPin', label: 'SITE' }];
const variants = [{ tone: 'cork', layout: 'scattered', string: 'chain' },
                  { tone: 'dark', layout: 'two-clusters', string: 'web' },
                  { tone: 'linen', layout: 'timeline-row', string: 'chain' },
                  { tone: 'cork', layout: 'radial', string: 'web' }];
const cbh = ${H} * 0.33, cbw = (${W} - 60) / variants.length;
variants.forEach((v, i) => {
  const x = 20 + i * (cbw + 6), y = ${H} * 0.62;
  ctx.save(); ctx.beginPath(); ctx.rect(x, y, cbw, cbh); ctx.clip(); ctx.translate(x, y);
  const info = drawCorkboard(ctx, cbw, cbh, v, items);
  ctx.restore();
  ctx.fillStyle = PALETTE.ink; ctx.font = 'bold 16px Arial'; ctx.textAlign = 'left'; ctx.textBaseline = 'bottom';
  ctx.fillText(v.tone + ' / ' + v.layout + ' / ' + v.string, x + 4, y - 6);
});
ctx.fillStyle = PALETTE.ink; ctx.font = '22px Arial'; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
ctx.fillText('v6 primitives: ' + SPLIT_LAYOUT_IDS.length + ' split-panel layouts x ' + PANEL_STYLE_IDS.length +
             ' panel styles, and ' + CORK_VARIANTS + ' corkboard variants (' + CORK_TONE_IDS.length + ' tones x ' +
             PIN_LAYOUT_IDS.length + ' pin layouts x ' + STRING_PATTERN_IDS.length + ' string patterns)', 24, ${H} - 14);
grainAndVignette(ctx, ${W}, ${H}, 0.06);
window.__ready = true;
</script></body></html>`;
const SCENE_HTML = `<!doctype html><html><body style="margin:0;background:#000">
<canvas id="c" width="${W}" height="${H}"></canvas>
<script type="module">
import { drawScene, setPropRenderer } from '/engine/js/v6/scene2d.js';
import { drawProp } from '/engine/js/v6/props.js';
setPropRenderer(drawProp);
const c = document.getElementById('c'); const ctx = c.getContext('2d');
const scene = ${JSON.stringify(scene)};
drawScene(ctx, ${W}, ${H}, scene);
window.__ready = true;
</script></body></html>`;
const FACES_HTML = `<!doctype html><html><body style="margin:0;background:#000">
<canvas id="c" width="${W}" height="${H}"></canvas>
<script type="module">
import { PALETTE, drawFigure, grainAndVignette, FACE_IDS, FACES } from '/engine/js/v6/scene2d.js';
const c = document.getElementById('c'); const ctx = c.getContext('2d');
ctx.fillStyle = PALETTE.paper; ctx.fillRect(0, 0, ${W}, ${H});
const hairs = ['short', 'bob', 'curly'];
const cols = FACE_IDS.length, rows = hairs.length;
const left = 150, top = 130, cw = (${W} - left - 40) / cols, ch = (${H} - top - 100) / rows;
ctx.fillStyle = PALETTE.ink; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = 'bold 24px Arial';
FACE_IDS.forEach((f, j) => ctx.fillText(FACES[f].label, left + j * cw + cw / 2, top - 66));
hairs.forEach((hs, i) => {
  ctx.save(); ctx.translate(60, top + i * ch + ch / 2); ctx.rotate(-Math.PI / 2);
  ctx.fillStyle = PALETTE.ink; ctx.font = 'bold 22px Arial'; ctx.textAlign = 'center';
  ctx.fillText(hs, 0, 0); ctx.restore();
  FACE_IDS.forEach((f, j) => {
    const x = left + j * cw + cw / 2, gy = top + i * ch + ch * 0.94;
    const d = { skin: '#d9a06a', hair: '#2a2018', hairStyle: hs, glasses: false, shirt: '#5f7d8c',
                shirtStyle: 'shirt', build: 1.0, hat: null, moustache: false, face: f, silhouette: 'straight' };
    drawFigure(ctx, x, gy, ch * 0.84, d, { arms: 0.04 });
  });
});
ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic'; ctx.font = '22px Arial'; ctx.fillStyle = PALETTE.ink;
ctx.fillText('v6 faces: ' + FACE_IDS.length + ' face shapes across 3 hair styles, one descriptor otherwise', 24, ${H} - 20);
grainAndVignette(ctx, ${W}, ${H}, 0.06);
window.__ready = true;
</script></body></html>`;
const html = sheetArg === 'props' ? PROPS_HTML : sheetArg === 'bodies' ? BODIES_HTML : sheetArg === 'primitives' ? PRIM_HTML : sheetArg === 'builds' ? BUILDS_HTML : sheetArg === 'faces' ? FACES_HTML : SCENE_HTML;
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
