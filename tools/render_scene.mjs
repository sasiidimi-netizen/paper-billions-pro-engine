#!/usr/bin/env node
// Render ONE described scene to a still. This is the scene generator's output path: it takes a scene description
// (projects/<topic>/scene.json), serves it with the harvested palette, and writes one PNG at the asked size.
//   node tools/render_scene.mjs --scene projects/toysrus/scene.json --out /downloads/toysrus_scene_v1.png [--size 1920x1080]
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
const scenePath = path.resolve(flag('--scene') || '');
const outPath = path.resolve(flag('--out') || '/downloads/scene.png');
const size = flag('--size', '1920x1080');
const [W, H] = size.split('x').map(Number);
if (!fs.existsSync(scenePath)) { console.error('error: --scene needs a scene description file'); process.exit(1); }
const desc = JSON.parse(fs.readFileSync(scenePath, 'utf8'));
const palette = JSON.parse(fs.readFileSync(path.join(ROOT, 'config', 'style_tokens.json'), 'utf8')).scene_palette;
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.png': 'image/png', '.json': 'application/json' };
const data = { '/scene.json': desc, '/palette.json': palette };
const srv = await new Promise((res) => {
  const s = http.createServer((req, rsp) => {
    const url = decodeURIComponent(req.url.split('?')[0]);
    if (data[url]) { rsp.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); return rsp.end(JSON.stringify(data[url])); }
    const p = url.startsWith('/node_modules/') ? path.join(ROOT, url) : path.join(ENGINE, url);
    if (!fs.existsSync(p) || fs.statSync(p).isDirectory()) { rsp.writeHead(404); return rsp.end(); }
    rsp.writeHead(200, { 'Content-Type': MIME[path.extname(p).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    fs.createReadStream(p).pipe(rsp);
  });
  s.listen(0, '127.0.0.1', () => res(s));
});
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader', '--force-color-profile=srgb', '--hide-scrollbars', '--mute-audio'],
  defaultViewport: { width: W, height: H, deviceScaleFactor: 1 }, protocolTimeout: 600000 });
const page = await browser.newPage();
page.on('pageerror', (e) => console.error('[pageerror]', e.message));
if (process.env.PBDEBUG) page.on('console', (m) => console.error('[page]', m.text()));
await page.goto(`http://127.0.0.1:${srv.address().port}/scene.html?w=${W}&h=${H}`, { waitUntil: 'load' });
await page.waitForFunction('window.__ready === true || !!window.__error', { timeout: 300000, polling: 300 });
const err = await page.evaluate(() => window.__error);
if (err) { console.error('scene failed:\n' + err); await browser.close(); srv.close(); process.exit(1); }
await page.evaluate(() => window.renderStill());
fs.mkdirSync(path.dirname(outPath), { recursive: true });
await page.screenshot({ path: outPath, type: 'png', clip: { x: 0, y: 0, width: W, height: H }, optimizeForSpeed: true });
const meta = await page.evaluate(() => window.__meta);
await browser.close(); srv.close();
console.log(`wrote ${outPath} ${W}x${H}  items=${meta.boxes} lights=${meta.lights}`);
