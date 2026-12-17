#!/usr/bin/env node
// figcheck.mjs : the per-shot geometry check.
//
//   node tools/figcheck.mjs --project projects/radium            # one still per shot, measured, exit 1 on a fault
//   node tools/figcheck.mjs --project projects/radium --json     # machine-readable
//
// A slot is solved for a body, and the body changes: a topic brings its own generated cast, a pose changes, a set is
// dressed differently. Nothing was checking the result against the geometry, so a figure could stand inside a plant
// or be buried in a box to the neck and every other check would still pass. This measures, for every figure in every
// shot: is the head, the chest, the hips and the knees each visible above whatever the set puts in front of them;
// does the figure's body box cut into furniture; and is every word the set paints entirely inside the frame.
//
// The measurement runs inside the engine page (window.inspectFrame), against the real scene graph for that frame,
// so it sees what the camera sees rather than what the brief assumed.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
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
const asJson = argv.includes('--json');
const only = flag('--shot');
const onlyFrame = flag('--frame');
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
const [W, H] = (P.size || [1280, 720]);

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.woff': 'font/woff', '.png': 'image/png', '.jpg': 'image/jpeg', '.json': 'application/json', '.mp3': 'audio/mpeg', '.wav': 'audio/wav' };
const data = { '/tl.json': TL, '/project.json': P, '/cast.json': cast, '/voice.json': V, '/visemes.json': VIS };
function serve() {
  return new Promise((res) => {
    const srv = http.createServer((req, rsp) => {
      const url = decodeURIComponent(req.url.split('?')[0]);
      if (data[url]) { rsp.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); return rsp.end(JSON.stringify(data[url])); }
      let p;
      if (url.startsWith('/node_modules/')) p = path.join(ROOT, url);
      else if (url.startsWith('/img/')) p = path.join(ROOT, url.slice(4));
      else p = path.join(ENGINE, url);
      if (!fs.existsSync(p) || fs.statSync(p).isDirectory()) { rsp.writeHead(404); return rsp.end(); }
      rsp.writeHead(200, { 'Content-Type': MIME[path.extname(p).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' });
      fs.createReadStream(p).pipe(rsp);
    });
    srv.listen(0, '127.0.0.1', () => res(srv));
  });
}

const srv = await serve();
const browser = await puppeteer.launch({
  executablePath: CHROME, headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader', '--force-color-profile=srgb', '--mute-audio', '--js-flags=--max-old-space-size=512'],
  defaultViewport: { width: W, height: H, deviceScaleFactor: 1 }, protocolTimeout: 600000,
});
const page = await browser.newPage();
page.on('pageerror', (e) => console.error('[pageerror]', e.message));
page.on('console', (m) => { if (m.type() === 'error') console.error('[page]', m.text()); });
await page.goto(`http://127.0.0.1:${srv.address().port}/index.html?w=${W}&h=${H}&nopre=1`, { waitUntil: 'load' });
await page.waitForFunction('window.__ready === true || !!window.__error', { timeout: 600000, polling: 500 });
const err = await page.evaluate(() => window.__error);
if (err) { console.error('engine failed:\n' + err); await browser.close(); srv.close(); process.exit(1); }

const shots = await page.evaluate(() => window.__shots);
const pick = only ? shots.filter((s) => String(s.id) === String(only)) : shots;
const report = [];
for (const s of pick) {
  // several frames per shot, and the WORST one is the verdict: a shot clean at its middle with a prop in the
  // subject's face three frames earlier is not clean. Same rule the framing gate now uses.
  const span = Math.max(1, s.f1 - s.f0);
  const frames = onlyFrame ? [parseInt(onlyFrame, 10)]
    : [...new Set([0.1, 0.45, 0.9].map((u) => Math.floor(s.f0 + span * u)))];
  let worstR = null, worstF = null, worstN = -1;
  for (const f of frames) {
    let r;
    try { r = await page.evaluate((f) => window.inspectFrame(f), f); }
    catch (e) { r = { frame: f, shot: s.id, set: s.set, error: e.message, figures: [], signs: [], axisFaults: [] }; }
    const n = (r.figures || []).reduce((acc, fig) => acc + (fig.hidden ? fig.hidden.length : 0) + (fig.centreInside ? 2 : 0)
      + (fig.cut ? 1 : 0) + ((fig.overlap || 0) > 0.3 ? 1 : 0), 0) + ((r.axisFaults || []).length * 2);
    if (n > worstN) { worstN = n; worstR = r; worstF = f; }
  }
  const r = worstR, f = worstF;
  const faults = [];
  if (r.error) faults.push({ kind: 'error', detail: r.error });
  for (const fig of r.figures || []) {
    // buried: the head is behind something, or the middle of the body is inside a box. That is never framing.
    if (fig.hidden.includes('head') || fig.centreInside)
      faults.push({ kind: 'buried', figure: fig.id, parts: fig.hidden, centreInside: !!fig.centreInside });
    else if (fig.hidden.includes('hips'))
      // the legs are behind a table top: the figure should be seated at it, not standing in a hole
      faults.push({ kind: 'standing_behind_table', figure: fig.id, blockerTop: fig.hipBlockerTop });
    // knees behind a table is normal cinema - a person at a restaurant table has their knees hidden in every
    // film ever shot - so only a hidden head or chest is a fault here
    else if (fig.hidden.filter((x) => x === 'head' || x === 'chest').length)
      faults.push({ kind: 'occluded', figure: fig.id, parts: fig.hidden });
    if (fig.overlap > 0.10) faults.push({ kind: 'inside_furniture', figure: fig.id, share: fig.overlap, detail: 'a set piece takes ' + Math.round(fig.overlap * 100) + '% of the body volume' });
    if (fig.torsoHits) faults.push({ kind: 'prop_through_torso', figure: fig.id, share: fig.torsoHits.share,
                                     detail: `${fig.torsoHits.what} takes ${Math.round(fig.torsoHits.share * 100)}% of the torso` });
    // COMPOSITION: a head centre in the upper third, not the bottom half with blank wall above. A person standing
    // in the lower half of the frame with empty wall above is a camera aimed at the wrong thing, and it recurs on
    // every set unless it is a rule.
    if (fig.headBox) {
      const [hl, ht, hr, hb] = fig.headBox;
      const cy = (ht + hb) / 2 / H;
      const preset = (spec.shots.find((q) => q.id === r.shot) || {}).preset || 'wide';
      // THRESHOLDS AND THEIR LIMITS. These rules judge every film this engine makes, so each one names the
      // legitimate shot it would reject and the exemption that keeps that shot alive:
      //   head placement (50%)  - a man at a desk seen from above is legitimately low in frame. Exempt: the
      //                           'top' and 'low' presets, and every wide.
      //   empty band (25%)      - a deliberate low-angle hero has sky or ceiling above the head. Exempt: 'low'.
      //   face crossing (25%)   - a foreground doorframe crossing a face is a real style, but nothing in this
      //                           engine authors one on purpose; recorded as a limit, not exempted.
      //   NO_SUBJECT            - no exemption: a shot with nobody visible is wrong however it was framed.
      //   set piece on axis     - a foreground piece is legitimate when it is OFF the axis, which the rule allows
      //                           (0.6 m); a piece on the axis is a room photographed through furniture.
      // a wide is allowed to sit a figure low in the frame - it is showing the room - so the band applies to the
      // presets that are about the person. (f00025, an accepted frame, has its head centre at 56% and is a wide.)
      // 50%, calibrated on frames: f00253's head centre sits at 47% and reads as a good medium shot, the court's
      // over-shoulder at 57% is a camera aimed over the man's head
      if (!['wide', 'top', 'low'].includes(preset) && cy > 0.50)
        faults.push({ kind: 'head_too_low', figure: fig.id, detail: `head centre at ${Math.round(cy * 100)}% of frame height` });
      // 25%: the court's bad frames measured 31-38% empty above the head, the court's own tightest good frame 24%,
      // so the line sits between them. Main's brief was 'under about 20%'; this is the calibrated version.
      if (!['wide', 'low'].includes(preset) && ht / H > 0.25)
        faults.push({ kind: 'empty_band_above_head', figure: fig.id, detail: `${Math.round(ht / H * 100)}% of the frame is empty above the head` });
    }
    if (fig.faceCross) faults.push({ kind: 'face_crossed', figure: fig.id, share: fig.faceCross.share,
                                     detail: `${fig.faceCross.what} crosses ${Math.round(fig.faceCross.share * 100)}% of the face` });
    if (fig.faceBlock) faults.push({ kind: 'prop_in_face', figure: fig.id, share: fig.faceBlock.share,
                                     detail: `${fig.faceBlock.what} covers ${Math.round(fig.faceBlock.share * 100)}% of the head` });
    if (fig.cut) faults.push({ kind: 'cut_by_frame', figure: fig.id, edge: fig.cut });
  }
  for (const a of r.axisFaults || []) faults.push({ kind: 'set_piece_on_axis', detail: a });
  // every part hidden is not a warning, it is a shot with nobody in it: named as a hard failure
  for (const fig of r.figures || []) {
    if ((fig.hidden || []).length >= 4) faults.push({ kind: 'NO_SUBJECT', figure: fig.id, parts: fig.hidden,
      detail: 'every body point is behind set geometry - this shot has no visible subject' });
  }
  for (const sg of r.signs || []) {
    if (sg.outside) faults.push({ kind: 'text_outside_frame', text: sg.text, corners: sg.outside, over: sg.worst });
  }
  report.push({ shot: s.id, set: s.set, frame: f, figures: (r.figures || []).length, signs: (r.signs || []).length, faults });
}
await browser.close(); srv.close();

const bad = report.filter((r) => r.faults.length);
if (asJson) {
  console.log(JSON.stringify({ project: path.basename(projDir), shots: report.length, flagged: bad.length, report }, null, 1));
} else {
  for (const r of report) {
    if (!r.faults.length) continue;
    console.log(`  ${r.shot} (${r.set || 'no set'}, frame ${r.frame}) ${r.figures} figure(s):`);
    for (const f of r.faults) console.log(`      ${f.kind}${f.figure ? ' ' + f.figure : ''}${f.parts ? ' [' + f.parts.join(',') + ' hidden]' : ''}${f.share ? ' [' + f.share + ' of the body volume]' : ''}${f.blockerTop ? ' [blocked by a box topping at ' + f.blockerTop + 'm]' : ''}${f.edge ? ' [' + f.edge + ']' : ''}${f.text ? ' "' + f.text + '" ' + f.corners + ' corner(s) outside' : ''}${f.detail ? ' ' + f.detail : ''}`);
  }
  const withFigures = report.filter((r) => r.figures > 0).length;
  console.log(`figcheck: ${report.length} shots, ${withFigures} with a figure, ${bad.length} flagged`);
}
process.exit(bad.length ? 1 : 0);
