// Engine entry: builds the project's sets, then renders any frame on demand with window.renderFrame(f).
// Driven by tools/render.mjs, which serves the project data: /tl.json (resolved shot list), /project.json, /cast.json
// (default cast merged with the project's overrides), /voice.json and /visemes.json.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { BokehPass } from 'three/addons/postprocessing/BokehPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { SETS } from './sets/index.js';
import { interp } from './anim.js';
import { bgPerson, GLASS_MIN_HEAD_PX } from './chars.js';
import { placeSigns } from './signs.js';
import { FPS, clamp, easeOut, fmtInt, noise1 } from './util.js';
import * as OV from './overlay.js';
import { drawProps } from './props2d.js';

// render size: ?w=&h= (tools/render_chunks.mjs passes the project's size). The overlay keeps its documented
// 1920x1080 space and is scaled to the buffer, so every tag/counter/prop coordinate means the same at any size.
const Q = new URLSearchParams(location.search);
const W = parseInt(Q.get('w') || '960', 10), H = parseInt(Q.get('h') || '540', 10);
const NOPRE = Q.get('nopre') === '1';
setTimeout(async () => { try { await main(); } catch (e) { window.__error = (e && e.stack) || String(e); console.error(window.__error); } }, 0);

// depth of field that respects the cut-out alpha of the character cards
class DOFPass extends BokehPass {
  render(renderer, writeBuffer, readBuffer) {
    const swaps = [], hidden = [], md = this.materialDepth;
    this.scene.traverse((o) => {
      if (!o.visible) return;
      if (o.isSprite || (o.isMesh && o.material.transparent && !o.material.alphaTest)) { hidden.push(o); return; }
      if (!o.isMesh) return;
      let dm = md;
      if (o.material.alphaTest > 0) dm = o.userData.depthMat || (o.userData.depthMat = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: o.material.map, alphaTest: 0.5, side: THREE.DoubleSide, blending: THREE.NoBlending }));
      else if (o.material.side === THREE.BackSide) dm = this._back || (this._back = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.BackSide, blending: THREE.NoBlending }));
      swaps.push([o, o.material]); o.material = dm;
    });
    for (const o of hidden) o.visible = false;
    const sm = this.scene.overrideMaterial; this.scene.overrideMaterial = null;
    try {
      const old = new THREE.Color(); renderer.getClearColor(old); const oa = renderer.getClearAlpha(), oac = renderer.autoClear;
      renderer.autoClear = false; renderer.setClearColor(0xffffff); renderer.setClearAlpha(1);
      renderer.setRenderTarget(this.renderTargetDepth); renderer.clear(); renderer.render(this.scene, this.camera);
      for (const [o, m] of swaps) o.material = m; swaps.length = 0;
      for (const o of hidden) o.visible = true; hidden.length = 0;
      this.uniforms.tColor.value = readBuffer.texture; this.uniforms.nearClip.value = this.camera.near; this.uniforms.farClip.value = this.camera.far;
      renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer); renderer.clear(); this.fsQuad.render(renderer);
      renderer.setClearColor(old); renderer.setClearAlpha(oa); renderer.autoClear = oac;
    } finally { for (const [o, m] of swaps) o.material = m; for (const o of hidden) o.visible = true; this.scene.overrideMaterial = sm; }
  }
}

// ---------------------------------------------------------------- screen-space BRUSH INK on the sets
// A normal + depth pre-pass, then every depth break (silhouettes, overlaps) and crease (normal change) gets a black line.
// The line's width varies along the screen like a loaded brush (low-frequency noise), wobbles slightly (sample jitter),
// is heavier on near objects and fades out into the fog, so walls, desks, racks and props read as drawn, like the cast.
// Character cards are drawn as flat camera-facing normals (their own brush lines do the work); sprites, transparent meshes,
// inverted-hull outlines and anything tagged userData.noInk are left out.
const INK_FRAG = `uniform sampler2D tColor, tNormal, tDepth; uniform vec2 res; uniform float near, far, width, inkFar, seed, strength; varying vec2 vUv;
  float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(h21(i), h21(i+vec2(1,0)), f.x), mix(h21(i+vec2(0,1)), h21(i+vec2(1,1)), f.x), f.y); }
  float lin(vec2 uv){ float z = texture2D(tDepth, uv).x * 2.0 - 1.0; return (2.0 * near * far) / (far + near - z * (far - near)); }
  vec3 nrm(vec2 uv){ return texture2D(tNormal, uv).xyz * 2.0 - 1.0; }
  void main(){
    vec4 col = texture2D(tColor, vUv);
    float d0 = lin(vUv);
    if (d0 > far * 0.95) { gl_FragColor = col; return; }
    vec2 px = 1.0 / res;
    // brush: width breathes along the screen; slight wobble of the sampling point
    float b = vn(vUv * vec2(7.0, 4.0) + seed) * 0.65 + vn(vUv * vec2(23.0, 17.0) + seed * 1.7) * 0.35;
    float w = width * (0.55 + 0.95 * b) * clamp(pow(2.6 / d0, 0.3), 0.7, 1.55);
    vec2 uv = vUv + (vec2(vn(vUv * 90.0 + seed), vn(vUv * 90.0 + seed + 7.3)) - 0.5) * px * 1.4;
    float w0 = 1.0 / lin(uv); vec3 n0 = nrm(uv);
    float e = 0.0;
    for (int i = 0; i < 4; i++) {
      vec2 o = (i == 0 ? vec2(1, 0) : i == 1 ? vec2(0, 1) : i == 2 ? vec2(0.707, 0.707) : vec2(0.707, -0.707)) * px * w;
      float wa = 1.0 / lin(uv + o), wb = 1.0 / lin(uv - o);
      float dd = abs(wa + wb - 2.0 * w0) / w0;                  // 2nd difference of 1/z: zero on any flat plane
      e = max(e, smoothstep(0.006, 0.03, dd));
      float nd = max(1.0 - dot(n0, nrm(uv + o)), 1.0 - dot(n0, nrm(uv - o)));
      e = max(e, smoothstep(0.22, 0.5, nd));
    }
    e *= strength * (1.0 - smoothstep(inkFar * 0.55, inkFar, d0));
    gl_FragColor = vec4(mix(col.rgb, vec3(0.071, 0.063, 0.078), e), col.a);
  }`;
