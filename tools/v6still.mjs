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
const html = `<!doctype html><html><body style="margin:0;background:#000">
<canvas id="c" width="${W}" height="${H}"></canvas>
<script type="module">
import { drawScene, cameraTransform, grainAndVignette } from '/engine/js/v6/scene2d.js';
const c = document.getElementById('c'); const ctx = c.getContext('2d');
const scene = ${JSON.stringify(scene)};
ctx.save(); cameraTransform(ctx, ${W}, ${H}, scene.cam || {}); drawScene(ctx, ${W}, ${H}, scene); ctx.restore();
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
await page.screenshot({ path: out, clip: { x: 0, y: 0, width: W, height: H } });
await browser.close(); srv.close();
console.log('wrote', out);
