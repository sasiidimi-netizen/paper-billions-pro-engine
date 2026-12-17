#!/usr/bin/env node
// v6render.mjs : turn a v6 shot spec into pictures. Stills first, film second, so a bad shot costs a frame and not
// a render.
//
//   node tools/v6render.mjs --spec projects/kodakfilm/v6_shots.json --stills /tmp/v6stills
//   node tools/v6render.mjs --spec ... --stills ... --shot k_c1b1 --out /tmp/one.png
//
// Nothing about the film is baked in here: the cast comes from the engine's descriptor builder, the poses from
// posesFor(shotId), the sets from the shot's own entry, and the primitives from engine/js/v6/primitives.js. This
// file is a projector, not a story.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.dirname(HERE);
let puppeteer;
try { ({ default: puppeteer } = await import('puppeteer')); } catch (e) { console.error('puppeteer missing'); process.exit(1); }

const argv = process.argv.slice(2);
const flag = (n, d = null) => { const i = argv.indexOf(n); return i < 0 ? d : argv[i + 1]; };
const specPath = flag('--spec', path.join(ROOT, 'projects', 'kodakfilm', 'v6_shots.json'));
const stillsDir = flag('--stills', path.join(ROOT, 'projects', 'kodakfilm', 'out', 'v6_stills'));
const onlyShot = flag('--shot', null);
const singleOut = flag('--out', null);
// --plate set=path (repeatable): a set's background can be a picture instead of a drawing. The light pass, the cast
// and the foreground are drawn over it exactly as before, so choosing between drawn sets and plates is a file.
const plateArgs = [];
for (let i = 0; i < argv.length; i++) if (argv[i] === '--plate') plateArgs.push(argv[i + 1]);
const PLATES = {};
for (const a of plateArgs) {
  const [id, ...rest] = String(a || '').split('=');
  const p = rest.join('=');
  if (!id || !p || !fs.existsSync(p)) { console.error('v6render: bad --plate', a); process.exit(2); }
  const ext = path.extname(p).slice(1).toLowerCase() || 'png';
  PLATES[id] = `data:image/${ext === 'jpg' ? 'jpeg' : ext};base64,${fs.readFileSync(p).toString('base64')}`;
}
const W = 1920, H = 1080;

const { buildFor, posesFor } = await import(path.join(ROOT, 'engine/js/v6/characters.js'));
const spec = JSON.parse(fs.readFileSync(specPath, 'utf8'));

// ---- cast: one descriptor per role, built once for the whole film, then posed per shot
const cast = {};
const avoid = [];
for (const shot of spec.shots) {
  for (const role of shot.cast || []) {
    if (!cast[role]) {
      const b = buildFor(role, shot.family || 'office', avoid);
      avoid.push(b.key);
      cast[role] = b;
    }
  }
}

