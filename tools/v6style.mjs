#!/usr/bin/env node
// v6style.mjs : the four-frame style sheet. Not a film, not a storyboard - four frames that test the look.
//
//   node tools/v6style.mjs --out /tmp/v6style
//
//   1 close-up dialogue with props   2 a night room       3 a distinct three-panel split      4 a legible document
//
// Every frame is drawn by the same engine the film uses: the figure renderer, the prop library, the split-panel
// primitive and the light pass. If a frame here reads as Flash puppets, the film will too.
//
// Pass three (the six bugs from his notes): the desk sits cleanly in front of the figure with nothing intersecting,
// the held prop is between the hands with the hands drawn over it, hair is anchored to the skull arc, every glow has
// a lamp or a window under it, the three panels carry three different people in three different rooms, the night room
// has a city and a desk, and the document carries readable words with the bankruptcy dated 2012.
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
import { drawSplitPanels } from '/engine/js/v6/primitives.js';
import { applyLight, lightEmitter } from '/engine/js/v6/light.js';
setPropRenderer(drawProp);
const c = document.getElementById('c'), ctx = c.getContext('2d');
const W = ${W}, H = ${H};

const ENG = { skin: '#e8b98c', hair: '#2b2118', hairStyle: 'short', glasses: false, shirt: '#6f8f74',
              shirtStyle: 'shirt', build: 1.0, hat: null, moustache: false, face: 'oval', expression: 'smile', silhouette: 'straight' };
const BOSS = { skin: '#c98f63', hair: '#4a3a2a', hairStyle: 'flat', glasses: true, shirt: '#3f4b5c',
               shirtStyle: 'tie', build: 1.02, hat: null, moustache: false, face: 'square', expression: 'worried', silhouette: 'broad' };
// a third person, so the split panels are three people and not one shirt three times
const EDITOR = { skin: '#dda878', hair: '#5a3a24', hairStyle: 'bob', glasses: false, shirt: '#7a4a62',
                 shirtStyle: 'blouse', build: 0.96, hat: null, moustache: false, face: 'long', expression: 'flat', silhouette: 'slim' };

// a prop held between two hands, with the hands drawn over it: the object is IN the hands, not pasted in front
function held(ctx2, id, x, groundY, h, design, wFrac, hFrac) {
  const a = handPoint(x, groundY, h, { hands: 'hold' }, -1);
  const b = handPoint(x, groundY, h, { hands: 'hold' }, 1);
  const cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
  drawProp(ctx2, id, cx - h * wFrac / 2, cy - h * hFrac / 2, h * wFrac, h * hFrac, {});
  drawHandOver(ctx2, a.x, a.y + h * 0.012, h, design);
  drawHandOver(ctx2, b.x, b.y + h * 0.012, h, design);
  return { cx, cy, a, b };
}

function frame1() {                                    // close-up dialogue, a camera in his hands over a desk
  drawRoom(ctx, W, H, { warm: true, wall: '#e8cba0', floor: '#96663a', window: true, windowX: 0.10, picture: false });
  // the desk stands IN FRONT of the engineer: his legs are behind it and nothing intersects. His hips are at 0.71 of
  // the frame and the desk top is at 0.72, so the desk covers the legs and never cuts the torso.
  drawFigure(ctx, W * 0.34, H * 0.99, H * 0.92, ENG, { bodyType: 'straight', hands: 'hold' });
  // the desk is drawn AFTER the figure, so it stands in front of his legs. Drawing it first is what put his legs
  // through the desktop in the last sheet.
  drawProp(ctx, 'desk', 0, H * 0.72, W * 0.66, H * 0.30, {});
  const deskTop = H * 0.72 + H * 0.30 * 0.14;
  // things sit ON the desk: the desk's top surface is at 0.14 of its own box, so an item's bottom is placed there
  drawProp(ctx, 'mug', W * 0.06, deskTop - H * 0.075, W * 0.06, H * 0.075, {});
  drawProp(ctx, 'stackPaper', W * 0.50, deskTop - H * 0.07, W * 0.11, H * 0.07, {});
  // the camera is in his hands, above the desk, with the hands over the body of it
  const held1 = held(ctx, 'camera', W * 0.34, H * 0.99, H * 0.92, ENG, 0.22, 0.16);
  // the boss stands clear of the desk, holding the memo up
  drawFigure(ctx, W * 0.74, H * 0.99, H * 0.88, BOSS, { bodyType: 'broad', hands: 'hold' });
  held(ctx, 'memoCard', W * 0.74, H * 0.99, H * 0.88, BOSS, 0.17, 0.22);
  // foreground: the near edge of the desk, darkest thing in the frame, so the picture has three depths
  ctx.save();
  ctx.fillStyle = '#6d4a24';
  ctx.beginPath();
  ctx.moveTo(0, H * 0.955); ctx.lineTo(W, H * 0.93); ctx.lineTo(W, H); ctx.lineTo(0, H); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = PALETTE.ink; ctx.lineWidth = 4; ctx.stroke();
  ctx.restore();
  // the light comes from the window that is in the frame, at the window's own position
  applyLight(ctx, W, H, 'window-left', { x: 0.20, y: 0.22 });
  grainAndVignette(ctx, W, H, 0.035);
}

