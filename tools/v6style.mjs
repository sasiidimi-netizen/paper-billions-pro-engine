#!/usr/bin/env node
// v6style.mjs : the four-frame style sheet. Not a film, not a storyboard - four frames that test the look.
//
//   node tools/v6style.mjs --out /tmp/style
//
//   1 close-up dialogue with props   2 a night room       3 a distinct three-panel split      4 a legible document
//
// Every frame is drawn by the same engine the film uses: the figure renderer, the prop library, the split-panel
// primitive and the light pass. If a frame here reads as Flash puppets, the film will too.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.dirname(HERE);
const argv = process.argv.slice(2);
const flag = (n, d = null) => { const i = argv.indexOf(n); return i < 0 ? d : argv[i + 1]; };
const outDir = flag('--out', '/tmp/v6style');
const W = 1920, H = 1080;
let puppeteer;
try { ({ default: puppeteer } = await import('puppeteer')); } catch (e) { console.error('puppeteer missing'); process.exit(1); }

const html = `<!doctype html><html><body style="margin:0;background:#000">
<canvas id="c" width="${W}" height="${H}"></canvas>
<script type="module">
import { PALETTE, drawScene, drawRoom, drawFigure, handPoint, drawHandOver, setPropRenderer, grainAndVignette } from '/engine/js/v6/scene2d.js';
import { drawProp } from '/engine/js/v6/props.js';
import { drawSplitPanels, drawCorkboard } from '/engine/js/v6/primitives.js';
import { applyLight } from '/engine/js/v6/light.js';
setPropRenderer(drawProp);
const c = document.getElementById('c'), ctx = c.getContext('2d');
const W = ${W}, H = ${H};
const ink = (lw) => { ctx.strokeStyle = PALETTE.ink; ctx.lineWidth = lw; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; };

const ENG = { skin: '#e8b98c', hair: '#2b2118', hairStyle: 'short', glasses: false, shirt: '#6f8f74',
              shirtStyle: 'shirt', build: 1.0, hat: null, moustache: false, face: 'oval', expression: 'smile', silhouette: 'straight' };
const BOSS = { skin: '#c98f63', hair: '#4a3a2a', hairStyle: 'flat', glasses: true, shirt: '#3f4b5c',
               shirtStyle: 'tie', build: 1.02, hat: null, moustache: false, face: 'square', expression: 'worried', silhouette: 'broad' };

function bokeh(x, y, r, col) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, col); g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
}

function frame1() {                                    // close-up dialogue, a camera between them
  drawRoom(ctx, W, H, { warm: true, wall: '#e7cba2', floor: '#96663a', window: true, windowX: 0.60, picture: false });
  // a bench under the hands, so the props have something to be on
  drawProp(ctx, 'workbench', W * 0.04, H * 0.66, W * 0.42, H * 0.30, {});
  // the camera is IN his hands: figure, then the body of the camera between the hands, then the fingers over it
  drawFigure(ctx, W * 0.36, H * 0.98, H * 0.94, ENG, { bodyType: 'straight', hands: 'hold' });
  const hp = handPoint(W * 0.36, H * 0.98, H * 0.94, { hands: 'hold' }, -1);
  const hp2 = handPoint(W * 0.36, H * 0.98, H * 0.94, { hands: 'hold' }, 1);
  drawProp(ctx, 'camera', hp.x - H * 0.025, hp.y - H * 0.085, (hp2.x - hp.x) + H * 0.05, H * 0.13, {});
  drawHandOver(ctx, hp.x, hp.y + H * 0.012, H * 0.94, ENG);
  drawHandOver(ctx, hp2.x, hp2.y + H * 0.012, H * 0.94, ENG);
  drawFigure(ctx, W * 0.74, H * 0.99, H * 0.88, BOSS, { bodyType: 'broad', hands: 'hip' });
  drawProp(ctx, 'document', W * 0.55, H * 0.70, W * 0.13, H * 0.16, {});
  // foreground: the near corner of the bench, darker than the room, so the frame has three depths
  ctx.save();
  ctx.fillStyle = '#7d5a30';
  ctx.beginPath();
  ctx.moveTo(0, H * 0.90); ctx.lineTo(W * 0.30, H * 0.86); ctx.lineTo(W * 0.34, H); ctx.lineTo(0, H);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = PALETTE.ink; ctx.lineWidth = 4; ctx.stroke();
  ctx.restore();
  applyLight(ctx, W, H, 'window-left');
  grainAndVignette(ctx, W, H, 0.035);
}

function frame2() {                                    // night room: dusk skyline, lamp pool
  drawRoom(ctx, W, H, { warm: false, wall: '#2c3444', floor: '#241d1a', window: true, windowX: 0.06, picture: false });
  // dusk sky in the window with bokeh lights
  ctx.save();
  ctx.beginPath(); ctx.rect(W * 0.06, H * 0.12, W * 0.34, H * 0.34); ctx.clip();
  const sky = ctx.createLinearGradient(0, H * 0.12, 0, H * 0.46);
  sky.addColorStop(0, '#20304a'); sky.addColorStop(0.6, '#5a4a6a'); sky.addColorStop(1, '#c08a5a');
  ctx.fillStyle = sky; ctx.fillRect(W * 0.06, H * 0.12, W * 0.34, H * 0.34);
  for (let i = 0; i < 26; i++) {
    bokeh(W * (0.07 + (i * 0.37) % 0.32), H * (0.20 + (i * 0.29) % 0.22), H * (0.008 + (i % 4) * 0.004),
          ['rgba(255,214,140,0.55)', 'rgba(255,246,214,0.45)', 'rgba(200,220,255,0.40)'][i % 3]);
  }
  ctx.restore();
  drawProp(ctx, 'deskLamp', W * 0.60, H * 0.46, W * 0.16, H * 0.30, {});
  drawProp(ctx, 'deskPhone', W * 0.14, H * 0.66, W * 0.16, H * 0.14, {});
  drawFigure(ctx, W * 0.42, H * 0.93, H * 0.78, BOSS, { bodyType: 'broad', hands: 'pockets', shadowAlpha: 0.45 });
  // foreground: a chair back nearest the camera, dark and out of focus
  ctx.save();
  ctx.fillStyle = 'rgba(20,16,14,0.92)';
  ctx.beginPath();
  ctx.moveTo(W * 0.70, H); ctx.lineTo(W * 0.74, H * 0.72); ctx.lineTo(W * 0.80, H * 0.70);
  ctx.lineTo(W * 0.92, H * 0.72); ctx.lineTo(W * 0.96, H); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(240,230,210,0.12)'; ctx.lineWidth = 6; ctx.stroke();
  ctx.restore();
  applyLight(ctx, W, H, 'bulb');
  grainAndVignette(ctx, W, H, 0.035);
}

function frame3() {                                    // three panels, three moods, three hero props
  const panels = [
    { wall: '#f0e2c4', floor: '#b3854c', prop: 'camera', light: 'window-left', fig: ENG },
    { wall: '#3a4250', floor: '#2a2420', prop: 'smartphone', light: 'bulb', fig: BOSS },
    { wall: '#d8cfc0', floor: '#8a7a63', prop: 'document', light: 'window-right', fig: ENG },
  ];
  drawSplitPanels(ctx, W, H, 'three-columns', 'ink', (c2, p, k) => {
    const pn = panels[k];
    drawRoom(c2, p.w, p.h, { warm: k === 0, wall: pn.wall, floor: pn.floor, window: k !== 1, picture: false });
    drawProp(c2, pn.prop, p.w * 0.16, p.h * 0.44, p.w * 0.68, p.h * 0.40, {});
    drawFigure(c2, p.w * 0.52, p.h * 0.98, p.h * 0.62, pn.fig, { bodyType: pn.fig.silhouette, hands: 'hold' });
    c2.save();
    c2.beginPath(); c2.rect(0, 0, p.w, p.h); c2.clip();
    applyLight(c2, p.w, p.h, pn.light);
    c2.restore();
  });
  grainAndVignette(ctx, W, H, 0.035);
}

function frame4() {                                    // a legible document on an editorial desk
  drawRoom(ctx, W, H, { warm: true, wall: '#c8bda6', floor: '#8a7a5f', window: false, picture: false });
  const dw = W * 0.46, dh = dw * 1.28, dx = (W - dw) / 2, dy = H * 0.10;
  // the page
  ctx.save();
  ctx.shadowColor = 'rgba(30,20,10,0.35)'; ctx.shadowBlur = 40; ctx.shadowOffsetY = 18;
  ctx.fillStyle = '#fdf8ec';
  ctx.fillRect(dx, dy, dw, dh);
  ctx.restore();
  ctx.strokeStyle = PALETTE.ink; ctx.lineWidth = 3; ctx.strokeRect(dx, dy, dw, dh);
  // legible text, taken from the script: 1975, KODAK, NO FILM, BANKRUPT
  ctx.fillStyle = '#1a1612';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = 'bold ' + Math.round(dw * 0.055) + 'px Arial';
  ctx.fillText('1975', dx + dw / 2, dy + dh * 0.10);
  ctx.font = 'bold ' + Math.round(dw * 0.13) + 'px Arial Black, Arial';
  ctx.fillText('KODAK', dx + dw / 2, dy + dh * 0.26);
  ctx.font = 'bold ' + Math.round(dw * 0.085) + 'px Arial Black, Arial';
  ctx.fillText('NO FILM', dx + dw / 2, dy + dh * 0.42);
  // a rule and two blocks of body text, so it reads as a document rather than a poster
  ctx.strokeStyle = '#1a1612'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(dx + dw * 0.10, dy + dh * 0.50); ctx.lineTo(dx + dw * 0.90, dy + dh * 0.50); ctx.stroke();
  ctx.fillStyle = 'rgba(26,22,18,0.55)';
  for (let i = 0; i < 6; i++) {
    ctx.fillRect(dx + dw * 0.10, dy + dh * (0.56 + i * 0.045), dw * (0.80 - (i % 3) * 0.10), dh * 0.014);
  }
  // the stamp, rotated, in red
  ctx.save();
  ctx.translate(dx + dw * 0.66, dy + dh * 0.80);
  ctx.rotate(-0.14);
  ctx.strokeStyle = '#b3312a'; ctx.lineWidth = 6;
  ctx.strokeRect(-dw * 0.20, -dh * 0.055, dw * 0.40, dh * 0.11);
  ctx.fillStyle = '#b3312a';
  ctx.font = 'bold ' + Math.round(dw * 0.075) + 'px Arial Black, Arial';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('BANKRUPT', 0, 0);
  ctx.restore();
  applyLight(ctx, W, H, 'pendant', { strength: 1.15 });
  grainAndVignette(ctx, W, H, 0.035);
}

const frames = [frame1, frame2, frame3, frame4];
let i = 0;
window.__next = () => { if (i >= frames.length) return false; ctx.clearRect(0, 0, W, H); frames[i++](); return true; };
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
page.on('console', (m) => { const t = m.text(); if (!t.includes('404')) console.error('[page]', t); });
await page.goto(`http://127.0.0.1:${srv.address().port}/index.html`, { waitUntil: 'load' });
await page.waitForFunction('window.__ready === true', { timeout: 60000, polling: 200 });
fs.mkdirSync(outDir, { recursive: true });
const names = ['1_dialogue', '2_night_room', '3_split_panels', '4_document'];
const written = [];
for (let k = 0; k < names.length; k++) {
  await page.evaluate(() => window.__next());
  const out = path.join(outDir, `${names[k]}.png`);
  await page.screenshot({ path: out, clip: { x: 0, y: 0, width: W, height: H } });
  written.push(out);
}
await browser.close(); srv.close();
console.log(`v6style: ${written.length} frame(s)`);
for (const w of written) console.log('  ', w);