class InkPass extends Pass {
  constructor(scene, camera) {
    super();
    this.scene = scene; this.camera = camera;
    this.rt = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType }); this.rt.depthTexture = new THREE.DepthTexture(W, H); this.rt.depthTexture.type = THREE.UnsignedIntType;
    this.nm = { [THREE.FrontSide]: new THREE.MeshNormalMaterial({ side: THREE.FrontSide }), [THREE.BackSide]: new THREE.MeshNormalMaterial({ side: THREE.BackSide }), [THREE.DoubleSide]: new THREE.MeshNormalMaterial({ side: THREE.DoubleSide }) };
    this.uniforms = { tColor: { value: null }, tNormal: { value: this.rt.texture }, tDepth: { value: this.rt.depthTexture }, res: { value: new THREE.Vector2(W, H) }, near: { value: 0.05 }, far: { value: 300 }, width: { value: 1.5 }, inkFar: { value: 20 }, seed: { value: 0 }, strength: { value: 0.92 } };
    this.quad = new FullScreenQuad(new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }', fragmentShader: INK_FRAG }));
  }
  render(renderer, writeBuffer, readBuffer) {
    const swaps = [], hidden = [];
    this.scene.traverse((o) => {
      if (!o.visible) return;
      if (o.isSprite || o.userData.hull || o.userData.noInk || (o.isMesh && o.material.transparent && !o.material.alphaTest)) { hidden.push(o); return; }
      if (!o.isMesh) return;
      let m = this.nm[o.material.side ?? THREE.FrontSide];
      if (o.material.alphaTest > 0) m = o.userData.inkMat || (o.userData.inkMat = new THREE.ShaderMaterial({ uniforms: { map: { value: o.material.map } }, side: THREE.DoubleSide,
        vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
        fragmentShader: 'uniform sampler2D map; varying vec2 vUv; void main(){ if (texture2D(map, vUv).a < 0.5) discard; gl_FragColor = vec4(0.5, 0.5, 1.0, 1.0); }' }));
      swaps.push([o, o.material]); o.material = m;
    });
    for (const o of hidden) o.visible = false;
    const fog = this.scene.fog, bg = this.scene.background; this.scene.fog = null; this.scene.background = null;
    try {
      const oc = new THREE.Color(); renderer.getClearColor(oc); const oa = renderer.getClearAlpha();
      renderer.setClearColor(0x8080ff, 1); renderer.setRenderTarget(this.rt); renderer.clear(); renderer.render(this.scene, this.camera);
      renderer.setClearColor(oc, oa);
    } finally { for (const [o, m] of swaps) o.material = m; for (const o of hidden) o.visible = true; this.scene.fog = fog; this.scene.background = bg; }
    this.uniforms.tColor.value = readBuffer.texture; this.uniforms.near.value = this.camera.near; this.uniforms.far.value = this.camera.far;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer); this.quad.render(renderer);
  }
}
// how far the ink reaches into each set (metres; it fades out between 55% and 100% of this) and its width in pixels.
// A set's config can override them: "ink": { "far": 12, "width": 1.8 }, or "ink": false for no set ink.
const INK_FAR = { city: 140, floor: 17, server: 11, rack: 3.2, desk: 6, den: 9, court: 12,
  boardroom: 14, vault: 9, stage: 16, restaurant: 10, map_room: 12 };
const INK_W = { city: 1.4 };