// ---- sets: a set is a room, a light and where the cast stands. Data, so a new set is an entry, not code.
const SETS = {
  // a set is a room plus furniture. The furniture is drawn from the prop library, so a new set is an entry here
  // and a new room is a prop, not code.
  workshop: { room: { warm: true, wall: '#d9c49a', floor: '#a97b45' }, light: 'window-left', figures: [{ x: 0.44, h: 0.70 }, { x: 0.70, h: 0.66 }],
    props: [{ id: 'workbench', x: 0.02, y: 0.52, w: 0.40, h: 0.34, layer: 'mid' },
            { id: 'filingWall', x: 0.74, y: 0.22, w: 0.20, h: 0.34, layer: 'back' },
            { id: 'crate', x: 0.03, y: 0.62, w: 0.10, h: 0.15, layer: 'mid' },
            { id: 'crate', x: 0.78, y: 0.70, w: 0.15, h: 0.22, layer: 'front' }] },
  boardroom: { room: { warm: true, wall: '#e2c69c', floor: '#8d6238', picture: false }, light: 'pendant', figures: [{ x: 0.30, h: 0.68 }, { x: 0.60, h: 0.70 }],
    props: [{ id: 'chair', x: 0.26, y: 0.40, w: 0.10, h: 0.30, layer: 'back' },
            { id: 'chair', x: 0.52, y: 0.38, w: 0.11, h: 0.32, layer: 'back' },
            { id: 'chair', x: 0.74, y: 0.40, w: 0.10, h: 0.30, layer: 'back' },
            { id: 'boardTable', x: 0.16, y: 0.56, w: 0.66, h: 0.26, layer: 'mid' },
            { id: 'filingWall', x: 0.02, y: 0.20, w: 0.16, h: 0.30, layer: 'back' }] },
  lab: { room: { warm: false, window: true, picture: false, wall: '#cfdde4', floor: '#9aa9b0' }, light: 'window-right', figures: [{ x: 0.34, h: 0.68 }, { x: 0.64, h: 0.66 }],
    props: [{ id: 'labBench', x: 0.48, y: 0.54, w: 0.40, h: 0.32, layer: 'mid' },
            { id: 'crate', x: 0.06, y: 0.62, w: 0.11, h: 0.16, layer: 'mid' }] },
  desk: { room: { warm: true, wall: '#efe6d2', floor: '#c8b28c' }, light: 'pendant', figures: [{ x: 0.28, h: 0.66 }],
    props: [{ id: 'workbench', x: 0.10, y: 0.56, w: 0.50, h: 0.30, layer: 'mid' }] },
  vault: { room: { warm: false, window: false, picture: false, wall: '#5c2c28', floor: '#3a1f1d' }, light: 'bulb', figures: [],
    props: [{ id: 'vaultDoor', x: 0.42, y: 0.16, w: 0.22, h: 0.42, layer: 'back' }] },
  board: { room: { warm: true }, figures: [], props: [] },
};
function shotData(shot) {
  const set = SETS[shot.set] || SETS.workshop;
  const roles = shot.cast || [];
  const poses = posesFor(roles.length ? roles : ['narrator'], shot.id);
  const figures = roles.map((role, i) => {
    const place = set.figures[i] || { x: 0.3 + i * 0.22, h: 0.7 };
    return {
      x: Math.round(W * place.x), h: Math.round(H * place.h),
      design: { ...cast[role], hat: cast[role].hat ?? null },
      pose: { ...(poses[role] ? { ...POSES_REF[poses[role]] } : {}), bodyType: cast[role].silhouette },
    };
  });
  return {
    id: shot.id, primitive: shot.primitive, layout: shot.layout || 'two-columns', style: shot.style || 'ink',
    room: set.room, figures, light: shot.light || set.light || 'window-left',
    // a --plate named after the SET replaces that set's background; a shot can also name its own plate
    plate: shot.plate || set.plate || (PLATES[shot.set] ? shot.set : null),
    plateOpts: shot.plateOpts || set.plateOpts || {},
    props: [
      ...(set.props || []).map((pr) => ({ ...pr, x: W * pr.x, y: H * pr.y, w: W * pr.w, h: H * pr.h })),
      ...(shot.props || []).map((id, i) => ({
        id, x: W * (0.14 + i * 0.24), y: H * 0.56, w: W * 0.19, h: H * 0.30, layer: 'front',
      })),
    ],
    corkItems: (shot.items || []).map((id) => ({ prop: id, label: '' })),
    mapTone: shot.mapTone, mapPoints: shot.mapPoints, mapProgress: shot.mapProgress,
    // a split shot can give each panel its own content; without that, three panels of the same person say one
    // thing three times
    panels: (shot.panels || []).map((pn) => ({
      props: (pn.props || []).map((id, i) => ({ id, x: 0.14 + i * 0.42, y: 0.34, w: 0.42, h: 0.40, layer: 'mid' })),
      roles: (pn.roles || []).map((role) => ({
        design: { ...cast[role], hat: cast[role].hat ?? null },
        pose: { ...(poses[role] ? { ...POSES_REF[poses[role]] } : {}), bodyType: cast[role].silhouette },
      })),
    })),
    holdProp: shot.holds && shot.holds[0] ? { id: shot.holds[0] } : null,
  };
}

// the pose presets, read from the engine source so this file carries no second copy of them
const sceneSrc = fs.readFileSync(path.join(ROOT, 'engine/js/v6/scene2d.js'), 'utf8');
const posesBlock = sceneSrc.slice(sceneSrc.indexOf('export const POSES'), sceneSrc.indexOf('export const POSE_IDS'));
const POSES_REF = {};
for (const m of posesBlock.matchAll(/^ {2}(\w+):\s*(\{[^}]*\}),$/gm)) {
  POSES_REF[m[1]] = Function(`return (${m[2]})`)();
}