function frame2() {                                    // night room: a city outside, a desk with a lamp and papers
  drawRoom(ctx, W, H, { warm: false, wall: '#2a3242', floor: '#241d1a', window: true, windowX: 0.05,
                        skyline: true, reflect: true, picture: false });
  // the desk sits in front of the figure, so he stands behind it
  drawFigure(ctx, W * 0.50, H * 0.97, H * 0.80, BOSS, { bodyType: 'broad', hands: 'pockets', shadowAlpha: 0.40 });
  // the desk in front of him, drawn after the figure so his legs are behind it
  drawProp(ctx, 'desk', W * 0.22, H * 0.70, W * 0.70, H * 0.32, {});
  const deskTop = H * 0.70 + H * 0.32 * 0.14;
  // on the desk: a lamp, a mug, a stack of paper, a document. The lamp is the source of the light pass.
  drawProp(ctx, 'deskLamp', W * 0.255, deskTop - H * 0.225, W * 0.115, H * 0.225, {});
  const lampX = W * 0.255 + W * 0.115 * 0.80, lampY = deskTop - H * 0.225 + H * 0.225 * 0.22;
  drawProp(ctx, 'mug', W * 0.40, deskTop - H * 0.065, W * 0.05, H * 0.065, {});
  drawProp(ctx, 'stackPaper', W * 0.60, deskTop - H * 0.065, W * 0.10, H * 0.065, {});
  drawProp(ctx, 'document', W * 0.72, deskTop - H * 0.09, W * 0.07, H * 0.09, {});
  // the wall on the right is not empty: a clock, and the papers a night desk has
  drawProp(ctx, 'clock', W * 0.86, H * 0.18, W * 0.08, H * 0.14, {});
  // foreground: a chair back nearest the camera, dark and out of focus
  ctx.save();
  ctx.fillStyle = 'rgba(18,15,13,0.94)';
  ctx.beginPath();
  ctx.moveTo(W * 0.02, H); ctx.lineTo(W * 0.06, H * 0.74); ctx.lineTo(W * 0.20, H * 0.71);
  ctx.lineTo(W * 0.24, H); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(240,230,210,0.10)'; ctx.lineWidth = 6; ctx.stroke();
  ctx.restore();
  applyLight(ctx, W, H, 'desk-lamp', { x: lampX / W, y: lampY / H });
  lightEmitter(ctx, lampX, lampY, H * 0.13, [255, 198, 122], 0.60);
  grainAndVignette(ctx, W, H, 0.035);
}

