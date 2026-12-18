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
// THE SET LIBRARY IS DELETED. A scene is generated per beat, so there is nothing to look up: a project that names a
// set now fails here, loudly, instead of being quietly pointed at the nearest room.
const SETS = {};
import { interp } from './anim.js';
import { buildScene } from './scene.js';
import { bgPerson, GLASS_MIN_HEAD_PX } from './chars.js';
import { FPS, clamp, easeOut, fmtInt, noise1 } from './util.js';
import * as OV from './overlay.js';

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
    // THE LINE IS A LINE, AT ONE WEIGHT, AT EVERY DISTANCE. This used to breathe with a noise field (0.55x to 1.5x),
    // wobble the sampling point by up to 1.4 px, and thin with depth, so one boundary was 0.8 px here and 2.2 px there
    // and gone in the far half of the room. The reference draws one weight on every boundary - body against wall, arm
    // against body, desk edge, lamp - and it does not thin with distance. Measured on their frames: 3-4 px at a 300 px
    // figure. So the width is constant and it is set in output pixels by the caller.
    float w = width;
    vec2 uv = vUv;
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
    // no distance fade: ink is ink whether the boundary is a metre or eight metres away. inkFar is kept as a uniform so
    // a description that still passes it does not break, but it no longer decides whether a line is drawn.
    e = clamp(e * strength, 0.0, 1.0);
    gl_FragColor = vec4(mix(col.rgb, vec3(0.006, 0.005, 0.008), e), col.a);
  }`;
class InkPass extends Pass {
  constructor(scene, camera) {
    super();
    this.scene = scene; this.camera = camera;
    this.rt = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType }); this.rt.depthTexture = new THREE.DepthTexture(W, H); this.rt.depthTexture.type = THREE.UnsignedIntType;
    this.nm = { [THREE.FrontSide]: new THREE.MeshNormalMaterial({ side: THREE.FrontSide }), [THREE.BackSide]: new THREE.MeshNormalMaterial({ side: THREE.BackSide }), [THREE.DoubleSide]: new THREE.MeshNormalMaterial({ side: THREE.DoubleSide }) };
    this.uniforms = { tColor: { value: null }, tNormal: { value: this.rt.texture }, tDepth: { value: this.rt.depthTexture }, res: { value: new THREE.Vector2(W, H) }, near: { value: 0.05 }, far: { value: 300 }, width: { value: 1.5 }, inkFar: { value: 20 }, seed: { value: 0 }, strength: { value: 1.0 } };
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
  // the voice track's lines as a list (TL.lines is keyed by line id)
  const LINES = Object.values(TL.lines || {});
  for (const f of ['80px Hand', '80px Lucky']) await document.fonts.load(f);

  const renderer = new THREE.WebGLRenderer({ antialias: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.setPixelRatio(1); renderer.setSize(W, H);
  renderer.toneMapping = THREE.NoToneMapping; renderer.outputColorSpace = THREE.SRGBColorSpace;
  document.getElementById('gl').appendChild(renderer.domElement);
  const gl = renderer.getContext(); const dbg = gl.getExtension('WEBGL_debug_renderer_info');
  window.__info = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : 'unknown';
  const ovc = document.getElementById('ov');
  ovc.width = W; ovc.height = H; ovc.style.width = W + 'px'; ovc.style.height = H + 'px';
  const glEl = document.getElementById('gl'); glEl.style.width = W + 'px'; glEl.style.height = H + 'px';
  document.body.style.width = W + 'px'; document.body.style.height = H + 'px';
  const ov = ovc.getContext('2d');
  // LETTERBOX. 0.128 of the frame height per side leaves 2.39:1 inside a 16:9 render, which is the reference's frame.
  // The bars are drawn in the grade pass (pure black, ungraded) and the overlay is mapped into the content box, so a
  // typing card is composed inside the picture instead of across the bars. A shot may override with "letterbox".
  const LB = P.letterbox ?? 0.128;
  const setOvTransform = (lb) => ov.setTransform(W / 1920, 0, 0, (H * (1 - 2 * lb)) / 1080, 0, H * lb);
  setOvTransform(LB);

  // cast designs: a design can be literal, or {"bgPerson": [index, front]} for a generated extra
  const design = (id) => { const d = CAST[id].design; return d.bgPerson ? { ...bgPerson(...d.bgPerson), ...(d.override || {}) } : d; };
  const ctx = { cast: CAST, design };
  // STAGE TO REACH. A description says what a figure does and with what, not where the prop has to sit for a hand to
  // touch it. Before any set is built, every action that names an object is measured against its figure's reach - half
  // a card width - and an object staged outside it is MOVED to the nearest point inside it. The prop moves, not the
  // arm: the rig, the ink weight and the flat fill are all card-space and stay that way. An item marked "fixed": true
  // is the author's deliberate place, so it is never moved and the reach check in the gate reports the conflict.
  const staged = [];
  for (const [setName, S] of Object.entries(P.sets || {})) {
    const desc = S.desc || {};
    const items = (desc.items || []).filter((i) => i.name && Array.isArray(i.at));
    for (const f of desc.figures || []) {
      const acts = f.actions || (f.action ? [f.action] : []);
      for (const a of acts) {
        if (!a || !a.object || Array.isArray(a.at)) continue;
        const it = items.find((i) => i.name === a.object);
        if (!it || it.fixed) continue;
        const reach = (f.h || 1.65) * (1024 / 1536) * 0.5;
        const dx = it.at[0] - f.at[0], dz = it.at[2] - f.at[2];
        const d = Math.hypot(dx, dz);
        // A WIDE OBJECT IS STAGED BY ITS NEAR EDGE, NOT ITS CENTRE. Measuring to the centre of a two-metre board puts the
        // board's face inside the actor's own body: the hand reaches the middle of a surface the actor is standing in
        // front of, and the words are behind him. The surface the hand touches is half the object's width closer than
        // its centre, so that is the distance the reach is measured against.
        const halfW = Math.max(0.02, Math.max(it.w || 0, it.d || 0) * 0.5);
        const dEdge = d - halfW;
        if (dEdge <= reach * 0.92) continue;
        const k = (reach * 0.92 + halfW) / d;
        staged.push(`${setName}: "${it.name}" was ${d.toFixed(2)} m from figure "${f.id}" centre to centre, its near edge ${dEdge.toFixed(2)} m, and is now ${(reach * 0.92 + halfW).toFixed(2)} m centre to centre so the edge sits at ${(reach * 0.92).toFixed(2)} m, for "${a.do || a.kind}"`);
        it.at = [f.at[0] + dx * k, it.at[1], f.at[2] + dz * k];
      }
    }
  }
  if (staged.length) { console.log('[stage] ' + staged.join('; ')); window.__staged = staged; }
  // SIDE. "R" is the default and says nothing, so it is accepted. "L" is a request for an arm the rig does not drive,
  // and it used to be accepted and ignored - the exact defect class this engine is built to refuse. Left is an error
  // that names the figure and the verb.
  {
    const bad = [];
    for (const [setName, S] of Object.entries(P.sets || {})) {
      for (const f of (S.desc && S.desc.figures) || []) {
        for (const a of (f.actions || (f.action ? [f.action] : []))) {
          const side = a && a.side;
          if (side === undefined || side === null) continue;
          if (String(side).toUpperCase() === 'R') continue;
          bad.push(`set "${setName}", figure "${f.id}": action "${a.do || a.kind}" asks for side "${side}"; only the right arm is driven by every verb, so a left-hand action is not implemented. Omit "side" (right is the default), or mirror the figure so its right hand is the hand you need.`);
        }
      }
    }
    if (bad.length) throw new Error('an action asks for an arm the rig does not drive:\n  ' + bad.join('\n  '));
  }
  // AN ACTOR IN FRONT OF A SURFACE THE CAMERA READS. The hand can reach a board and the audience still read nothing,
  // because the actor is standing on the word. Measured in the horizontal plane: how much of the surface's width is
  // behind the figure's own body. Reported, not refused - a deliberate foreground figure is a legitimate composition -
  // but written down, because a half-hidden sign is invisible in a render log.
  {
    const blocked = [];
    for (const [setName, S] of Object.entries(P.sets || {})) {
      const desc = S.desc || {};
      const faces = (desc.items || []).filter((i) => i.name && i.text && Array.isArray(i.at) && (i.w || i.d));
      for (const it of faces) {
        const halfW = Math.max(it.w || 0, it.d || 0) * 0.5;
        for (const f of desc.figures || []) {
          const bodyHalf = (f.h || 1.65) * 0.145;                    // the card's body width in metres, half of it
          const dx = f.at[0] - it.at[0], dz = f.at[2] - it.at[2];
          const lateral = Math.abs(dx);
          const cover = Math.min(1, Math.max(0, (halfW + bodyHalf - lateral) / (2 * halfW)));
          if (cover > 0.02 && dz > -0.6) {                             // in front of the face, not behind it
            blocked.push(`${setName}: figure "${f.id}" stands in front of about ${(cover * 100).toFixed(0)}% of the readable face of "${it.name}" - move the figure to the end the writing starts from, so the word is not written behind its own body`);
          }
        }
      }
    }
    if (blocked.length) { console.log('[stage] ' + blocked.join('; ')); window.__staged = (window.__staged || []).concat(blocked); }
  }
  // build the sets in the order the project lists them (order matters for identical renders)
  const sets = {};
  for (const [name, cfg] of Object.entries(P.sets || {})) {
    const kind = cfg.kind || name;
    // THE BRIDGE. A set can be a scene description: the shot loop does not care where the room came from, only that a
    // THREE scene exists with a camera and its own lights. The description is built with the film's own camera for the
    // shots that use it, so a figure declared to face the camera faces the one that will photograph it.
    if (kind === 'scene') {
      const cam = (TL.shots.find((s) => s.set === name && !s.type && s.cam) || {}).cam;
      const desc = cam ? { ...cfg.desc, camera: { pos: cam.pos, look: cam.look, fov: cam.fov, roll: cam.roll } } : cfg.desc;
      const built = buildScene(desc, { w: W, h: H, palette: P.palette || {} });
      // the shot loop asks a set for the same handful of things whatever built it: its scene, its cast cards (a
      // description's figures are already in the scene, so the card table is empty), an update hook and its anchors
      sets[name] = { scene: built.scene, camera: built.camera, figures: built.figures, fgGroups: [], cards: {}, anchors: {},
                     named: built.named || {}, update: built.update || (() => {}), fromDescription: true };
      continue;
    }
    if (!SETS[kind]) throw new Error(`project.json: unknown set "${kind}" (sets: ${Object.keys(SETS).join(', ')})`);
    sets[name] = SETS[kind](cfg, ctx);
    // the labels a script declared are painted onto the room, not floated over the picture
  }
  const kindOf = {}; for (const [name, cfg] of Object.entries(P.sets || {})) kindOf[name] = cfg.kind || name;
  // AMBIENT FILL, every set. A set places its own practicals, which left the room around them nearly black - a lit
  // island in a void. One hemisphere fill per set gives the room a base of light to sit in; a beat that wants to be
  // dark asks for it in its mood grade instead of relying on having no ambient at all.
  for (const S of Object.values(sets)) if (S && S.scene && !S.fromDescription) {
    // ambient fill + a soft key from the front-top: the practicals in a set are pools, not room light, so without a
    // fill the walls sit near black and the room reads as a lit island in a void
    S.scene.add(new THREE.HemisphereLight(0xd8e2f0, 0x6a5240, 1.55));
    // a room stands on a floor. A set that models its own ground is left alone; every other set gets one plane so the
    // wall meets something the camera can see and the cast has something to stand on.
    if (kindOf[name] !== 'floor') {
      const fl = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.MeshToonMaterial({ color: 0x5a5c66 }));
      fl.rotation.x = -Math.PI / 2; S.scene.add(fl);
    }
    const fill = new THREE.DirectionalLight(0xffd9a8, 2.7); fill.position.set(-6, 5, 5); S.scene.add(fill);
    const bounce = new THREE.DirectionalLight(0x9fc0e8, 1.95); bounce.position.set(7, 3, -5); S.scene.add(bounce);
    // a floor bounce: light that has hit the floor comes back up, which is what stops a room reading as a card
    const floorBounce = new THREE.DirectionalLight(0xffcf9e, 0.55); floorBounce.position.set(2, -3, 5); S.scene.add(floorBounce);
  }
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
      const free = cands.find((c2) => !buried(card, c2));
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
  // THE INK PASS RUNS LAST, AFTER THE BLOOM. It used to be added straight after the render pass, so the bloom was
  // composited on top of the line and a lit shape's own glow washed its outline away: that is why the outline looked
  // like the end of a shading ramp rather than a drawn edge, and why a frame with a blown practical had no black in it
  // at all. The pass builds its own normal/depth target from the scene, so its position in the chain does not change
  // what it measures - only whether the line survives to the output.
  const ink = new InkPass(first.scene, camera);
  ink.uniforms.width.value = P.ink_width ?? Math.max(2.5, Math.round(4.2 * (H / 720) * 10) / 10);
  // THE LENS. Depth of field is real now: a bokeh pass that respects the cut-out alpha of the figure cards, so a
  // background softens without the figures turning into soft rectangles. It is off unless a shot asks for it with
  // "dof": { focus, aperture, maxblur } or a target, because a deep-focus room is a legitimate choice.
  const dof = new DOFPass(first.scene, camera, { focus: 3, aperture: 0.00005, maxblur: 0.006 });
  dof.enabled = false;
  composer.addPass(dof);
  // bloom on by default in the film path: a lamp glows without washing the lit faces out. project.json "bloom":
  // [strength, radius, threshold], or "bloom": false to turn it off.
  const BL = P.bloom === false ? null : (P.bloom || [0.32, 0.4, 0.88]);
  const bloom = BL ? new UnrealBloomPass(new THREE.Vector2(W, H), BL[0], BL[1], BL[2]) : null;
  if (bloom) composer.addPass(bloom);
  composer.addPass(ink);          // the line is drawn over the bloom, not under it
  composer.addPass(new OutputPass());
  // grade: true blacks, more saturation (more again on close-ups), mid-tone contrast, highlight shoulder, vignette
  // BRIGHTNESS DEFAULTS. The old defaults (lift 0, flrMin 0, vig 0.38) are what produced a 0.15 mean luma with 42% of
  // the picture under 0.08 - a dark void with a lit subject standing in it. A normal beat now lifts the mid-tones and
  // puts a floor under the blacks, so a room reads as a lit room. A suspense or crisis beat opts back out with its own
  // grade (lift: 0, flrMin: 0, vig: 0.5), which is the only place deep dark grading is allowed.
  const G = { sat: 1.35, satClose: 1.45, vig: 0.26, vigClose: 0.34, warm: 0.035, lift: 0.13, flrMin: 0.075,
              scurve: 0.35, flrTint: [0.075, 0.068, 0.060], ...(P.grade || {}) };
  const grade = new ShaderPass({
    uniforms: { tDiffuse: { value: null }, lift: { value: 0.13 }, warm: { value: 0 }, sat: { value: 1.35 }, gam: { value: 1.12 }, con: { value: 1.08 }, vig: { value: 0.26 }, flrMin: { value: 0.075 }, scurve: { value: 0.35 }, bar: { value: 0.128 }, grain: { value: 0.05 }, gtime: { value: 0 }, flrTint: { value: new THREE.Vector3(0.075, 0.068, 0.060) }, aspect: { value: W / H } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `uniform sampler2D tDiffuse; uniform float lift, warm, sat, vig, aspect, gam, con, flrMin, scurve, bar, grain, gtime; uniform vec3 flrTint; varying vec2 vUv;
      vec3 shoulder(vec3 x){ float k = 0.8; vec3 s = k + (1.0 - k) * 0.78 * (1.0 - exp(-(x - k) / ((1.0 - k) * 0.78))); return mix(x, s, step(k, x)); }
      vec3 scurveOf(vec3 x, float k){ vec3 s = x * x * (3.0 - 2.0 * x); return mix(x, s, k); }
      void main(){ vec3 c = texture2D(tDiffuse, vUv).rgb;
        c = shoulder(c); c = pow(max(c, 0.0), vec3(gam));
        c = clamp((c - 0.5) * con + 0.5, 0.0, 1.0);
        c = scurveOf(clamp(c, 0.0, 1.0), scurve);
        float l = dot(c, vec3(0.299,0.587,0.114)); c = mix(vec3(l), c, sat);
        c.r *= 1.0 + warm; c.b *= 1.0 - warm;
        vec2 p = (vUv - 0.5) * vec2(aspect, 1.0); float r = length(p) / 0.95; c *= 1.0 - vig * smoothstep(0.28, 1.05, r);
        c = lift + c * (1.0 - lift);
        // A fill must never become a hole. Below the floor a pixel keeps its own hue and is scaled up until its
        // brightest channel reaches the floor, so a dark blue shelf stays a dark blue shelf instead of grading to
        // black and leaving its outline hanging in nothing. A true black takes the mood's dim tint instead.
        float lm = max(max(c.r, c.g), c.b);
        if (lm < flrMin) c = (lm > 0.002) ? c * (flrMin / lm) : flrTint;
        // film grain: a fine, moving, per-pixel noise that only bites in the mids and shadows, so a lit face stays clean
        if (grain > 0.0) {
          vec2 gp = vUv * vec2(aspect * 900.0, 900.0);
          float n = fract(sin(dot(gp + gtime * 71.3, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
          c += n * grain * (0.35 + 0.65 * (1.0 - smoothstep(0.25, 0.85, max(max(c.r, c.g), c.b))));
        }
        // the bars are bars: nothing grades them, nothing lights them, nothing shows through them
        if (bar > 0.0 && (vUv.y < bar || vUv.y > 1.0 - bar)) c = vec3(0.0);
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

  // the default drift for a shot: deterministic from its id, about 3% of the camera's distance to its subject, mostly
  // sideways with a little rise, so the frame breathes without the subject walking out of it
  const driftHash = (str) => { let h = 2166136261; for (let i = 0; i < String(str).length; i++) { h ^= String(str).charCodeAt(i); h = Math.imul(h, 16777619); } return ((h >>> 0) % 1000) / 1000; };
  function defaultDrift(sh, pos, look) {
    const d = Math.max(0.5, pos.distanceTo(look));
    const h = driftHash(sh.id), h2 = driftHash(sh.id + ':v');
    const mag = d * 0.030;
    const side = h < 0.5 ? -1 : 1;
    return [side * mag * (0.55 + h * 0.5), (h2 - 0.5) * mag * 0.5, (h2 - 0.2) * mag * 0.35];
  }
  function placeCamera(sh, t, f) {
    const c = sh.cam, dur = sh.end - sh.start, m = sh.move || {};
    const pos = new THREE.Vector3(...c.pos), look = new THREE.Vector3(...c.look);
    // a move is a duration and a shape: push in, pull out, pan, drift, whip, each with its own ease. The ease decides
    // where the motion accelerates and where it settles, which is most of what makes a move feel shot rather than slid.
    const easeOf = (u, kind) => kind === 'in' ? u * u : kind === 'out' ? 1 - (1 - u) * (1 - u) : u * u * (3 - 2 * u);
    const u0 = Math.max(0, Math.min(1, t / dur)), ue = easeOf(u0, m.ease || 'inOut');
    if (m.pan) { const u = ue - 0.5; for (const k of [0, 1, 2]) { pos.setComponent(k, pos.getComponent(k) + m.pan[k] * u); look.setComponent(k, look.getComponent(k) + m.pan[k] * u); } }
    if (m.drift) { const u = ue; for (const k of [0, 1, 2]) { pos.setComponent(k, pos.getComponent(k) + m.drift[k] * u); look.setComponent(k, look.getComponent(k) + m.drift[k] * 0.35 * u); } }
    if (m.whip) { const u = easeOf(u0, m.ease || 'in'); for (const k of [0, 1, 2]) { pos.setComponent(k, pos.getComponent(k) + m.whip[k] * u); look.setComponent(k, look.getComponent(k) + m.whip[k] * u); } }
    // A DRIFT IS THE DEFAULT, NOT A REQUEST. The reference drifts about 5 px a frame in most shots; a shot that sits
    // perfectly still reads as a photograph dropped into a moving film. Every shot that declares no move of its own gets
    // a small one, in a direction fixed by its own id so the render is deterministic, scaled to the camera's distance to
    // its subject. A shot that really wants to be locked says so: locked: true.
    const LOCKED = sh.locked === true || m.locked === true;
    if (!LOCKED && !m.pan && !m.drift && !m.whip && !m.push && !m.pull) {
      const D = defaultDrift(sh, pos, look);
      for (const k of [0, 1, 2]) { pos.setComponent(k, pos.getComponent(k) + D[k] * ue); look.setComponent(k, look.getComponent(k) + D[k] * 0.4 * ue); }
    }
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
    // push in and pull out are the same move with opposite signs, both eased: a linear zoom reads as a machine
    camera.zoom = m.push ? Math.pow(1 + m.push, m.ease ? easeOf(u0, m.ease) * dur : t) : 1;
    if (m.pull) camera.zoom = Math.pow(1 - m.pull, m.ease ? easeOf(u0, m.ease) * dur : t);
    camera.updateProjectionMatrix(); camera.updateMatrixWorld();
  }

  // ---- the framing repair, where the truth is. The brief solver fits a body from a model of the card; the
  // picture measures the card itself. A set that offsets or scales its cast makes the two disagree, and the
  // figure lands half out of frame with every check upstream still green. The repair slides the shot's camera
  // toward the body first, because a slide keeps the room's painted width, and only opens the lens when a slide
  // cannot do it: pulling back on a room whose backdrop is one window reveals its edge as a black wedge.
  {
    const fixed = [];
    for (const sh of TL.shots) {
      // a typing card draws its room behind the words, so it is refit like any other shot with a set
      if (!sh.cam || !sh.set) continue;
      const S = sets[sh.set]; if (!S || !S.cards) continue;
      const hide = new Set(sh.hide || []);
      // a set's own background crew (role 'bg') are scenery: the camera is refitted for the figures the shot is
      // about, not for the whole room's extras, or one walk-on at the edge drags the lens back across the room
      const figs = Object.entries(S.cards).filter(([cid, c]) => !hide.has(cid) && c.mesh
        && c.role !== 'bg' && c.role !== 'set');
      if (!figs.length) continue;
      const measure = () => {
        // worst room to the nearest edge, plus the NDC offset of the figure that has the least of it
        let worst = 1, cx = 0, cy = 0, d = 0, id = null;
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
          const m = Math.min(Math.min(...xs) + 1, 1 - Math.max(...xs), Math.min(...ys) + 1, 1 - Math.max(...ys));
          if (m < worst) {
            worst = m; id = cid;
            cx = (Math.min(...xs) + Math.max(...xs)) / 2; cy = (Math.min(...ys) + Math.max(...ys)) / 2;
            const p = new THREE.Vector3(); c.group.getWorldPosition(p);
            d = p.distanceTo(camera.position);
          }
        }
        return { worst, cx, cy, d, id };
      };
      const sample = () => {
        let worst = 1, best = null;
        for (const u of [0, 0.5, 1]) {
          placeCamera(sh, (sh.end - sh.start) * u, Math.round(sh.f0 + (sh.f1 - sh.f0) * u));
          const r = measure();
          if (r.worst < worst) { worst = r.worst; best = r; }
        }
        return { ...(best || {}), worst };
      };
      const right = new THREE.Vector3(), up = new THREE.Vector3(), fwd = new THREE.Vector3();
      let steps = 0, opened = 0;
      // phase one: give the lens room, a little back and a little wider each step, until every body is whole
      for (; steps < 18; steps++) {
        const r = sample();
        if (r.worst >= 0.055) break;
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
        const sx = r.cx * r.d * tanY * aspect * 0.5;
        const move = right.clone().multiplyScalar(sx);
        const tryPos = [c.pos[0] + move.x, c.pos[1], c.pos[2] + move.z];
        const tryLook = [c.look[0] + move.x, c.look[1], c.look[2] + move.z];
        const keep = [c.pos, c.look];
        c.pos = tryPos; c.look = tryLook;
        if (sample().worst < 0.055) { c.pos = keep[0]; c.look = keep[1]; break; }
        steps++;
      }
      if (steps) fixed.push(`${sh.id} ${steps} step(s)${opened ? `, fov +${opened * 2}` : ''}`);
    }
    if (fixed.length) console.log(`[framing] refit ${fixed.length} shot camera(s): ${fixed.join(', ')}`);
  }

  function renderFrame(f) {
    f = Math.max(0, Math.min(TL.total - 1, f));
    // THE PROJECT'S FRAME RATE, NOT THE ENGINE'S. util.js exports FPS = 30 as a fallback, but the shot list is built at
    // P.fps, so dividing the frame number by 30 in a 24 fps film runs every action, lip shape and blink 25% slow and
    // leaves the last frames of each shot short of its own end time. Everything that turns a frame into a second reads
    // the project's rate.
    const FPSP = P.fps || FPS;
    const T = f / FPSP, sh = shotAt(f), t = T - sh.start;
    ov.clearRect(0, 0, 1920, 1080);
    if (sh.type === 'card' && !sh.set) { OV.typingCard(ov, sh.segs, T, { size: sh.size }); return { shot: sh.id }; }
    // the head boxes of everything standing in this shot, in overlay space, so a card over the picture can clear them
    const headBoxes = () => {
      const S0 = sets[sh.set]; if (!S0) return [];
      const cards = S0.figures && S0.figures.length ? S0.figures : Object.values(S0.cards || {});
      const out = [];
      for (const c of cards) {
        if (!c || !c.group || !c.group.visible) continue;
        try {
          const p = new THREE.Vector3(); c.group.getWorldPosition(p); p.y += (c.headY ?? 1.0);
          const n = p.clone().project(camera);
          if (n.z > 1) continue;
          const r = Math.max(24, c.headPixels(camera, 1080) * 1.6);
          const x = (n.x * 0.5 + 0.5) * 1920, y = (-n.y * 0.5 + 0.5) * 1080;
          out.push([x - r, y - r * 1.25, x + r, y + r * 1.1]);
        } catch (e) { /* a card without a head box cannot be avoided */ }
      }
      return out;
    };
    if (sh.type === 'chapter') { OV.chapterCard(ov, sh.text, sh.size); return { shot: sh.id }; }
    const S = sets[sh.set];
    placeCamera(sh, t, f);
    if (S.setFg) S.setFg(sh.fg || []);
    // SPEED. "step": 2 animates on twos (a held drawing every second frame), 3 on threes. The camera stays smooth
    // and the animation steps, which is how hand-drawn film moves; 1 is every frame.
    const stepN = Math.max(1, Math.round(P.step || 1));
    const tAnim = stepN > 1 ? Math.floor((t * (P.fps || 24)) / stepN) * stepN / (P.fps || 24) : t;
    // the line whose words are being said in this frame; the mouth is looked up by it
    const liveLine = LINES.find((L) => T >= L.start - 0.02 && T <= L.end + 0.02);
    S.update({ T, t: tAnim, frame: f, visemes: VIS, line: liveLine ? liveLine.id : null, shot: sh, cue: sh.cue || {}, camera });
    const tq = Math.floor(T * 15) / 15;
    // A DECLARED FACING IS APPLIED EVERY FRAME. This line used to be c.face(camera) for every card, which overwrote
    // whatever the description asked for and is why no figure in the film could look at anything but the lens.
    const resolveFacing = (name) => {
      const w = new THREE.Vector3();
      for (const f of (S.figures || [])) if (f.figName === name && f.group) return f.group.getWorldPosition(w);
      const g = S.named && S.named[name];
      if (g) return g.getWorldPosition(w);
      return null;
    };
    const faceAll = () => {
      for (const f of (S.figures || [])) if (f.faceTo) f.faceTo(camera, resolveFacing);
      for (const [, c] of Object.entries(S.cards || {})) if (c.faceTo) c.faceTo(camera, resolveFacing); else c.face(camera);
    };
    faceAll();
    for (const [name, c] of Object.entries(S.cards)) {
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
      if (C.blink) st.blink = !speaking(name, T) && (Math.floor(T * FPSP + (C.blink.offset || 0)) % 79) < 3 && Pz.eyes !== 'happy';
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
    // a shot is dark if the shot says so OR the scene description behind it says so: a night room is a night room
    // whatever the shot list calls it
    const setDesc = (P.sets?.[sh.set] || {}).desc || {};
    const shotDark = sh.dark === true || String(sh.mood || '').toLowerCase() === 'night' ||
                     setDesc.dark === true || String(setDesc.mood || '').toLowerCase() === 'night' ||
                     (setDesc.grade && setDesc.grade.night === true);
    // A described scene renders through the same grade in both paths, or the still you approve is not the film you
    // get: the film's old v5 defaults (sat 1.35, con 1.08, gam 1.12) were tuned for the template look, so a
    // description set starts from the still path's own defaults and the description's grade overrides them.
    const descDefaults = setDesc && Object.keys(setDesc).length
      ? { sat: 1.0, warm: 0.0, gam: 1.05, con: 1.1 } : {};
    const SG = { ...descDefaults, ...(setDesc.grade || {}), ...(sh.grade || {}) };
    const lb = sh.letterbox ?? LB;
    grade.uniforms.bar.value = lb; setOvTransform(lb);
    grade.uniforms.grain.value = P.grain === false ? 0 : (SG.grain ?? P.grain ?? 0.05);
    grade.uniforms.gtime.value = f * 0.37;
    // a shot that declares night or a dark interior is graded for it: no lift, no black floor, a closer vignette and a
    // harder S. Everything else keeps the band, and framegate still fails an undeclared dark frame.
    grade.uniforms.warm.value = SG.warm ?? G.warm;
    grade.uniforms.lift.value = SG.lift ?? (shotDark ? 0.0 : G.lift);
    grade.uniforms.scurve.value = SG.scurve ?? (shotDark ? 0.50 : G.scurve);
    grade.uniforms.sat.value = (SG.sat ?? G.sat) * (close ? G.satClose / G.sat : 1);
    grade.uniforms.vig.value = SG.vig ?? (shotDark ? Math.max(0.46, close ? G.vigClose : G.vig) : (close ? G.vigClose : G.vig));
    grade.uniforms.gam.value = SG.gam ?? G.gam ?? 1.12; grade.uniforms.con.value = SG.con ?? G.con ?? 1.08;
    grade.uniforms.flrMin.value = SG.flrMin ?? (shotDark ? 0.0 : (G.flrMin ?? 0.0));
    if (SG.flrTint) grade.uniforms.flrTint.value.set(SG.flrTint[0], SG.flrTint[1], SG.flrTint[2]);
    composer.render();
    // ---- overlay
    if (sh.type === 'card') {
      ov.save(); ov.fillStyle = 'rgba(6,8,12,0.34)'; ov.fillRect(0, 0, W, H); ov.restore();
      OV.typingCard(ov, sh.segs, T, { size: sh.size, backdrop: false, avoid: headBoxes() });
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
    for (const [cid, card] of Object.entries(cards)) {
      const g = card.group; if (!g || !g.visible) continue;
      if (card.role === 'bg' || card.role === 'set') continue;   // scenery, not a figure the shot is about
      const p = new THREE.Vector3(); g.getWorldPosition(p);
      const h = (g.userData && g.userData.worldH) || (card.mesh?.geometry?.parameters?.height) || 1.6;
      const parts = { head: 0.93, chest: 0.70, hips: 0.50, knees: 0.28 };
      const seen = {};
      for (const [name, u] of Object.entries(parts)) {
        const target = new THREE.Vector3(p.x, h * u, p.z);
        const dir = target.clone().sub(camera.position); const dist = dir.length(); dir.normalize();
        ray.set(camera.position, dir); ray.far = dist - 0.02; ray.near = 0;
        const hits = ray.intersectObjects(furniture.map((x) => x.o), false).filter((q) => q.distance < dist - 0.02);
        seen[name] = hits.length === 0;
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
        else if (below > 0.10) cut = 'feet';
      }
      const bb = _b3(g).expandByScalar(-0.03);
      const figVol = Math.max(1e-6, (bb.max.x - bb.min.x) * (bb.max.y - bb.min.y) * (bb.max.z - bb.min.z));
      // a body can share a sliver of space with a desk it stands at; it is inside furniture when the middle of the
      // body is inside a box, or when a box takes most of the body's own volume
      const centre = new THREE.Vector3(p.x, h * 0.5, p.z);
      const centreInside = furniture.some((x) => x.b.containsPoint(centre));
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
      figures.push({ id: cid, worldH: +h.toFixed(2), visible: seen, cut,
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
    return { frame: f, shot: sh.id, set: sh.set || null, figures, signs };
  };
  // A DECLARED YAW PAST THE ANGLE A CARD STOPS READING AS A BODY IS AN ERROR. A name is a request and is clamped; a
  // number is a statement of intent, so it is refused with the angle, the limit and the shot's camera.
  {
    const LIMIT = 55, bad = [];
    for (const sh of TL.shots) {
      if (!sh.set || !sh.cam) continue;
      const desc = P.sets?.[sh.set]?.desc || {};
      for (const f of desc.figures || []) {
        if (typeof f.facing !== 'number' || !Array.isArray(f.at)) continue;
        const bearing = Math.atan2(sh.cam.pos[0] - f.at[0], sh.cam.pos[2] - f.at[2]);
        let d = f.facing - bearing;
        while (d > Math.PI) d -= Math.PI * 2;
        while (d < -Math.PI) d += Math.PI * 2;
        const deg = Math.abs(d) * 180 / Math.PI;
        if (deg > LIMIT) bad.push(`shot "${sh.id}", set "${sh.set}", figure "${f.id}": facing ${(f.facing * 180 / Math.PI).toFixed(0)} deg is ${deg.toFixed(0)} deg off the lens; a card stops reading as a body past ${LIMIT} deg and is a vertical sliver at 90.`
              + ` Two ways out, either is fine: (1) billboard the card - remove "facing", or set facing: "camera", and the figure faces the lens;`
              + ` (2) turn less - use a value within +-${LIMIT} deg of the lens for this camera, or name another figure or a named item, which clamps the turn to ${LIMIT} deg and writes the clamp to out/facing-report.txt.`);
      }
    }
    if (bad.length) throw new Error('a declared yaw is past the readable angle:\n  ' + bad.join('\n  '));
  }
  // A DECLARED FACING THAT RESOLVES TO NOTHING IS AN ERROR. "facing": "mara" is a promise that a figure called mara is in
  // the set; a name that matches nothing used to be accepted and the figure stared down the lens instead, which is the
  // same silent no-op that hid this field for the whole film. A facing that IS the camera is fine and says so.
  {
    const bad = [];
    for (const [setName, S] of Object.entries(P.sets || {})) {
      const desc = S.desc || {};
      const figs = desc.figures || [];
      const ids = figs.map((f) => f.id).filter(Boolean);
      const named = (desc.items || []).filter((i) => i.name).map((i) => i.name);
      for (const f of figs) {
        const sp = f.facing;
        if (sp === undefined || sp === null || sp === 'camera' || typeof sp === 'number') continue;
        if (ids.includes(sp) || named.includes(sp)) continue;
        bad.push(`set "${setName}", figure "${f.id}": facing "${sp}" is neither a figure in the set (${ids.join(', ') || 'none'}) nor a named item (${named.join(', ') || 'none'}) - the figure would look down the lens`);
      }
    }
    if (bad.length) throw new Error('a declared facing resolves to nothing:\n  ' + bad.join('\n  '));
  }
  // AN ACTION THAT CANNOT REACH WHAT IT ACTS ON IS AN ERROR, NOT A FALLBACK. The arm is drawn on the figure's own
  // 1024x1536 card, so the hand can only touch something within half a card width of the figure's centre - about
  // 0.55 m for a 1.65 m figure, which is a person's reach. An object staged further away used to be resolved to a
  // made-up point near the body and rendered: the box landed on his cheek, behind the table or below the frame, and
  // every log said PASS. This walks every set before the first frame is drawn and reports the distance in metres.
  {
    const bad = [];
    for (const [setName, S] of Object.entries(P.sets || {})) {
      const desc = S.desc || {};
      const items = (desc.items || []).filter((i) => i.name);
      const named = new Map(items.map((i) => [i.name, i]));
      for (const f of desc.figures || []) {
        const acts = f.actions || (f.action ? [f.action] : []);
        for (const a of acts) {
          if (!a || !a.object || Array.isArray(a.at)) continue;   // an explicit "at" is the author's own card number
          if (!named.has(a.object)) {
            bad.push(`set "${setName}", figure "${f.id}": action "${a.do || a.kind}" acts on "${a.object}", which the set does not declare as a named item (it has: ${[...named.keys()].join(', ') || 'none'})`);
            continue;
          }
          const it = named.get(a.object);
          const p = it && it.at;
          if (!Array.isArray(p) || !Array.isArray(f.at)) continue;
          // measured to the NEAR EDGE, the same way staging measures it: a two-metre board is reachable by its edge at a
          // distance its centre never satisfies, and a gate that measures the centre refuses what the staging accepts
          const halfW = Math.max(0.02, Math.max(it.w || 0, it.d || 0) * 0.5);
          const d = Math.max(0, Math.hypot(p[0] - f.at[0], p[2] - f.at[2]) - halfW);
          const reach = (f.h || 1.65) * (1024 / 1536) * 0.5;
          if (d > reach) bad.push(it.fixed
            ? `set "${setName}", figure "${f.id}": action "${a.do || a.kind}" on "${a.object}" is ${d.toFixed(2)} m away and the arm reaches ${reach.toFixed(2)} m. "${a.object}" is marked "fixed": true, so the engine did not move it - this is a conflict between the place the author fixed and the reach of the figure. Move it, clear the flag so it can be staged, or give the action an "at" if the hand is meant to miss.`
            : `set "${setName}", figure "${f.id}": action "${a.do || a.kind}" on "${a.object}" is ${d.toFixed(2)} m away and the arm reaches ${reach.toFixed(2)} m (half a card width for a ${(f.h || 1.65).toFixed(2)} m figure). Stage the object within reach, or give the action an "at" if it is meant to miss.`);
        }
      }
    }
    if (bad.length) throw new Error('an action cannot reach what it acts on:\n  ' + bad.join('\n  '));
  }
  // A SHOT WHOSE CAMERA NEVER MOVES IS A STILL. The reference drifts in most shots, so a locked frame has to be a
  // decision rather than the accidental default it was: four of eight shots in the film measured zero drift. Every shot
  // gets a drift unless it declares a move of its own or says "locked": true.
  {
    const still = [], motion = [];
    for (const sh of TL.shots) {
      if (!sh.cam || !sh.set || sh.type) continue;
      placeCamera(sh, 0, sh.f0);
      const p0 = camera.position.clone(), z0 = camera.zoom;
      placeCamera(sh, Math.max(0, sh.end - sh.start - 1e-3), sh.f1);
      const p1 = camera.position.clone(), z1 = camera.zoom;
      const d = Math.max(0.5, p0.distanceTo(new THREE.Vector3(...sh.cam.look)));
      const travelPct = p0.distanceTo(p1) / d * 100, zoomPct = Math.abs(z1 - z0) * 100;
      const locked = sh.locked === true || !!(sh.move && sh.move.locked === true);
      motion.push({ id: sh.id, f0: sh.f0, f1: sh.f1, frames: sh.f1 - sh.f0 + 1,
        travelPct: +travelPct.toFixed(2), zoomPct: +zoomPct.toFixed(2), locked,
        cam: { pos: sh.cam.pos, look: sh.cam.look } });
      if (!locked && travelPct < 1.0 && zoomPct < 1.0) still.push(`shot ${sh.id}: camera travels ${travelPct.toFixed(2)}% of its distance to the subject, zoom changes ${zoomPct.toFixed(2)}%`);
    }
    // the camera half of the motion report: how far each shot's camera travels, and whether the shot declares itself
    // locked. tools/motion_report.mjs measures the picture half from the rendered frames and merges the two, so the
    // table is printed for every film instead of being measured by hand.
    window.__shotMotion = motion;
    if (still.length) throw new Error('shots whose camera never moves:\n  ' + still.join('\n  ')
      + '\n  A shot gets a small drift by default; this one declares a move of its own that does not move the camera. If it is meant to be locked, say so: "locked": true on the shot.');
  }
  // A FLAT MOUTH MUST BE AN ERROR, NOT A DEFAULT. A figure with talks:true and no viseme track for the line it is
  // speaking draws a closed mouth in every frame, which in a render log is indistinguishable from a figure that is not
  // speaking. This walks every shot before the first frame is drawn and refuses the project instead.
  //
  // A LINE THAT CROSSES A CUT IS NORMAL, and this gate used to reject it. The narration runs continuously over the
  // picture and the cut lands mid-sentence - in a film cut to 2.4-second shots against 150 words, every line crosses at
  // least one cut. So the test is overlap, not containment: a shot plays the part of the line that falls inside it, the
  // mouth follows that part, and the frames are clamped to the shot. Containment is reported as a warning line, because
  // it is useful to see at a glance which lines sit inside a shot and which run across one.
  {
    const bad = [], warn = [];
    const ids = (VIS && Object.keys(VIS)) || [];
    const fps = P.fps || 24;
    for (const sh of TL.shots) {
      if (!sh.set || !sh.cam) continue;
      const figs = (P.sets?.[sh.set]?.desc?.figures) || [];
      const live = LINES.filter((L) => L.end > sh.start && L.start < sh.end);
      for (const L of live) {
        const inside = L.start >= sh.start - 1e-3 && L.end <= sh.end + 1e-3;
        if (!inside) warn.push(`shot ${sh.id} (${sh.start.toFixed(2)}-${sh.end.toFixed(2)}s): line "${L.id}" crosses a cut (line ${L.start.toFixed(2)}-${L.end.toFixed(2)}s); the mouth follows the part inside this shot`);
      }
      for (const f of figs) {
        if (!f.talks) continue;
        // a figure mouths its own name unless it declares mouths: "someone else", so a figure can carry the narration
        // without being renamed
        const mouthName = f.mouths || f.id;
        const mine = live.filter((L) => !L.speaker || L.speaker === mouthName);
        if (!mine.length) {
          const over = live.map((L) => `${L.id || '?'}${L.speaker ? ` spoken by "${L.speaker}"` : ''}`).join(', ');
          bad.push(`shot ${sh.id} (${sh.start.toFixed(2)}-${sh.end.toFixed(2)}s): figure "${f.id}"${f.mouths ? ` (which mouths "${f.mouths}")` : ''} has talks:true but no line of the voice track overlaps the shot`
            + ` (lines overlapping this shot: ${over || 'none'})`
            + ` - either mark the figure talks:false in this set, give it a line that overlaps the shot, or set "mouths" to the speaker it should carry.`);
          continue;
        }
        for (const L of mine) {
          const track = VIS?.[L.id] || VIS?.[f.id];
          if (!track) {
            bad.push(`shot ${sh.id}: figure "${f.id}" speaks over line "${L.id}" but visemes.json has no track for that line`
              + ` (visemes.json has: ${ids.join(', ') || 'nothing'})`);
            continue;
          }
          // the track has to cover the stretch of the line this shot actually plays, or the mouth is flat for part of it
          const want0 = Math.round(Math.max(L.start, sh.start) * fps), want1 = Math.round(Math.min(L.end, sh.end) * fps);
          const have0 = track.f0 || 0, have1 = have0 + Math.max(0, (track.shapes?.length || 0) - 1);
          if (want0 < have0 - 1 || want1 > have1 + 1) {
            bad.push(`shot ${sh.id}: the viseme track for line "${L.id}" covers frames ${have0}-${have1}, but this shot plays that line over frames ${want0}-${want1}`
              + ` - the mouth would be flat for ${Math.max(0, have0 - want0)} frames at the start and ${Math.max(0, want1 - have1)} at the end.`
              + ` Generate the track for the whole line, not for one shot.`);
          }
        }
      }
    }
    if (warn.length) console.warn('[lip sync] ' + warn.join('\n  '));
    if (bad.length) throw new Error('lip sync would be silent:\n  ' + bad.join('\n  '));
  }
  window.renderFrame = renderFrame;
  window.__total = TL.total;
  window.__shots = TL.shots.map((s) => ({ id: s.id, start: s.start, end: s.end, f0: s.f0, f1: s.f1, type: s.type || 'pic', set: s.set || null, move: s.move || null }));
  if (!NOPRE) for (const sh of TL.shots) if (!sh.type) renderFrame(sh.f0);
  window.__ready = true;
}
