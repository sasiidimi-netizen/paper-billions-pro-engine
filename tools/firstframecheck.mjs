#!/usr/bin/env node
// firstframecheck - the first frame of a film must be a rendered frame, not an inherited buffer.
//
// The 6am film opened on an unlit wall at mean luma 1.1/255, and swapping the shot's scene description changed nothing,
// which is the signature of a frame that was never rendered: a shot type that draws its overlay and returns before the
// composer runs leaves whatever was in the buffer, and on a cold page that is black. This renders a project's frames 0
// and 1 in one session and fails when the first frame is flat or does not match the second.
//
//   node tools/firstframecheck.mjs --project projects/shot0-probe        # a picture first: PASS
//   node tools/firstframecheck.mjs --project projects/shot0-chapter      # a chapter first: FAIL
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildShots } from '../engine/js/timeline.js';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.dirname(HERE);
const ENGINE = path.join(ROOT, 'engine');
let puppeteer;
try { ({ default: puppeteer } = await import('puppeteer')); } catch (e) { console.error('puppeteer is not installed: npm install'); process.exit(1); }
const argv = process.argv.slice(2);
const flag = (n, d = null) => { const i = argv.indexOf(n); if (i < 0) return d; const v = argv[i + 1]; argv.splice(i, 2); return v; };
const proj = path.resolve(flag('--project') || 'projects/shot0-probe');
const [W, H] = (flag('--size', '1280x720')).split('x').map(Number);
const FLAT = 0.03;        // a frame below 3% mean luma is flat: no light reached it
const TOL = 0.25;         // and frame 0 must land within 25% of frame 1's mean, same shot, one frame apart
if (!fs.existsSync(path.join(proj, 'project.json'))) { console.error(`error: ${proj} has no project.json`); process.exit(1); }
const P = JSON.parse(fs.readFileSync(path.join(proj, 'project.json'), 'utf8'));
const castSrc = P.cast || 'default';
const castPath = castSrc.endsWith('.json') ? path.join(proj, castSrc) : path.join(ROOT, 'cast', castSrc + '.json');
const cast = JSON.parse(fs.readFileSync(castPath, 'utf8'));
const V = JSON.parse(fs.readFileSync(path.join(proj, 'out/timeline/voice.json'), 'utf8'));
const spec = JSON.parse(fs.readFileSync(path.join(proj, 'shots.json'), 'utf8'));
const TL = buildShots(V, spec, P.fps || 30);
const data = { '/tl.json': TL, '/project.json': P, '/cast.json': cast, '/voice.json': V, '/visemes.json': {} };
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.woff2': 'font/woff2' };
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
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader', '--force-color-profile=srgb'],
  defaultViewport: { width: W, height: H, deviceScaleFactor: 1 }, protocolTimeout: 600000 });
const page = await browser.newPage();
page.on('pageerror', (e) => console.error('[pageerror]', e.message));
// nopre=1 is the film path: no warm-up render, so frame 0 is the very first render of the session
await page.goto(`http://127.0.0.1:${srv.address().port}/index.html?w=${W}&h=${H}&nopre=1`, { waitUntil: 'load' });
await page.waitForFunction('window.__ready === true || !!window.__error', { timeout: 300000, polling: 300 });
const err = await page.evaluate(() => window.__error);
if (err) { console.error('project failed to load:\n' + err); await browser.close(); srv.close(); process.exit(1); }
const shots = await page.evaluate(() => window.__shots);
const mean = async (f) => {
  await page.evaluate((f) => { window.renderFrame(f); }, f);
  const buf = await page.screenshot({ type: 'png', clip: { x: 0, y: 0, width: W, height: H } });
  // mean bt709 luma of the letterboxed content, computed in node from the PNG
  const { execSync } = await import('node:child_process');
  const tmp = path.join('/tmp', `ffc_${path.basename(proj)}_${f}.png`);
  fs.writeFileSync(tmp, buf);
  const out = execSync(`python3 -c "
import zlib,struct,sys
d=open('${tmp}','rb').read(); i=8; idat=b''
while i<len(d):
    ln=struct.unpack('>I',d[i:i+4])[0]; typ=d[i+4:i+8]; body=d[i+8:i+8+ln]
    if typ==b'IHDR': w,h,bd,ct=struct.unpack('>IIBB',body[:10])
    elif typ==b'IDAT': idat+=body
    i+=12+ln
raw=zlib.decompress(idat); bpp=4 if ct==6 else 3; stride=w*bpp; prev=bytearray(stride); tot=0; n=0; p=0
for _ in range(h):
    f=raw[p]; p+=1; line=bytearray(raw[p:p+stride]); p+=stride
    if f==1:
        for x in range(bpp,stride): line[x]=(line[x]+line[x-bpp])&255
    elif f==2:
        for x in range(stride): line[x]=(line[x]+prev[x])&255
    elif f==3:
        for x in range(stride):
            a=line[x-bpp] if x>=bpp else 0; line[x]=(line[x]+((a+prev[x])>>1))&255
    elif f==4:
        for x in range(stride):
            a=line[x-bpp] if x>=bpp else 0; b=prev[x]; c=prev[x-bpp] if x>=bpp else 0
            pp=a+b-c; pa=abs(pp-a); pb=abs(pp-b); pc=abs(pp-c)
            pr=a if (pa<=pb and pa<=pc) else (b if pb<=pc else c)
            line[x]=(line[x]+pr)&255
    prev=line
    for x in range(w):
        o=x*bpp; tot+=(0.2126*line[o]+0.7152*line[o+1]+0.0722*line[o+2]); n+=1
print(round(tot/n/255,4))
"`, { encoding: 'utf8' });
  return Number(out.trim());
};
// A card or chapter shot is legitimately mostly black, so the gate measures the FIRST PICTURE SHOT: the frame that
// should be lit. That is the frame the 6am film opened on as an unlit wall.
const firstPic = shots.find((s) => s.type === 'pic');
const f0 = firstPic ? firstPic.f0 : 0;
const m0 = await mean(f0), m1 = await mean(f0 + 1);
const flat = m0 < FLAT;
const drift = Math.abs(m0 - m1) / Math.max(1e-6, m1);
const ok = !flat && drift <= TOL;
console.log(`firstframecheck: ${path.relative(ROOT, proj)}  first picture shot = ${firstPic ? firstPic.id + ' on ' + (firstPic.set || '-') : 'none (every shot is an overlay)'}`);
console.log(`  frame ${f0} mean luma ${m0.toFixed(4)}   frame ${f0 + 1} ${m1.toFixed(4)}   drift ${(drift*100).toFixed(1)}%  (flat < ${FLAT}, drift <= ${TOL*100}%)`);
console.log((ok ? 'PASS' : 'FAIL') + (flat ? ' the first picture frame is flat: no light reached it' : ok ? ' the first picture frame is a lit frame' : ' the first picture frame does not match the next one'));
await browser.close(); srv.close();
process.exit(ok ? 0 : 1);