function frame3() {                                    // three panels, three people, three rooms, three angles
  const panels = [
    { wall: '#efdfbe', floor: '#b3854c', windowX: 0.04, skyline: false, light: 'window-left', furniture: 'filingWall',
      fig: ENG, prop: 'camera', wf: 0.22, hf: 0.16, zoom: 1.18, dx: -0.04, dy: -0.02, emitter: null },
    { wall: '#2c3242', floor: '#241d1a', windowX: 0.46, skyline: true, light: 'screen', furniture: 'desk',
      fig: BOSS, prop: 'smartphone', wf: 0.11, hf: 0.19, zoom: 1.06, dx: 0.02, dy: 0, emitter: 'screen' },
    { wall: '#3f6b6b', floor: '#2e4a4a', windowX: 0.04, skyline: false, light: 'window-left', furniture: 'chair',
      fig: EDITOR, prop: 'memoCard', wf: 0.24, hf: 0.30, zoom: 1.10, dx: -0.02, dy: 0.01, emitter: null },
  ];
  drawSplitPanels(ctx, W, H, 'three-columns', 'ink', (c2, p, k) => {
    const pn = panels[k];
    c2.save();
    // each panel gets its own angle: a push-in on a different point, so three panels are three shots
    c2.translate(p.w * (0.5 + pn.dx), p.h * (0.5 + pn.dy));
    c2.scale(pn.zoom, pn.zoom);
    c2.translate(-p.w * 0.5, -p.h * 0.5);
    drawRoom(c2, p.w, p.h, { warm: k === 0, wall: pn.wall, floor: pn.floor, window: true,
                             windowX: pn.windowX, skyline: pn.skyline, reflect: !!pn.skyline, picture: false });
    // each panel gets furniture of its own, so no two panels are the same empty room
    if (pn.furniture === 'filingWall') drawProp(c2, 'filingWall', p.w * 0.62, p.h * 0.30, p.w * 0.34, p.h * 0.34, {});
    if (pn.furniture === 'desk') drawProp(c2, 'desk', p.w * 0.02, p.h * 0.70, p.w * 0.96, p.h * 0.34, {});
    if (pn.furniture === 'chair') drawProp(c2, 'chair', p.w * 0.70, p.h * 0.52, p.w * 0.24, p.h * 0.36, {});
    const fx = p.w * 0.50, fy = p.h * 0.97, fh = p.h * 0.60;
    drawFigure(c2, fx, fy, fh, pn.fig, { bodyType: pn.fig.silhouette, hands: 'hold' });
    const hp = held(c2, pn.prop, fx, fy, fh, pn.fig, pn.wf, pn.hf);
    if (pn.furniture === 'desk') drawProp(c2, 'desk', p.w * 0.02, p.h * 0.74, p.w * 0.96, p.h * 0.34, {});
    if (pn.emitter === 'screen') lightEmitter(c2, hp.cx, hp.cy, p.h * 0.16, [150, 205, 255], 0.42);
    c2.save();
    c2.beginPath(); c2.rect(0, 0, p.w, p.h); c2.clip();
    if (pn.emitter === 'screen') applyLight(c2, p.w, p.h, 'screen', { x: hp.cx / p.w, y: hp.cy / p.h });
    else applyLight(c2, p.w, p.h, pn.light);
    c2.restore();
    c2.restore();
  });
  grainAndVignette(ctx, W, H, 0.035);
}

