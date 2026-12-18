#!/usr/bin/env node
// Chunked, resumable frame renderer for the three.js engine.
//
// Why this exists: on a 2-core/2 GB box headless Chrome is killed after roughly 40-110
// frames of this scene, and a PNG screenshot costs 4.4 s/frame against ~0.5 s for a JPEG
// frame at 960x540. So the renderer
//   * opens one browser session per chunk and restarts it,
//   * writes one file per frame, so an interrupted run resumes where it stopped,
//   * stops itself when it reaches a time budget, so it can be driven from a scheduler
//     that gives each process a fixed wall clock,
//   * never re-renders a frame that is already on disk.
//
// usage:
//   node tools/render_chunks.mjs --project DIR --out DIR [--from F] [--to F]
//        [--chunk 60] [--budget 90] [--fmt jpg|png] [--quality 92] [--size 960x540]
//   node tools/render_chunks.mjs --project DIR --still 30,120,700 [--out DIR]   (single frames, png)
//
// Prints one line per session and a final "DONE f0..f1" or "PARTIAL next=<frame>".
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { buildShots } from '../engine/js/timeline.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.dirname(HERE);
const ENGINE = path.join(ROOT, 'engine');
let puppeteer;
try { ({ default: puppeteer } = await import('puppeteer')); } catch (e) {
  console.error('puppeteer is not installed: run "npm install" in ' + ROOT + '\n' + e.message); process.exit(1);
}

const argv = process.argv.slice(2);
const flag = (n, d = null) => { const i = argv.indexOf(n); if (i < 0) return d; const v = argv[i + 1]; argv.splice(i, 2); return v; };
const projDir = path.resolve(flag('--project') || '');
const outDir = path.resolve(flag('--out') || path.join(projDir, 'out', 'frames'));
const stills = flag('--still');
const chunk = parseInt(flag('--chunk', '60'), 10);
const budget = parseFloat(flag('--budget', '90'));
const fmt = flag('--fmt', 'jpg');
const quality = parseInt(flag('--quality', '92'), 10);
const sizeArg = flag('--size', null);
const CHROME = process.env.CHROME_PATH || '/usr/bin/google-chrome';

if (!projDir || !fs.existsSync(path.join(projDir, 'project.json'))) {
  console.error('error: --project DIR with a project.json is required'); process.exit(1);
}
const readJSON = (f, what) => { if (!fs.existsSync(f)) { console.error(`error: missing ${f} (${what})`); process.exit(1); } return JSON.parse(fs.readFileSync(f, 'utf8')); };
const deepMerge = (a, b) => { if (!b) return a; const o = { ...a }; for (const k in b) o[k] = b[k] && typeof b[k] === 'object' && !Array.isArray(b[k]) && a[k] && typeof a[k] === 'object' ? deepMerge(a[k], b[k]) : b[k]; return o; };