const shots = (onlyShot ? spec.shots.filter((s) => s.id === onlyShot) : spec.shots).map(shotData);
if (!shots.length) { console.error('no shot matched', onlyShot); process.exit(2); }

const html = `<!doctype html><html><body style="margin:0;background:#000">
<canvas id="c" width="${W}" height="${H}"></canvas>
<script type="module">
import { drawScene, setPropRenderer, drawRoom, drawFigure, grainAndVignette, PALETTE } from '/engine/js/v6/scene2d.js';
import { applyLight, LIGHT_RIGS } from '/engine/js/v6/light.js';
import { drawProp } from '/engine/js/v6/props.js';
import { drawSplitPanels, drawCorkboard, drawMapJourney } from '/engine/js/v6/primitives.js';
setPropRenderer(drawProp);
const c = document.getElementById('c'); const ctx = c.getContext('2d');
const shots = ${JSON.stringify(shots)};
const PLATES = ${JSON.stringify(PLATES)};
const loaded = {};
for (const [id, src] of Object.entries(PLATES)) {
  const img = new Image();
  img.src = src;
  await img.decode();
  loaded[id] = img;
}
const W = ${W}, H = ${H};
function drawShot(ctx, s) {
  if (s.primitive === 'map_journey') {
    drawMapJourney(ctx, W, H, { tone: s.mapTone || 'atlas', points: s.mapPoints || [], progress: s.mapProgress ?? 1 });
    grainAndVignette(ctx, W, H, 0.08);
    return;
  }
  if (s.primitive === 'evidence_corkboard') {
    drawCorkboard(ctx, W, H, { tone: 'cork', layout: 'scattered', string: 'chain' }, s.corkItems);
    return;
  }
  if (s.primitive === 'split_panels') {
    drawSplitPanels(ctx, W, H, s.layout, s.style, (c2, p, k) => {
      const pn = s.panels[k] || null;
      drawRoom(c2, p.w, p.h, { window: k % 2 === 0, picture: k % 3 === 0 });
      // panel content is drawn in panel units: props are fractions of the panel, figures are a fraction of its height
      for (const pr of (pn ? pn.props : [])) {
        drawProp(c2, pr.id, pr.x * p.w, pr.y * p.h, pr.w * p.w, pr.h * p.h, {});
      }
      if (pn) {
        pn.roles.forEach((f, i) => {
          drawFigure(c2, p.w * (0.5 + (i - (pn.roles.length - 1) / 2) * 0.26), p.h * 0.96, p.h * 0.70, f.design, f.pose);
        });
      } else {
        const scale = p.h / H;
        for (const f of s.figures) drawFigure(c2, f.x * (p.w / W), p.h * 0.96, f.h * scale, f.design, f.pose);
      }
    });
    return;
  }
  if (s.primitive === 'doc_ui_zoom') {
    // the document is ON something. A white page filling the frame measured 0.821 mean luma - the brightest shot
    // in the film by a mile, and outside the band his acceptance test sets. The desk and the room around it are
    // what a document zoom looks like when it belongs to a film rather than to a filing cabinet.
    drawRoom(ctx, W, H, { window: true, picture: false });
    ctx.fillStyle = 'rgba(60,40,20,0.18)';
    ctx.fillRect(0, 0, W, H);
    const dw = W * 0.42, dh = dw * 1.3;
    drawProp(ctx, 'document', (W - dw) / 2, H * 0.16, dw, dh, {});
    grainAndVignette(ctx, W, H, 0.11);
    return;
  }
  drawScene(ctx, W, H, { room: s.room, figures: s.figures, props: s.props, grain: 0.04, light: s.light,
                         plate: s.plate ? loaded[s.plate] : null, plateOpts: s.plateOpts }, applyLight);
}
let i = 0;
window.__next = () => {
  if (i >= shots.length) return false;
  drawShot(ctx, shots[i++]);
  return true;
};
window.__count = shots.length;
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

fs.mkdirSync(stillsDir, { recursive: true });
const written = [];
for (let i = 0; i < shots.length; i++) {
  await page.evaluate(() => window.__next());
  const out = singleOut || path.join(stillsDir, `${String(i).padStart(2, '0')}_${shots[i].id}.png`);
  await page.screenshot({ path: out, clip: { x: 0, y: 0, width: W, height: H } });
  written.push(out);
}
await browser.close(); srv.close();
console.log(`v6render: ${written.length} still(s)`);
for (const w of written) console.log('  ', w);