function frame4() {                                    // two documents on an editorial desk, both legible
  drawRoom(ctx, W, H, { warm: true, wall: '#c8bda6', floor: '#8a7a5f', window: false, picture: false });
  // the desk surface the papers lie on: one wood plane from the far edge down out of frame, so the documents sit
  // ON something instead of hanging on the wall
  const far = H * 0.56;
  const wg = ctx.createLinearGradient(0, far, 0, H);
  wg.addColorStop(0, '#8d6234'); wg.addColorStop(1, '#6b4826');
  ctx.fillStyle = wg; ctx.fillRect(0, far, W, H - far);
  ctx.strokeStyle = 'rgba(40,26,12,0.30)'; ctx.lineWidth = 3;
  for (let i = 1; i < 9; i++) { const y = far + (H - far) * (i / 9) ** 1.5; ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
  ctx.strokeStyle = PALETTE.ink; ctx.lineWidth = 6;
  ctx.beginPath(); ctx.moveTo(0, far); ctx.lineTo(W, far); ctx.stroke();
  // a pendant lamp in the frame, so the warm pool has a visible origin
  drawProp(ctx, 'pendantLamp', W * 0.42, -H * 0.02, W * 0.16, H * 0.34, {});
  const lampX = W * 0.42 + W * 0.16 * 0.5, lampY = H * 0.32 - H * 0.02 + H * 0.34 * 0.02;

  // ---- the 1975 memo: real words, small, in the page
  const dw = W * 0.36, dh = dw * 1.34, dx = W * 0.08, dy = H * 0.24;
  ctx.save();
  ctx.translate(dx + dw / 2, dy + dh / 2); ctx.rotate(-0.035); ctx.translate(-dw / 2, -dh / 2);
  ctx.shadowColor = 'rgba(30,20,10,0.35)'; ctx.shadowBlur = 34; ctx.shadowOffsetY = 16;
  ctx.fillStyle = '#fdf8ec'; ctx.fillRect(0, 0, dw, dh);
  ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
  ctx.strokeStyle = PALETTE.ink; ctx.lineWidth = 3; ctx.strokeRect(0, 0, dw, dh);
  ctx.fillStyle = '#efe2c6'; ctx.fillRect(0, 0, dw, dh * 0.12);
  ctx.strokeStyle = PALETTE.ink; ctx.lineWidth = 2; ctx.strokeRect(0, 0, dw, dh * 0.12);
  ctx.fillStyle = '#1a1612'; ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.font = 'bold ' + Math.round(dw * 0.036) + 'px Arial';
  ctx.fillText('MEMO', dw * 0.06, dh * 0.06);
  ctx.textAlign = 'right';
  ctx.fillText('1975', dw * 0.94, dh * 0.06);
  ctx.textAlign = 'center';
  ctx.font = 'bold ' + Math.round(dw * 0.11) + 'px Arial Black, Arial';
  ctx.fillText('KODAK', dw * 0.5, dh * 0.21);
  ctx.font = 'bold ' + Math.round(dw * 0.062) + 'px Arial Black, Arial';
  ctx.fillText('NO FILM', dw * 0.5, dh * 0.30);
  ctx.strokeStyle = '#1a1612'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(dw * 0.08, dh * 0.36); ctx.lineTo(dw * 0.92, dh * 0.36); ctx.stroke();
  // the body of the memo, in his own words, small enough to read as text and large enough to actually read
  ctx.textAlign = 'left';
  ctx.font = Math.round(dw * 0.030) + 'px Arial';
  ctx.fillStyle = 'rgba(26,22,18,0.88)';
  const memo = ['In 1975, a young engineer at Kodak built', 'something strange: a camera with no film.',
                'It was heavy, slow, and the pictures were', 'blurry.', 'But it worked.'];
  memo.forEach((line, i) => ctx.fillText(line, dw * 0.08, dh * (0.43 + i * 0.062)));
  ctx.font = Math.round(dw * 0.024) + 'px Arial';
  ctx.fillStyle = 'rgba(26,22,18,0.62)';
  const memo2 = ['Kodak made its money from film, and this', 'machine did not need any.',
                 'So they kept it quiet and went on selling film.'];
  memo2.forEach((line, i) => ctx.fillText(line, dw * 0.08, dh * (0.79 + i * 0.052)));
  ctx.strokeStyle = 'rgba(26,22,18,0.35)'; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(dw * 0.08, dh * 0.745); ctx.lineTo(dw * 0.92, dh * 0.745); ctx.stroke();
  ctx.restore();

  // ---- the 2012 card: the bankruptcy belongs to 2012, so the stamp is on a card that says 2012
  const cw = W * 0.26, ch = cw * 0.80, cx = W * 0.56, cy = H * 0.36;
  ctx.save();
  ctx.translate(cx + cw / 2, cy + ch / 2); ctx.rotate(0.045); ctx.translate(-cw / 2, -ch / 2);
  ctx.shadowColor = 'rgba(30,20,10,0.35)'; ctx.shadowBlur = 30; ctx.shadowOffsetY = 14;
  ctx.fillStyle = '#fbf4e4'; ctx.fillRect(0, 0, cw, ch);
  ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
  ctx.strokeStyle = PALETTE.ink; ctx.lineWidth = 3; ctx.strokeRect(0, 0, cw, ch);
  ctx.fillStyle = '#1a1612'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = 'bold ' + Math.round(cw * 0.16) + 'px Arial Black, Arial';
  ctx.fillText('2012', cw * 0.5, ch * 0.20);
  ctx.font = Math.round(cw * 0.055) + 'px Arial';
  ctx.fillStyle = 'rgba(26,22,18,0.85)';
  ctx.fillText('the company that invented', cw * 0.5, ch * 0.42);
  ctx.fillText('the idea ended up filing', cw * 0.5, ch * 0.54);
  ctx.fillText('for bankruptcy', cw * 0.5, ch * 0.66);
  ctx.strokeStyle = '#b3312a'; ctx.lineWidth = 7;
  ctx.strokeRect(cw * 0.08, ch * 0.76, cw * 0.84, ch * 0.18);
  ctx.fillStyle = '#b3312a';
  ctx.font = 'bold ' + Math.round(cw * 0.105) + 'px Arial Black, Arial';
  ctx.fillText('BANKRUPT', cw * 0.5, ch * 0.855);
  ctx.restore();

  // things on the desk beside the papers
  drawProp(ctx, 'mug', W * 0.88, H * 0.80, W * 0.06, H * 0.075, {});
  drawProp(ctx, 'stackPaper', W * 0.02, H * 0.80, W * 0.10, H * 0.07, {});
  applyLight(ctx, W, H, 'ceiling', { x: lampX / W, y: lampY / H });
  lightEmitter(ctx, lampX, lampY, H * 0.10, [255, 206, 140], 0.50);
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