async function main() {
  const get = async (u) => { const r = await fetch(u); if (!r.ok) throw new Error(`cannot load ${u} (${r.status})`); return r.json(); };
  const [TL, P, CAST, V, VIS] = await Promise.all([get('/tl.json'), get('/project.json'), get('/cast.json'), get('/voice.json'), get('/visemes.json')]);
  for (const f of ['80px Hand', '80px Lucky']) await document.fonts.load(f);

  const renderer = new THREE.WebGLRenderer({ antialias: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(1); renderer.setSize(W, H);
  renderer.toneMapping = THREE.NoToneMapping; renderer.outputColorSpace = THREE.SRGBColorSpace;
  document.getElementById('gl').appendChild(renderer.domElement);
  const gl = renderer.getContext(); const dbg = gl.getExtension('WEBGL_debug_renderer_info');
  window.__info = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : 'unknown';
  const NOREFIT = new URLSearchParams(location.search).has('norefit');
  // the closest a figure may stand to a lens. A room framed for people 3-5 m away cannot hold one at half a metre.
  const MIN_FIG_DIST = 1.6;
  const ovc = document.getElementById('ov');
  ovc.width = W; ovc.height = H; ovc.style.width = W + 'px'; ovc.style.height = H + 'px';
  const glEl = document.getElementById('gl'); glEl.style.width = W + 'px'; glEl.style.height = H + 'px';
  document.body.style.width = W + 'px'; document.body.style.height = H + 'px';
  const ov = ovc.getContext('2d');
  ov.setTransform(W / 1920, 0, 0, H / 1080, 0, 0);

  // cast designs: a design can be literal, or {"bgPerson": [index, front]} for a generated extra
  const design = (id) => { const d = CAST[id].design; return d.bgPerson ? { ...bgPerson(...d.bgPerson), ...(d.override || {}) } : d; };
  const ctx = { cast: CAST, design };
  // build the sets in the order the project lists them (order matters for identical renders)
  const sets = {};
  for (const [name, cfg] of Object.entries(P.sets || {})) {
    const kind = cfg.kind || name;
    if (!SETS[kind]) throw new Error(`project.json: unknown set "${kind}" (sets: ${Object.keys(SETS).join(', ')})`);
    sets[name] = SETS[kind](cfg, ctx);
    // the labels a script declared are painted onto the room, not floated over the picture
    if (cfg.signs && cfg.signs.length) sets[name].scene.add(placeSigns(cfg.signs));
    else console.error(`[signs] ${name}: none`);
  }
  const kindOf = {}; for (const [name, cfg] of Object.entries(P.sets || {})) kindOf[name] = cfg.kind || name;
  // ---- the slot repair. A slot is solved for a body; when a generated figure lands inside furniture, the room
  // does not ship that way: the figure moves to the nearest place in the same room that passes the same test, and
  // a figure that cannot be placed anywhere is reported. This runs once at build time, before any frame.
  const _bx = (o) => new THREE.Box3().setFromObject(o);
  const repaired = [];
  for (const [name, S] of Object.entries(sets)) {
    const cards = S.cards || {};
    const ids = Object.keys(cards);
    if (!ids.length) continue;
    const figRoots = new Set(ids.map((c) => cards[c].group));
    const inFig = (o) => { for (let n = o; n; n = n.parent) if (figRoots.has(n)) return true; return false; };
    const furn = [], furnObj = [];
    S.scene.traverse((o) => {
      if (!o.isMesh || inFig(o)) return;
      const m = o.material;
      if (!m || m.transparent || (m.opacity != null && m.opacity < 0.999) || m.depthWrite === false) return;
      const b = _bx(o), sz = b.getSize(new THREE.Vector3());
      if (sz.x > 14 || sz.y > 14 || sz.z > 14) return;
      furn.push(b); furnObj.push(o);
    });
    if (!furn.length) continue;
    // the repair needs a camera to cast from, and the shot cameras are built later: probe with this set's own
    // first camera preset, which is the framing the figure will actually be judged in
    const firstShot = TL.shots.find((sh) => sh.set === name && !sh.type && sh.cam);
    const probe = new THREE.PerspectiveCamera(firstShot?.cam?.fov || 46, W / H, 0.1, 100);
    probe.position.set(...(firstShot?.cam?.pos || [0, 1.5, 3.5]));
    if (firstShot?.cam?.look) probe.lookAt(new THREE.Vector3(...firstShot.cam.look));
    probe.updateMatrixWorld(true);
    const pos = (cfg) => { const p = new THREE.Vector3(); cfg.group.getWorldPosition(p); return p; };
    // a place is bad if the body is inside furniture OR most of it falls outside this camera's frame
    const mostlyOut = (card, at) => {
      const h = (card.group.userData && card.group.userData.worldH) || card.mesh?.geometry?.parameters?.height || 1.6;
      const half = 0.30 * h;
      const cs = [];
      for (const [dx, dy, dz] of [[-half, 0, 0], [half, 0, 0], [-half, h, 0], [half, h, 0]]) {
        const v = new THREE.Vector3(at.x + dx, dy, at.z + dz).project(probe);
        cs.push(v);
      }
      const xs = cs.map((v) => v.x);
      const insideX = (Math.min(Math.max(...xs), 1) - Math.max(Math.min(...xs), -1)) / Math.max(1e-6, Math.max(...xs) - Math.min(...xs));
      return insideX < 0.92;      // the same rule the framing check uses: the whole body in frame
    };
    const buried = (card, at) => {
      if (mostlyOut(card, at)) return true;
      const h = (card.group.userData && card.group.userData.worldH) || card.mesh?.geometry?.parameters?.height || 1.6;
      // buried means the middle of the body is inside a box, or the head is hidden behind one. Legs behind a
      // table top is a different fault (the figure should be seated) and is not repaired by walking away from it.
      const c = new THREE.Vector3(at.x, h * 0.5, at.z);
      if (furn.some((b) => b.containsPoint(c))) return true;
      const head = new THREE.Vector3(at.x, h * 0.9, at.z);
      const dir = head.clone().sub(probe.position), dist = dir.length(); dir.normalize();
      const ray = new THREE.Raycaster(probe.position, dir, 0, dist - 0.02);
      return ray.intersectObjects(furnObj, false).some((q) => !inFig(q.object));
    };
    for (const cid of ids) {
      const card = cards[cid];
      const at = pos(card);
      if (!buried(card, at)) continue;
      const cands = [];
      for (const dx of [0.6, -0.6, 1.2, -1.2, 0.9, -0.9, 1.8, -1.8, 2.4, -2.4]) cands.push(new THREE.Vector3(at.x + dx, at.y, at.z));
      for (const dz of [0.6, -0.6, 1.0, -1.0, 1.6, -1.6]) cands.push(new THREE.Vector3(at.x, at.y, at.z + dz));
      for (const other of ids) if (other !== cid) cands.push(pos(cards[other]));
      // a candidate must not walk the figure toward a lens. The repair used to move a buried figure up to 1.6 m
      // along z, and in the court that put him 1.6 m in front of the judge's own camera: the shot then rendered as
      // a wall of torso with the head above the top edge, and the refit could not fix it inside its 15% ceiling.
      // Escaping furniture is not licence to stand in the lens.
      const cams = (TL.shots || []).filter((q) => q.set === name && q.cam).map((q) => q.cam.pos);
      const nearest = (q) => Math.min(...cams.map((cp) => Math.hypot(q.x - cp[0], q.y - cp[1], q.z - cp[2])), 1e9);
      const d0 = nearest(at);
      const free = cands.find((c2) => !buried(card, c2) && nearest(c2) >= d0 * 0.9);
      if (free) {
        card.group.position.x = free.x; card.group.position.z = free.z;
        repaired.push(`${name}/${cid}`);
      } else {
        // no place in the room passes: the film plays with the set's own cast rather than a body inside a box.
        // A figure half-swallowed by furniture is worse than one that is not there, and the room still has people.
        card.group.visible = false;
        console.error(`[cast] ${name}/${cid} is inside furniture and no free place passes: falling back to the set's own cast`);
      }
    }
  }
  if (repaired.length) console.error(`[cast] moved out of furniture: ${repaired.join(', ')}`);
  for (const sh of TL.shots) {
    if (sh.type) continue;
    if (!sets[sh.set]) throw new Error(`shot ${sh.id}: set "${sh.set}" is not built (add it to project.json "sets")`);
    const have = sets[sh.set].fgGroups || [];
    for (const n of sh.fg || []) if (have.length && !have.includes(n)) throw new Error(`shot ${sh.id}: foreground "${n}" is not in set ${sh.set} (it has: ${have.join(', ')})`);
    if (sh.title && (sh.title.style ?? 'brush') === 'brush') {
      const miss = OV.missingGlyphs(sh.title.words.map((w) => w.text).join(''));
      if (miss.length) throw new Error(`shot ${sh.id}: the brush title alphabet has no ${miss.map((c) => JSON.stringify(c)).join(' ')} (it has ${OV.BRUSH_CHARS}); reword, or set "style": "marker" on the title`);
    }
  }
  // ---- cutout props (rembg + ink outline): textures preloaded, one plane per set, shown only on the shots that name them
  const cutTex = {};
  for (const c of (P.cutouts || [])) {
    await new Promise((res) => new THREE.TextureLoader().load(`/img/${c.file}`, (t) => { t.colorSpace = THREE.SRGBColorSpace; cutTex[c.id] = t; res(); }, undefined, () => res()));
  }
  const cutPlane = {};
  const showCutout = (setName, S, sh) => {
    const id = sh.cutout && sh.cutout.id;
    const key = setName + '|' + (id || '');
    for (const k of Object.keys(cutPlane)) if (k.startsWith(setName + '|') && k !== key) cutPlane[k].visible = false;
    if (!id || !cutTex[id]) return;
    let m = cutPlane[key];
    if (!m) {
      const t = cutTex[id], ar = (t.image.width || 1) / (t.image.height || 1);
      m = new THREE.Mesh(new THREE.PlaneGeometry(ar, 1), new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, toneMapped: false }));
      m.userData.noInk = true; m.renderOrder = 3; S.scene.add(m); cutPlane[key] = m;
    }
    const c = sh.cutout, sc = (c.scale || 1.6);
    m.scale.set(sc, sc, 1);
    m.position.set(...(c.pos || [0.9, 0.85, -1.2]));
    if (c.rotY) m.rotation.y = c.rotY;
    m.visible = true;
  };

  const first = Object.values(sets)[0];
  const camera = new THREE.PerspectiveCamera(45, W / H, 0.05, 300);
  const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, samples: 0 }));
  const renderPass = new RenderPass(first.scene, camera); composer.addPass(renderPass);
  const ink = new InkPass(first.scene, camera); composer.addPass(ink);
  const dof = { scene: first.scene, enabled: false, uniforms: { focus: { value: 3 }, aperture: { value: 0.01 }, maxblur: { value: 0.01 } }, render() {}, setSize() {}, dispose() {} }; // FAST: DOF pass off
  // bloom kept low (0.32) so lamps glow without washing out the lit faces; project.json "bloom": [strength, radius, threshold]
  const BL = P.bloom || [0.32, 0.4, 0.88];
  // FAST: bloom pass off
  composer.addPass(new OutputPass());
  // grade: true blacks, more saturation (more again on close-ups), mid-tone contrast, highlight shoulder, vignette
  const G = { sat: 1.35, satClose: 1.45, vig: 0.38, vigClose: 0.48, warm: 0.03, lift: 0.0, ...(P.grade || {}) };
  const grade = new ShaderPass({
    uniforms: { tDiffuse: { value: null }, lift: { value: 0.0 }, warm: { value: 0 }, sat: { value: 1.35 }, gam: { value: 1.12 }, con: { value: 1.08 }, vig: { value: 0.4 }, flrMin: { value: 0.0 }, flrTint: { value: new THREE.Vector3(0.05, 0.05, 0.06) }, aspect: { value: W / H } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `uniform sampler2D tDiffuse; uniform float lift, warm, sat, vig, aspect, gam, con, flrMin; uniform vec3 flrTint; varying vec2 vUv;
      vec3 shoulder(vec3 x){ float k = 0.8; vec3 s = k + (1.0 - k) * 0.78 * (1.0 - exp(-(x - k) / ((1.0 - k) * 0.78))); return mix(x, s, step(k, x)); }
      void main(){ vec3 c = texture2D(tDiffuse, vUv).rgb;
        c = shoulder(c); c = pow(max(c, 0.0), vec3(gam));
        c = clamp((c - 0.5) * con + 0.5, 0.0, 1.0);
        float l = dot(c, vec3(0.299,0.587,0.114)); c = mix(vec3(l), c, sat);
        c.r *= 1.0 + warm; c.b *= 1.0 - warm;
        vec2 p = (vUv - 0.5) * vec2(aspect, 1.0); float r = length(p) / 0.95; c *= 1.0 - vig * smoothstep(0.4, 1.25, r);
        c = lift + c * (1.0 - lift);
        // A fill must never become a hole. Below the floor a pixel keeps its own hue and is scaled up until its
        // brightest channel reaches the floor, so a dark blue shelf stays a dark blue shelf instead of grading to
        // black and leaving its outline hanging in nothing. A true black takes the mood's dim tint instead.
        float lm = max(max(c.r, c.g), c.b);
        if (lm < flrMin) c = (lm > 0.002) ? c * (flrMin / lm) : flrTint;
        gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0); }`,
  });
  composer.addPass(grade);
  const whip = new ShaderPass({
    uniforms: { tDiffuse: { value: null }, amt: { value: 0 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `uniform sampler2D tDiffuse; uniform float amt; varying vec2 vUv;
      void main(){ if (amt <= 0.001) { gl_FragColor = texture2D(tDiffuse, vUv); return; }
        vec3 s = vec3(0.0); for (int i = 0; i < 32; i++) { float o = (float(i) / 31.0 - 0.5) * amt; s += texture2D(tDiffuse, vUv + vec2(o, 0.0)).rgb; }
        gl_FragColor = vec4(s / 32.0, 1.0); }`,
  });
  composer.addPass(whip);

  const mouthOf = (who, f) => { const v = VIS[who]; if (!v) return null; const i = f - v.f0; return i >= 0 && i < v.shapes.length ? v.shapes[i] : null; };
  const speaking = (who, T) => V.lines.some((l) => l.speaker === who && T >= l.start && T <= l.end);
  function shotAt(f) { let s = TL.shots[0]; for (const x of TL.shots) if (x.f0 <= f) s = x; return s; }

  function placeCamera(sh, t, f) {
    const c = sh.cam, dur = sh.end - sh.start, m = sh.move || {};
    const pos = new THREE.Vector3(...c.pos), look = new THREE.Vector3(...c.look);
    if (m.pan) { const u = t / dur - 0.5; for (const k of [0, 1, 2]) { pos.setComponent(k, pos.getComponent(k) + m.pan[k] * u); look.setComponent(k, look.getComponent(k) + m.pan[k] * u); } }
    const shaking = sh.cue?.shake && (sh.cue.awake || (sh.cue.wakeAt != null && sh.start + t > sh.cue.wakeAt));
    if (shaking) { look.x += noise1(t * 40, 1) * 0.007; look.y += noise1(t * 40, 2) * 0.007; }
    // the camera jolts while the loss board rolls (cue.rollShake: false keeps a wide shot steady while the board rolls in it)
    if (sh.cue?.boardRoll && sh.cue.rollShake !== false && sh.start + t > sh.cue.boardRoll[0]) { look.x += noise1(t * 30, 3) * 0.01; look.y += noise1(t * 30, 4) * 0.008; }
    if (sh.cue?.shakeAt != null && sh.start + t > sh.cue.shakeAt && sh.start + t < sh.cue.shakeAt + (sh.cue.shakeFor ?? 0.6)) { look.x += noise1(t * 40, 5) * 0.009; look.y += noise1(t * 40, 6) * 0.008; }
    camera.position.copy(pos); camera.fov = c.fov; camera.lookAt(look);
    let wamt = 0; const fi = f - sh.f0;
    if (sh.whipIn && fi < 8) { const u = (fi + 1) / 8; camera.rotateY(-(1 - easeOut(u)) * 0.55); wamt = (1 - u) * 0.12; }
    const nx = TL.shots[TL.shots.indexOf(sh) + 1];
    if (nx && nx.whipIn && sh.f1 - f <= 3) { const u = (4 - (sh.f1 - f)) / 4; camera.rotateY(u * u * 0.45); wamt = u * 0.12; }
    whip.uniforms.amt.value = wamt;
    camera.zoom = m.push ? Math.pow(1 + m.push, t) : 1;
    camera.updateProjectionMatrix(); camera.updateMatrixWorld();
  }

  // ---- room light. Every set is lit by its own practicals, and the result was a room where the walls and the
  // floor fell to black and only the lamp pools read. A soft sky fill and one lens-side lamp lift the floor and
  // the wall to a value the picture can see without flattening the set.
  for (const [name, S] of Object.entries(sets)) {
    if (!S || !S.scene || S.__lit) continue;
    const sky = new THREE.HemisphereLight(0x9fb0c4, 0x4a4136, 0.62);
    const fill = new THREE.PointLight(0xbcd0e4, 1.15, 12, 2);
    fill.position.set(0.4, 2.6, 3.4);
    S.scene.add(sky); S.scene.add(fill); S.__lit = true;
  }

  // ---- the framing repair, where the truth is. The brief solver fits a body from a model of the card; the
  // picture measures the card itself. A set that offsets or scales its cast makes the two disagree, and the
  // figure lands half out of frame with every check upstream still green. The repair slides the shot's camera
  // toward the body first, because a slide keeps the room's painted width, and only opens the lens when a slide
  // cannot do it: pulling back on a room whose backdrop is one window reveals its edge as a black wedge.
  {
    const fixed = [], refitFail = [];
    for (const sh of TL.shots) {
      // a typing card draws its room behind the words, so it is refit like any other shot with a set
      if (!sh.cam || !sh.set) continue;
      const S = sets[sh.set]; if (!S || !S.cards) continue;
      const hide = new Set(sh.hide || []);
      // a set's own background crew (role 'bg') are scenery: the camera is refitted for the figures the shot is
      // about, not for the whole room's extras, or one walk-on at the edge drags the lens back across the room
      const figs = Object.entries(S.cards).filter(([cid, c]) => !hide.has(cid) && c.mesh
        && c.role !== 'bg' && c.role !== 'set');
      // the positions the set actually builds, and the camera the picture is actually rendered with: the briefs
      // stage fits against project.json's cast, but a set is free to place a figure where it likes, and a fit
      // solved for an actor who is not standing there signs off a frame with the head cut off. This is the
      // measurement the gate reads, so the guard and the picture are the same camera.
      window.PB_FIGS = window.PB_FIGS || {};
      window.PB_FIGS[sh.id] = figs.map(([cid, c]) => {
        const q = new THREE.Vector3(); c.group.getWorldPosition(q);
        return { cid, pos: [+q.x.toFixed(3), +q.y.toFixed(3), +q.z.toFixed(3)],
                 worldH: +(c.mesh.geometry.parameters.height).toFixed(3) };
      });
      if (!figs.length) continue;
      // calibration switch: render the camera exactly as the shot wrote it, with no refit at all. The two-point
      // measurement needs a KNOWN camera, and the fit otherwise moves the lens differently with the figure hidden
      // than with it shown, which makes an empty-versus-figure diff two different cameras and worthless.
      if (NOREFIT) {
        window.PB_CAM = window.PB_CAM || {};
        window.PB_CAM[sh.id] = { pos: sh.cam.pos.map((v) => +v.toFixed(3)), look: sh.cam.look.map((v) => +v.toFixed(3)),
                                 fov: +sh.cam.fov.toFixed(2) };
        continue;
      }
      const measure = () => {
        // worst room to the nearest edge, plus the NDC offset of the figure that has the least of it
        // the camera's world matrix has to be current before anything is projected through it: placeCamera moved
        // it, and a projection through the previous pose measures a figure that is not where the lens is looking,
        // which is how a centred figure read as 0.6 off centre and dragged the recentring step sideways.
        camera.updateMatrixWorld(true);
        let worst = 1, cx = 0, cy = 0, d = 0, id = null, size = 0;
        for (const [cid, c] of figs) {
          c.face(camera);
          // the billboard turn is a rotation on the mesh: without refreshing the world matrix the box below is
          // measured from the previous camera's angle, and the fit is solved against a figure that is not there
          c.group.updateMatrixWorld(true);
          const bb = new THREE.Box3().setFromObject(c.mesh);
          const xs = [], ys = [];
          for (let i = 0; i < 8; i++) {
            const v = new THREE.Vector3(i & 1 ? bb.max.x : bb.min.x, i & 2 ? bb.max.y : bb.min.y,
                                        i & 4 ? bb.max.z : bb.min.z).project(camera);
            xs.push(v.x); ys.push(v.y);
          }
          const L = Math.min(...xs), R = Math.max(...xs), B = Math.min(...ys), T = Math.max(...ys);
          // The head is measured from the card's own head, not from the top of the card's plane. The canvas
          // carries about a quarter of a head of empty space above the hair, and reading that empty space as the
          // head is what pulled every lens back until the subject was a doll at the end of a hall: the fit was
          // opening the frame for air. The body may leave the frame at the bottom (normal cinema) and at one
          // side; the head has to be inside with room on every side.
          const base = new THREE.Vector3(); c.group.getWorldPosition(base);
          const hcy = base.y + (c.headY ?? 0);
          const rN = (c.headPixels(camera, H) / (H / 2));
          const hv = new THREE.Vector3(base.x, hcy, base.z).project(camera);
          const mHead = Math.min(hv.x - rN + 1, 1 - (hv.x + rN), 1 - (hv.y + rN), hv.y - rN + 1);
          size = Math.max(size, (T - B) / 2 * 100 * 0.74);   // the drawn figure is ~74% of the card's plane
          if (mHead < worst) {
            worst = mHead; id = cid; cx = hv.x; cy = hv.y;
            d = base.distanceTo(camera.position);
          }
        }
        return { worst, cx, cy, d, id, size };
      };
      const sample = () => {
        let worst = 1, best = null;
        for (const u of [0, 0.5, 1]) {
          const tt = (sh.end - sh.start) * u;
          placeCamera(sh, tt, Math.round(sh.f0 + (sh.f1 - sh.f0) * u));
          // the set has to be updated for this moment before anything is measured. Without it the fit reads
          // cards the set has not placed for this shot's time yet - the same figure measured at x -1.08, -0.38
          // and +0.33 through one camera - so the worst sample is a figure from another moment, and the lens
          // was pulled 21% to satisfy a phantom that is nowhere in the frame.
          if (S.update) S.update({ T: sh.start + tt, t: tt, shot: sh, cue: sh.cue || {}, camera });
          const r = measure();
          if (r.worst < worst) { worst = r.worst; best = r; }
        }
        return { ...(best || {}), worst };
      };
      const right = new THREE.Vector3(), up = new THREE.Vector3(), fwd = new THREE.Vector3();
      let steps = 0, opened = 0;
      // phase one: give the lens room, a little back and a little wider each step, until every body is whole
      // a floor on the pull-back: past this the fit stops rather than turn the shot into a distant wide. A
      // subject at 34% of the frame height is still the subject of the shot; below that the room is.
      const MIN_SUBJECT_PCT = 34;
      // and a hard ceiling on the pull-back: the briefs stage has already fitted this camera and guards it at
      // 15% from the room's own preset. A refit that walks further than that is the failure the guard names,
      // not a quiet adjustment made after the guard has looked.
      const d0 = Math.hypot(sh.cam.pos[0] - sh.cam.look[0], sh.cam.pos[1] - sh.cam.look[1],
                            sh.cam.pos[2] - sh.cam.look[2]) || 1;
      const dist = () => Math.hypot(sh.cam.pos[0] - sh.cam.look[0], sh.cam.pos[1] - sh.cam.look[1],
                                    sh.cam.pos[2] - sh.cam.look[2]);
      for (; steps < 18; steps++) {
        const r = sample();
        if (r.worst >= 0.055) break;
        if (r.size && r.size <= MIN_SUBJECT_PCT) break;
        if (dist() / d0 > 1.15) { refitFail.push(`${sh.id} ${(dist() / d0 - 1) * 100 | 0}% past the fitted camera`); break; }
        const c = sh.cam, pull = 0.10;
        c.pos = [c.pos[0] + (c.pos[0] - c.look[0]) * pull, c.pos[1] + (c.pos[1] - c.look[1]) * pull,
                 c.pos[2] + (c.pos[2] - c.look[2]) * pull];
        c.fov = Math.min(74, c.fov + 1.5);
        opened++;
      }
      // phase two: with the body whole, slide the lens back toward it so the room keeps its centre, never at the
      // cost of the fit it just bought
      for (let k = 0; k < 5; k++) {
        const r = sample();
        if (Math.abs(r.cx) < 0.05) break;
        const c = sh.cam, tanY = Math.tan(c.fov * Math.PI / 360), aspect = W / H;
        camera.matrixWorld.extractBasis(right, up, fwd);
        // a small recentring only. Unbounded, this walked s014's camera 2 m sideways and the shot lost its
        // subject entirely: a courtroom wall with nobody in it. A camera that is already framing the room does
        // not need to be slid across it.
        const sx = Math.max(-0.25, Math.min(0.25, r.cx * r.d * tanY * aspect * 0.5));
        const move = right.clone().multiplyScalar(sx);
        const tryPos = [c.pos[0] + move.x, c.pos[1], c.pos[2] + move.z];
        const tryLook = [c.look[0] + move.x, c.look[1], c.look[2] + move.z];
        const keep = [c.pos, c.look];
        c.pos = tryPos; c.look = tryLook;
        if (sample().worst < 0.055) { c.pos = keep[0]; c.look = keep[1]; break; }
        steps++;
      }
      window.PB_CAM = window.PB_CAM || {};
      window.PB_CAM[sh.id] = { pos: sh.cam.pos.map((v) => +v.toFixed(3)), look: sh.cam.look.map((v) => +v.toFixed(3)),
                               fov: +sh.cam.fov.toFixed(2) };
      if (steps) fixed.push(`${sh.id} ${steps} step(s)${opened ? `, fov +${opened * 2}` : ''}`);
    }
    if (fixed.length) console.log(`[framing] refit ${fixed.length} shot camera(s): ${fixed.join(', ')}`);
    if (refitFail.length) console.log(`[framing] REFIT FAIL ${refitFail.length}: ${refitFail.join(', ')}`);
    window.PB_REFIT_FAIL = refitFail;
  }

  function renderFrame(f) {
    f = Math.max(0, Math.min(TL.total - 1, f));
    const T = f / FPS, sh = shotAt(f), t = T - sh.start;
    ov.clearRect(0, 0, 1920, 1080);
    if (sh.type === 'card' && !sh.set) { OV.typingCard(ov, sh.segs, T, { size: sh.size }); return { shot: sh.id }; }
    if (sh.type === 'chapter') { OV.chapterCard(ov, sh.text, sh.size); return { shot: sh.id }; }
    const S = sets[sh.set];
    placeCamera(sh, t, f);
    // where the figures stand AT THIS FRAME, not at build time: a set moves people during a shot, and the gate
    // that judges the frame has to read the positions the frame was drawn with.
    if (S && S.cards) {
      // Per FRAME, not per build: a set moves people during a shot, and a gate that judges the build state is
      // judging a frame that never exists. Each entry carries the camera this frame was drawn with, so the gate
      // can measure the picture's own geometry.
      window.PB_FIGS_AT = window.PB_FIGS_AT || {};
      const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
      const at = [];
      for (const [cid, c] of Object.entries(S.cards)) {
        if (!c || !c.group || !c.mesh || (sh.hide || []).includes(cid)) continue;
        const q = new THREE.Vector3(); c.group.getWorldPosition(q);
        at.push({ cid, pos: [+q.x.toFixed(3), +q.y.toFixed(3), +q.z.toFixed(3)],
                  worldH: +(c.mesh.geometry.parameters.height).toFixed(3) });
        // RULE: a set may never stand a figure inside the lens. s014's court put one 0.46 m from the camera and
        // no preset in that room can frame him. Named, never repaired silently.
        const d = camera.position.distanceTo(q);
        if (d < MIN_FIG_DIST) {
          window.PB_RULES = window.PB_RULES || {};
          window.PB_RULES[`${sh.id}`] = `${sh.id}: ${sh.set} stood ${cid} ${d.toFixed(2)}m from the lens at frame ${f} `
            + `(limit ${MIN_FIG_DIST.toFixed(2)}m) - no camera in that room can frame him`;
        }
      }
      window.PB_FIGS_AT[f] = { shot: sh.id, cam: { pos: [+camera.position.x.toFixed(3), +camera.position.y.toFixed(3), +camera.position.z.toFixed(3)],
        look: [+(camera.position.x + fwd.x).toFixed(3), +(camera.position.y + fwd.y).toFixed(3), +(camera.position.z + fwd.z).toFixed(3)],
        fov: +camera.fov.toFixed(2) }, figs: at };
    }
    if (S.setFg) S.setFg(sh.fg || []);
    S.update({ T, t, shot: sh, cue: sh.cue || {}, camera });
    const tq = Math.floor(T * 15) / 15;
    for (const [name, c] of Object.entries(S.cards)) {
      c.face(camera);
      if (c.role === 'set') continue; // driven by the set itself
      if (c.role === 'bg') {
        // background traders: typing, glancing round, the odd stretch
        const ph = c.phase || 0, k = Math.sin(tq * 9 + ph), turn = Math.sin(tq * 0.9 + ph * 2);
        const stretch = Math.sin(tq * 0.5 + ph) > 0.93;
        c.set({ light: P.bgLight || { x: 0.0, y: -1.0, color: '#ffd090', rim: 0.5, dark: 0.3 }, noLegs: true, t: tq, headDx: Math.round(turn * 22), tilt: turn * 0.06, bob: Math.round(Math.abs(k) * 4),
          armL: stretch ? { e: [300, 800], h: [330, 560], hand: 'open' } : { e: [340, 1000], h: [420 + k * 14, 1100 - Math.abs(k) * 10], hand: 'open' },
          armR: stretch ? { e: [724, 800], h: [694, 560], hand: 'open' } : { e: [684, 1000], h: [600 - k * 14, 1100 - Math.abs(Math.cos(tq * 9 + ph)) * 10], hand: 'open' },
          smallHead: c.headPixels(camera, H) < GLASS_MIN_HEAD_PX }, 0.78);
        continue;
      }
      const C = CAST[c.castId || name]; if (!C) continue;
      c.group.visible = !(sh.hide || []).includes(name);
      const Pz = interp(sh.act?.[name] || [[0, C.rest]], C.poses, T);
      // light: the shot's key light for this character (from the nearest lamp in that framing), else the cast default;
      // armW: the shot's arm weight (thinner in close-ups so an arm doesn't read as a black tube), else the design's
      const st = { ...Pz, armW: sh.armW?.[name], light: sh.light?.[name] || C.light, t: tq };
      if (C.talks) {
        const vm = speaking(name, T) ? mouthOf(name, f) : null;
        // a reaction pose can name its own resting mouth (restMouth: 'OO', 'frown', 'bigSmile', 'flat'...)
        st.mouth = vm || Pz.restMouth || (Pz.shock > 0.3 ? 'OO' : Pz.eyes === 'happy' ? (C.happyMouth || 'smile') : 'X');
      } else if (C.happyMouth) st.mouth = Pz.restMouth || (Pz.eyes === 'happy' ? C.happyMouth : 'X');
      if (C.blink) st.blink = !speaking(name, T) && (Math.floor(T * FPS + (C.blink.offset || 0)) % 79) < 3 && Pz.eyes !== 'happy';
      if (C.breath) st.bob = (Pz.bob || 0) + Math.round(Math.sin(T * C.breath.rate + (C.breath.phase || 0)) * C.breath.amp);
      // fine face detail only where the face is big enough to hold it (see GLASS_MIN_HEAD_PX)
      st.smallHead = c.headPixels(camera, H) < GLASS_MIN_HEAD_PX;
      c.set(st, C.tint ?? 1);
    }
    showCutout(sh.set, S, sh);
    renderPass.scene = S.scene; dof.scene = S.scene; ink.scene = S.scene;
    const IK = P.sets?.[sh.set]?.ink, kind = kindOf[sh.set];
    ink.enabled = IK !== false;
    ink.uniforms.inkFar.value = IK?.far ?? INK_FAR[kind] ?? 20; ink.uniforms.seed.value = (Math.floor(T * 15) % 3) * 0.37; // the line boils very slightly on twos
    ink.uniforms.width.value = IK?.width ?? INK_W[kind] ?? 2.1;
    dof.enabled = !!sh.dof;
    if (sh.dof) {
      let focus = sh.dof.focus;
      if (sh.dof.target) { const ts = [].concat(sh.dof.target); let z = 0; for (const n of ts) { const c = S.cards[n]; if (!c) throw new Error(`shot ${sh.id}: dof target "${n}" is not in set ${sh.set}`); const p = new THREE.Vector3(); c.group.getWorldPosition(p); p.y += c.headY ?? 1.0; p.applyMatrix4(camera.matrixWorldInverse); z += -p.z; } focus = z / ts.length; }
      dof.uniforms.focus.value = focus; dof.uniforms.aperture.value = sh.dof.aperture; dof.uniforms.maxblur.value = sh.dof.maxblur;
    }
    const close = !!sh.dof?.target;
    // a shot's grade is a whole look (the project's mood table), so every grade term is per shot, and a close-up
    // only lifts saturation and vignette relative to the shot's own values
    const SG = sh.grade || {};
    grade.uniforms.warm.value = SG.warm ?? G.warm; grade.uniforms.lift.value = SG.lift ?? G.lift;
    grade.uniforms.sat.value = (SG.sat ?? G.sat) * (close ? G.satClose / G.sat : 1);
    grade.uniforms.vig.value = SG.vig ?? (close ? G.vigClose : G.vig);
    grade.uniforms.gam.value = SG.gam ?? G.gam ?? 1.12; grade.uniforms.con.value = SG.con ?? G.con ?? 1.08;
    grade.uniforms.flrMin.value = SG.flrMin ?? G.flrMin ?? 0.0;
    if (SG.flrTint) grade.uniforms.flrTint.value.set(SG.flrTint[0], SG.flrTint[1], SG.flrTint[2]);
    composer.render();
    // ---- overlay
    if (sh.type === 'card') {
      ov.save(); ov.fillStyle = 'rgba(6,8,12,0.34)'; ov.fillRect(0, 0, W, H); ov.restore();
      OV.typingCard(ov, sh.segs, T, { size: sh.size, backdrop: false });
      return { shot: sh.id };
    }
    if (sh.tag) {
      const tg = sh.tag, u = clamp((T - tg.t0) / Math.max(0.1, tg.t1 - tg.t0));
      OV.tag(ov, tg.text, u, tg.x, tg.y, tg.size, tg.fill || '#ffffff');
      if (tg.arrow && u >= 1) { ov.save(); ov.lineCap = 'round'; ov.lineWidth = 20; ov.strokeStyle = '#141014'; const wob = Math.sin(T * 12) * 6; const p = () => { ov.beginPath(); ov.moveTo(tg.x + 60, tg.y + 30); ov.quadraticCurveTo(tg.x - 40, tg.y + 120 + wob, tg.x - 150, tg.y + 210 + wob); ov.moveTo(tg.x - 150, tg.y + 210 + wob); ov.lineTo(tg.x - 95, tg.y + 205 + wob); ov.moveTo(tg.x - 150, tg.y + 210 + wob); ov.lineTo(tg.x - 138, tg.y + 155 + wob); }; p(); ov.stroke(); ov.lineWidth = 10; ov.strokeStyle = tg.fill; p(); ov.stroke(); ov.restore(); }
    }
    if (sh.counter) {
      const c = sh.counter, u = easeOut(clamp((T - c.t0) / (c.t1 - c.t0)));
      if (T >= c.t0 - 0.2) OV.counter(ov, c.label, (c.prefix || '') + fmtInt(c.from + (c.to - c.from) * u) + (c.plus && u >= 1 ? '+' : ''), c.x ?? 1820, c.y ?? 250, { size: c.size ?? 140, color: c.color || '#ffd34a', shake: u > 0 && u < 1 ? 1 : 0.3, t: T });
    }
    if (sh.ring && T >= sh.ring.at && T < sh.ring.at + 0.9) {
      const a = S.anchors?.[sh.ring.anchor || 'clock']; if (!a) throw new Error(`shot ${sh.id}: ring needs an anchor in set ${sh.set}`);
      const p = new THREE.Vector3(...a).project(camera);
      OV.ringLines(ov, (p.x + 1) / 2 * W, (1 - p.y) / 2 * H, 230, clamp((T - sh.ring.at) / 0.9), 9, sh.ring.text ?? 'RIIING!');
    }
    if (sh.props2d) drawProps(ov, sh.props2d, T);
    if (sh.title) OV.titleCard(ov, t, sh.title);
    if (sh.flashIn) { const fi = f - sh.f0; OV.flash(ov, fi === 0 ? 1 : fi === 1 ? 0.55 : 0); }
    return { shot: sh.id };
  }

  // ---- the geometry check. A slot is solved for a body, and the body can change (a generated figure, a new
  // pose, a set dressed differently), so the result is measured rather than assumed: for every figure in the
  // shot, is the head, the torso and the legs each visible above whatever the set puts in front of them, does
  // the body box cut into furniture, and is every word the set paints entirely inside the frame.
  const _b3 = (o) => new THREE.Box3().setFromObject(o);
  window.inspectFrame = (f) => {
    renderFrame(f);
    const sh = TL.shots.find((s) => f >= s.f0 && f < s.f1) || TL.shots[0];
    const S = sets[sh.set];
    const cards = (S && S.cards) || {};
    const figRoots = new Set(Object.values(cards).map((c) => c.group));
    const inFigure = (o) => { for (let n = o; n; n = n.parent) if (figRoots.has(n)) return true; return false; };
    const furniture = [];
    if (S && S.scene) S.scene.traverse((o) => {
      if (!o.isMesh || inFigure(o)) return;
      if (o.userData && (o.userData.hull || o.userData.noInk && o.geometry && o.geometry.type === 'PlaneGeometry')) return;
      // light, glow, glass and shadow are not furniture: they never hide a body, and a light cone's box would
      // swallow the figure standing in it
      const m = o.material;
      if (!m || m.transparent || (m.opacity != null && m.opacity < 0.999) || m.depthWrite === false) return;
      const b = _b3(o), sz = b.getSize(new THREE.Vector3());
      if (sz.x > 14 || sz.y > 14 || sz.z > 14) return;       // floor, walls, backdrop: the room itself
      furniture.push({ b, o });
    });
    const ray = new THREE.Raycaster();
    const figures = [];
    // RULE (a set-design rule, not a patch): a set piece tall enough to stand in front of a person may not sit
    // within a few metres of the lens on its axis. The court put a 1.9 m chair back 2.8 m in front of the
    // camera and the shot rendered as a red wall with nobody in it, while every framing number was healthy.
    const axisFaults = [];
    if (S && S.scene) {
      const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion).normalize();
      for (const x of furniture) {
        const b = x.b, sz = b.getSize(new THREE.Vector3()), c = b.getCenter(new THREE.Vector3());
        if (sz.y < 1.2) continue;                     // a desk, a bench, a table: it cannot hide a person
        // a rod, a pen, a cable, a lamp stand: tall but too thin to swallow a frame, and firing on those is how a
        // detector loses its authority
        if (sz.x < 0.3 || sz.z < 0.08) continue;
        const v = c.clone().sub(camera.position);
        const along = v.dot(fwd);
        if (along <= 0.4 || along > 4.0) continue;    // behind the lens, or too far to swallow the frame
        const perp = v.clone().addScaledVector(fwd, -along).length();
        if (perp > 0.6) continue;                     // off the axis: it frames the shot instead of blocking it
        axisFaults.push(`${sz.x.toFixed(2)}x${sz.y.toFixed(2)}x${sz.z.toFixed(2)}m set piece at `
                        + `(${c.x.toFixed(2)},${c.y.toFixed(2)},${c.z.toFixed(2)}) stands ${along.toFixed(2)}m in front of the `
                        + `lens, ${perp.toFixed(2)}m off its axis`);
      }
    }
    for (const [cid, card] of Object.entries(cards)) {
      const g = card.group; if (!g || !g.visible) continue;
      if (card.role === 'bg' || card.role === 'set') continue;   // scenery, not a figure the shot is about
      const p = new THREE.Vector3(); g.getWorldPosition(p);
      const h = (g.userData && g.userData.worldH) || (card.mesh?.geometry?.parameters?.height) || 1.6;
      const parts = { head: 0.93, chest: 0.70, hips: 0.50, knees: 0.28 };
      const seen = {}, blockers = {};
      // what is in the way, named: a fault that says "occluded" without saying by WHAT is a fault nobody can fix
      const describe = (o) => {
        const b = _b3(o), sz = b.getSize(new THREE.Vector3()), c = b.getCenter(new THREE.Vector3());
        return `${o.name || 'set piece'} ${sz.x.toFixed(2)}x${sz.y.toFixed(2)}x${sz.z.toFixed(2)}m at `
             + `(${c.x.toFixed(2)},${c.y.toFixed(2)},${c.z.toFixed(2)})`;
      };
      for (const [name, u] of Object.entries(parts)) {
        const target = new THREE.Vector3(p.x, h * u, p.z);
        const dir = target.clone().sub(camera.position); const dist = dir.length(); dir.normalize();
        ray.set(camera.position, dir); ray.far = dist - 0.02; ray.near = 0;
        const hits = ray.intersectObjects(furniture.map((x) => x.o), false).filter((q) => q.distance < dist - 0.02);
        seen[name] = hits.length === 0;
        if (hits.length) blockers[name] = describe(hits[0].object);
      }
      // framing: the body box projected through this shot's camera must sit inside the frame. A close-up may
      // crop below the hips, but a head cut by the top edge, a body cut by a side edge, or a figure mostly out
      // of frame is a fault.
      // the figure's own card, not the group: the group also carries the soft ground shadow, a horizontal
      // plane whose near corner projects below the frame and made a perfectly framed figure read as cut
      const bbw = _b3(card.mesh || g);
      let cut = null;
      {
        const cs = [];
        for (let i2 = 0; i2 < 8; i2++) {
          const v = new THREE.Vector3(i2 & 1 ? bbw.max.x : bbw.min.x, i2 & 2 ? bbw.max.y : bbw.min.y,
                                      i2 & 4 ? bbw.max.z : bbw.min.z).project(camera);
          cs.push(v);
        }
        const xs = cs.map((v) => v.x), ys = cs.map((v) => v.y);
        const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
        const below = Math.max(0, -1 - minY) / Math.max(1e-6, maxY - minY);   // share of the body below the frame
        const insideX = (Math.min(maxX, 1) - Math.max(minX, -1)) / Math.max(1e-6, maxX - minX);
        // a close-up may crop the side of a body the way it crops the bottom; a figure with most of itself
        // outside the frame is the fault
        // a character cut by any edge is a cropped character: a close-up may be tight, but the body has to be
        // whole in frame
        if (insideX < 0.92) cut = 'side';
        else if (maxY > 1.0) cut = 'head';
        // the feet below the bottom edge is normal cinema, not a crop: a figure standing at a bench or a desk has
        // its feet outside the frame in most shots of a film, and flagging it made this check fire on good frames
      }
      // a prop does not have to cross the ray to the head centre to be in the subject's face. Project the head
      // as a box and every piece between the lens and the figure as a box, and measure the overlap: that is what
      // the eye sees. The ray test alone missed a tool standing squarely in front of a face.
      let faceBlock = null, faceCross = null, headBox = null, faceBox = null;
      {
        const hp = new THREE.Vector3(); g.getWorldPosition(hp);
        const hcy = hp.y + (card.headY ?? h * 0.55);
        const rN = (card.headPixels(camera, H) / (H / 2));
        const hv = new THREE.Vector3(hp.x, hcy, hp.z).project(camera);
        const head = { l: hv.x - rN, r: hv.x + rN, t: hv.y + rN, b: hv.y - rN };
        // the face is the lower 60% of the head: the eyes and mouth, which nothing may cross
        const face = { l: head.l, r: head.r, t: head.b + (head.t - head.b) * 0.60, b: head.b };
        const px = (v) => [Math.round((v.l + 1) / 2 * W), Math.round((1 - v.t) / 2 * H),
                           Math.round((v.r + 1) / 2 * W), Math.round((1 - v.b) / 2 * H)];
        headBox = px(head); faceBox = px(face);
        // the figure's own distance ALONG the axis, not the 3D distance to its feet: comparing a piece's axis
        // distance with a hypotenuse made a panel standing behind the subject read as in front of his face.
        const figAlong = new THREE.Vector3(hp.x, hcy, hp.z).sub(camera.position)
          .dot(new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion));
        const headArea = Math.max(1e-6, (head.r - head.l) * (head.t - head.b));
        for (const x of furniture) {
          const c = x.b.getCenter(new THREE.Vector3());
          const along = c.clone().sub(camera.position).dot(new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion));
          if (along <= 0.2 || along >= figAlong - 0.05) continue;   // behind the lens, or behind the figure
          const sz = x.b.getSize(new THREE.Vector3());
          if (sz.x < 0.06 && sz.z < 0.06) continue;                                     // a rod seen end-on
          // the room itself is not a prop: a floor or a wall plane projects over every head in the frame
          if (Math.max(sz.x, sz.y, sz.z) > 6 || x.b.containsPoint(camera.position)) continue;
          let l = 9, r = -9, t = -9, b = 9;
          for (let i2 = 0; i2 < 8; i2++) {
            const v = new THREE.Vector3(i2 & 1 ? x.b.max.x : x.b.min.x, i2 & 2 ? x.b.max.y : x.b.min.y,
                                        i2 & 4 ? x.b.max.z : x.b.min.z).project(camera);
            l = Math.min(l, v.x); r = Math.max(r, v.x); t = Math.max(t, v.y); b = Math.min(b, v.y);
          }
          const ow = Math.max(0, Math.min(r, head.r) - Math.max(l, head.l));
          const oh = Math.max(0, Math.min(t, head.t) - Math.max(b, head.b));
          const share = (ow * oh) / headArea;
          if ((r - l) * (t - b) > 0.7 * 4) continue;   // a piece that fills most of the frame is the room, not a prop
          const fw = Math.max(0, Math.min(r, face.r) - Math.max(l, face.l));
          const fh = Math.max(0, Math.min(t, face.t) - Math.max(b, face.b));
          const fshare = (fw * fh) / Math.max(1e-6, (face.r - face.l) * (face.t - face.b));
          // 25%, not 8%: f00253, an accepted frame, has a bench tool crossing 20% of the face and reads fine, while
          // s001's tool crosses 33% and is the fault. The threshold is calibrated on those two frames.
          if (fshare > 0.25 && (!faceCross || fshare > faceCross.share)) {
            faceCross = { share: +fshare.toFixed(2), what: describe(x.o) };
          }
          if (share > 0.25 && (!faceBlock || share > faceBlock.share)) {
            faceBlock = { share: +share.toFixed(2), what: describe(x.o) };
          }
        }
      }
      const bb = _b3(g).expandByScalar(-0.03);
      const figVol = Math.max(1e-6, (bb.max.x - bb.min.x) * (bb.max.y - bb.min.y) * (bb.max.z - bb.min.z));
      // a body can share a sliver of space with a desk it stands at; it is inside furniture when the middle of the
      // body is inside a box, or when a box takes most of the body's own volume
      const centre = new THREE.Vector3(p.x, h * 0.5, p.z);
      const centreInside = furniture.some((x) => x.b.containsPoint(centre));
      // a chair through the torso is an INTERSECTION, not an occlusion, and the share of the whole body volume is
      // the wrong metric for it: a chair back passing through a chest takes a small slice of a whole figure. Measure
      // the torso itself, a slab round the body at chest height, and name any piece that takes a real part of it.
      let torsoHits = null;
      {
        const tw = h * 0.28, td = h * 0.16, th = h * 0.30;
        const tb = new THREE.Box3(new THREE.Vector3(p.x - tw / 2, h * 0.47, p.z - td / 2),
                                  new THREE.Vector3(p.x + tw / 2, h * 0.47 + th, p.z + td / 2));
        const tv = tw * td * th;
        for (const x of furniture) {
          if (!x.b.intersectsBox(tb)) continue;
          const i = tb.clone().intersect(x.b), sz = i.getSize(new THREE.Vector3());
          const share = (sz.x * sz.y * sz.z) / tv;
          if (share > 0.2 && (!torsoHits || share > torsoHits.share)) torsoHits = { share: +share.toFixed(2), what: describe(x.o) };
        }
      }
      let worstOverlap = 0;
      for (const x of furniture) {
        if (!x.b.intersectsBox(bb)) continue;
        const i = bb.clone().intersect(x.b), sz = i.getSize(new THREE.Vector3());
        worstOverlap = Math.max(worstOverlap, (sz.x * sz.y * sz.z) / figVol);
      }
      // what blocks the hips: a box whose top is at table height means the figure is standing behind a table
      let hipBlockerTop = null;
      if (!seen.hips) {
        const target = new THREE.Vector3(p.x, h * 0.5, p.z);
        const dir = target.clone().sub(camera.position); const dist = dir.length(); dir.normalize();
        ray.set(camera.position, dir); ray.far = dist - 0.02;
        const hit = ray.intersectObjects(furniture.map((x) => x.o), false).find((q) => q.distance < dist - 0.02);
        if (hit) hipBlockerTop = +_b3(hit.object).max.y.toFixed(2);
      }
      figures.push({ id: cid, worldH: +h.toFixed(2), visible: seen, blockers, faceBlock, faceCross, torsoHits, cut,
                     headBox, faceBox,
                     hidden: Object.entries(seen).filter(([, v]) => !v).map(([k]) => k),
                     centreInside, overlap: +worstOverlap.toFixed(2), hipBlockerTop });
    }
    const signs = [];
    if (S && S.scene) S.scene.traverse((o) => {
      if (!o.userData || !o.userData.setSign) return;
      const b = _b3(o);
      let outside = 0, worst = 0;
      for (let i = 0; i < 8; i++) {
        const v = new THREE.Vector3(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z).project(camera);
        const over = Math.max(Math.abs(v.x) - 1, Math.abs(v.y) - 1);
        if (over > 0) { outside++; worst = Math.max(worst, over); }
      }
      signs.push({ text: o.userData.setSign, outside, worst: +worst.toFixed(3) });
    });
    return { frame: f, shot: sh.id, set: sh.set || null, figures, signs, axisFaults };
  };
  window.renderFrame = renderFrame;
  window.__total = TL.total;
  window.__shots = TL.shots.map((s) => ({ id: s.id, start: s.start, end: s.end, f0: s.f0, f1: s.f1, type: s.type || 'pic', set: s.set || null, move: s.move || null }));
  if (!NOPRE) for (const sh of TL.shots) if (!sh.type) renderFrame(sh.f0);
  window.__ready = true;
}