const P = readJSON(path.join(projDir, 'project.json'), 'is this a project folder?');
const castSrc = P.cast || 'default';
const cast = deepMerge(readJSON(castSrc.endsWith('.json') ? path.join(projDir, castSrc) : path.join(ROOT, 'cast', castSrc + '.json'), 'cast'), P.castOverrides || {});
const V = readJSON(path.join(projDir, 'out', 'timeline', 'voice.json'), 'run pipeline/4 (voice timeline) first');
const visF = path.join(projDir, 'out', 'timeline', 'visemes.json');
const VIS = fs.existsSync(visF) ? JSON.parse(fs.readFileSync(visF, 'utf8')) : {};
const spec = readJSON(path.join(projDir, 'shots.json'), 'the shot briefs compiled by pipeline/4');
const TL = buildShots(V, spec, P.fps || 30);
const [W, H] = sizeArg ? sizeArg.split('x').map(Number) : (P.size || [960, 540]);

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.woff': 'font/woff', '.png': 'image/png', '.jpg': 'image/jpeg', '.json': 'application/json', '.mp3': 'audio/mpeg', '.wav': 'audio/wav' };
const data = { '/tl.json': TL, '/project.json': P, '/cast.json': cast, '/voice.json': V, '/visemes.json': VIS };
function serve() {
  return new Promise((res) => {
    const srv = http.createServer((req, rsp) => {
      const url = decodeURIComponent(req.url.split('?')[0]);
      if (data[url]) { rsp.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); return rsp.end(JSON.stringify(data[url])); }
      let p;
      if (url.startsWith('/node_modules/')) p = path.join(ROOT, url);
      else if (url.startsWith('/img/')) p = path.join(ROOT, url.slice(4));   // cutout props under assets/
      else p = path.join(ENGINE, url);
      if (!fs.existsSync(p) || fs.statSync(p).isDirectory()) { rsp.writeHead(404); return rsp.end(); }
      rsp.writeHead(200, { 'Content-Type': MIME[path.extname(p).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' });
      fs.createReadStream(p).pipe(rsp);
    });
    srv.listen(0, '127.0.0.1', () => res(srv));
  });
}

async function session(frames, type) {
  const srv = await serve();
  const t0 = Date.now();
  const browser = await puppeteer.launch({
    executablePath: CHROME, headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader', '--force-color-profile=srgb',
           '--hide-scrollbars', '--mute-audio', '--js-flags=--max-old-space-size=512'],
    defaultViewport: { width: W, height: H, deviceScaleFactor: 1 }, protocolTimeout: 600000,
  });
  const page = await browser.newPage();
  page.on('pageerror', (e) => console.error('[pageerror]', e.message));
  if (process.env.PBDEBUG) page.on('console', (m) => console.error('[page]', m.text()));
  const boot = ((Date.now() - t0) / 1000).toFixed(1);
  await page.goto(`http://127.0.0.1:${srv.address().port}/index.html?w=${W}&h=${H}&nopre=1${process.env.PBDEBUG ? '&dbg=1' : ''}`, { waitUntil: 'load' });
  await page.waitForFunction('window.__ready === true || !!window.__error', { timeout: 600000, polling: 500 });
  const err = await page.evaluate(() => window.__error);
  if (err) { console.error('engine failed:\n' + err); await browser.close(); srv.close(); process.exit(1); }
  // STAGE REPORT. When the engine places a prop inside a figure's reach because the description named it but did not
  // place it, that decision is written where an author can read it. A silent placement is the same fault as a silent
  // fallback: the film looks right, nobody knows why, and the next author's shot behaves differently for reasons that
  // are not in the file.
  const staged = await page.evaluate(() => window.__staged || []);
  if (staged.length) {
    const rep = path.join(projDir, 'out', 'stage-report.txt');
    fs.mkdirSync(path.dirname(rep), { recursive: true });
    fs.writeFileSync(rep, '# props the engine staged inside a figure\'s reach\n'
      + '# (the description named the object but did not place it; half a card width is the arm\'s reach)\n'
      + staged.map((l) => '- ' + l).join('\n') + '\n');
    console.log(`staged ${staged.length} prop(s), written to ${rep}`);
    for (const l of staged) console.log('  ' + l);
  }
  // the page is loaded with nopre=1, so nothing has been drawn yet: draw the first frame of each shot before reading
  // what the turn resolver decided, or the report is always empty
  await page.evaluate(() => { const s = window.__shots || []; for (const sh of s) { try { window.renderFrame(sh.f0); } catch (e) {} } });
  const faceClamp = await page.evaluate(() => window.__faceClamp || []);
  if (faceClamp.length) {
    const rep = path.join(projDir, 'out', 'facing-report.txt');
    fs.mkdirSync(path.dirname(rep), { recursive: true });
    fs.writeFileSync(rep, '# turns the engine clamped because a card stops reading as a body past 55 degrees off the lens\n'
      + [...new Set(faceClamp)].map((l) => '- ' + l).join('\n') + '\n');
    console.log(`clamped ${faceClamp.length} facing(s), written to ${rep}`);
  }
  // MOTION TABLE. The camera half of the per-shot motion report comes from the engine, which already measures each
  // shot's travel for the drift gate; tools/motion_report.mjs measures the picture half from the frames and merges them.
  const shotMotion = await page.evaluate(() => window.__shotMotion || []);
  if (shotMotion.length) {
    const mf = path.join(projDir, 'out', 'shot-motion.json');
    fs.mkdirSync(path.dirname(mf), { recursive: true });
    fs.writeFileSync(mf, JSON.stringify({ frames_dir: outDir, ext: type === 'jpeg' ? 'jpg' : 'png', shots: shotMotion }, null, 1));
  }
  const total = await page.evaluate(() => window.__total);
  const made = [];
  let died = null;
  try {
    for (const f of frames) {
      await page.evaluate((f) => { window.renderFrame(f); }, f);
      const shot = await page.screenshot({ type, quality: type === 'jpeg' ? quality : undefined, clip: { x: 0, y: 0, width: W, height: H }, optimizeForSpeed: true });
      const ext = type === 'jpeg' ? 'jpg' : 'png';
      fs.writeFileSync(path.join(outDir, `f${String(f).padStart(5, '0')}.${ext}`), shot);
      made.push(f);
    }
  } catch (e) {
    // the page or the browser went away mid-chunk. The frames already written are on disk and the loop that calls
    // this resumes from them, so a dead session is a short chunk, not a lost run - and it exits cleanly.
    died = e.message;
  } finally {
    try { await browser.close(); } catch (e) { /* already gone */ }
    try { srv.close(); } catch (e) { /* already closed */ }
  }
  return { total, made, boot, died };
}

fs.mkdirSync(outDir, { recursive: true });

if (stills) {
  const list = stills.split(',').map(Number).filter((n) => !Number.isNaN(n));
  const r = await session(list, 'png');
  if (r.died) console.error('still failed:', r.died);
  console.log('stills:', r.made.map((f) => `f${String(f).padStart(5, '0')}.png`).join(' '), 'in', outDir);
  process.exit(0);
}

const f0 = parseInt(flag('--from', '0'), 10);
const f1 = parseInt(flag('--to', String(TL.total)), 10);
const ext = fmt === 'png' ? 'png' : 'jpg';
const type = fmt === 'png' ? 'png' : 'jpeg';
const todo = [];
for (let f = f0; f < Math.min(f1, TL.total); f++) {
  if (!fs.existsSync(path.join(outDir, `f${String(f).padStart(5, '0')}.${ext}`))) todo.push(f);
}
if (!todo.length) { console.log(`DONE ${f0}..${f1 - 1} (all frames already on disk)`); process.exit(0); }
console.log(`${todo.length} frames to render (${f0}..${f1 - 1}), ${W}x${H}, ${fmt}, chunk ${chunk}, budget ${budget}s`);

const start = Date.now();
let done = 0, sessions = 0;
while (done < todo.length) {
  const left = budget - (Date.now() - start) / 1000;
  if (left < 12 && sessions > 0) break;               // not enough time for a boot + a few frames
  const batch = todo.slice(done, done + chunk);
  let r;
  try { r = await session(batch, type); }
  catch (e) { console.error(`session failed before it could render: ${e.message}`); break; }
  sessions++;
  done += r.made.length;
  const el = (Date.now() - start) / 1000;
  if (r.died) console.error(`session ${sessions}: the page went away after ${r.made.length} frames (${r.died}); frames kept`);
  console.log(`session ${sessions}: +${r.made.length} frames (boot ${r.boot}s), ${done}/${todo.length}, ${(el / Math.max(1, done)).toFixed(3)} s/frame wall`);
  if (!r.made.length) { console.error('no frames this session: stopping rather than spinning'); break; }
}
const next = todo[done] ?? null;
console.log(next == null ? `DONE ${f0}..${f1 - 1} (${todo.length} frames this run)` : `PARTIAL next=${next} (${done}/${todo.length} this run)`);
// the motion table is printed at the end of a complete render, so nobody measures it by hand again
if (next == null) {
  try { execFileSync(process.execPath, [path.join(HERE, 'motion_report.mjs'), '--project', projDir], { stdio: 'inherit' }); }
  catch (e) { console.error('motion report failed (the frames are on disk and it can be run by hand): ' + e.message); }
}
process.exit(0);
