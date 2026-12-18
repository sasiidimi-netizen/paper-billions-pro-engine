// Draws ONE described scene to a still. No shot list, no set lookup, no project: the page reads /scene.json (the
// description) and /palette.json (the harvested style tokens) and draws what the description says, with the style
// layer's own passes - toon materials, brush ink, the grade, the light rig.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { InkPass, INK_WIDTH } from './ink.js';
import { buildScene, makeResolver } from './scene.js';
import * as OV from './overlay.js';

const Q = new URLSearchParams(location.search);
const W = parseInt(Q.get('w') || '1920', 10), H = parseInt(Q.get('h') || '1080', 10);

async function main() {
  const [desc, palette] = await Promise.all([
    fetch('/scene.json').then((r) => { if (!r.ok) throw new Error('cannot load /scene.json'); return r.json(); }),
    fetch('/palette.json').then((r) => { if (!r.ok) throw new Error('cannot load /palette.json'); return r.json(); }),
  ]);
  for (const f of ['80px Hand', '80px Lucky']) await document.fonts.load(f);
  const renderer = new THREE.WebGLRenderer({ antialias: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(1); renderer.setSize(W, H);
  // shadows: the key light casts, so a form has a place on the floor instead of a place near it
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = true;
  renderer.toneMapping = THREE.NoToneMapping; renderer.outputColorSpace = THREE.SRGBColorSpace;
  document.getElementById('gl').appendChild(renderer.domElement);
  const ovc = document.getElementById('ov');
  ovc.width = W; ovc.height = H; ovc.style.width = W + 'px'; ovc.style.height = H + 'px';
  document.getElementById('gl').style.width = W + 'px'; document.getElementById('gl').style.height = H + 'px';
  document.body.style.width = W + 'px'; document.body.style.height = H + 'px';
  const ov = ovc.getContext('2d');
  // letterbox: 0.128 per side is 2.39:1 inside a 16:9 still. The overlay is mapped into the content box so any text
  // is composed inside the picture, and framegate measures the content box only.
  const LB = desc.letterbox ?? 0.128;
  ov.setTransform(W / 1920, 0, 0, (H * (1 - 2 * LB)) / 1080, 0, H * LB);
  const C = makeResolver(palette, desc.palette && desc.palette.shift);
  const css = (ref) => '#' + C(ref, 'overlay text').toString(16).padStart(6, '0');

  const { scene, camera, meta } = buildScene(desc, { palette, w: W, h: H, fonts: { sign: 'Lucky' } });
  const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, samples: 0 }));
  composer.addPass(new RenderPass(scene, camera));
  const ink = new InkPass(scene, camera, W, H);
  ink.uniforms.inkFar.value = desc.ink_far ?? 20;
  // one weight in output pixels, 3-4 px at a 300 px figure the way the reference draws it, scaled with the frame
  // the same constant the film path uses: two copies of this default is how the line came to be 4 px in one path and
  // 6 in the other, and how the grade's lift came to be 0 in one and 0.02 in the other.
  ink.uniforms.width.value = desc.ink_width ?? INK_WIDTH;
  ink.uniforms.strength.value = desc.ink_strength ?? 1.0;
  // the still carries the same lens as the film: bloom so a practical glows the way it will in the film, and grain so
  // an approved still is the picture the film actually delivers. Without this the film read four points lighter than
  // the still it was approved from.
  const BL = desc.bloom === false ? null : (desc.bloom || [0.32, 0.4, 0.88]);
  if (BL) composer.addPass(new UnrealBloomPass(new THREE.Vector2(W, H), BL[0], BL[1], BL[2]));
  composer.addPass(new OutputPass());
  // A shot may declare that it is night, or a dark interior, and then it is graded for darkness instead of being
  // lifted into the band: lift and flrMin go to zero, the vignette closes in, the S-curve gets harder. The band in
  // framegate still applies to every frame that has NOT declared it, so this is an exemption a description asks for
  // out loud, not a way to sneak a dark frame past the gate.
  const dark = desc.dark === true || String(desc.mood || '').toLowerCase() === 'night' ||
               (desc.grade && desc.grade.night === true);
  // lift 0 for EVERY shot, not just the ones that declare night: the film path (main.js) has been at 0 since e4ca7a3 and
  // the still path was still adding 0.02 to every ordinary shot, which is a floor of 5/255 - the same number the ink
  // gate uses as its pass mark. A still must be the film it was approved from.
  const G = { lift: 0.0, warm: 0.0, sat: 1.0, gam: 1.05, con: 1.1,
              vig: dark ? 0.46 : 0.34, scurve: dark ? 0.50 : 0.35, flrMin: dark ? 0.0 : 0.02,
              ...(desc.grade || {}) };
  const grade = new ShaderPass({
    uniforms: { tDiffuse: { value: null }, lift: { value: G.lift }, warm: { value: G.warm }, sat: { value: G.sat }, gam: { value: G.gam },
                con: { value: G.con }, vig: { value: G.vig }, flrMin: { value: G.flrMin }, scurve: { value: G.scurve }, bar: { value: LB },
                grain: { value: desc.grain === false ? 0 : (desc.grain ?? 0.05) }, gtime: { value: 11.0 },
                flrTint: { value: new THREE.Vector3(0.012, 0.013, 0.018) }, aspect: { value: W / H } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `uniform sampler2D tDiffuse; uniform float lift, warm, sat, vig, aspect, gam, con, flrMin, scurve, bar, grain, gtime; uniform vec3 flrTint; varying vec2 vUv;
      vec3 shoulder(vec3 x){ float k = 0.8; vec3 s = k + (1.0 - k) * 0.78 * (1.0 - exp(-(x - k) / ((1.0 - k) * 0.78))); return mix(x, s, step(k, x)); }
      // a filmic S: the toe and the shoulder steepen together, so the blacks go to black and the lit side keeps its
      // separation. Applied before the lift, which is why a dark frame can hold a true black at all.
      vec3 scurveOf(vec3 x, float k){ vec3 s = x * x * (3.0 - 2.0 * x); return mix(x, s, k); }
      void main(){ vec3 c = texture2D(tDiffuse, vUv).rgb;
        c = shoulder(c); c = pow(max(c, 0.0), vec3(gam));
        c = clamp((c - 0.5) * con + 0.5, 0.0, 1.0);
        c = scurveOf(clamp(c, 0.0, 1.0), scurve);
        float l = dot(c, vec3(0.299, 0.587, 0.114)); c = mix(vec3(l), c, sat);
        c.r *= 1.0 + warm; c.b *= 1.0 - warm;
        vec2 p = (vUv - 0.5) * vec2(aspect, 1.0); float r = length(p) / 0.95; c *= 1.0 - vig * smoothstep(0.28, 1.05, r);
        c = lift + c * (1.0 - lift);
        float lm = max(max(c.r, c.g), c.b);
        if (lm < flrMin) c = (lm > 0.002) ? c * (flrMin / lm) : flrTint;
        if (grain > 0.0) {
          vec2 gp = vUv * vec2(aspect * 900.0, 900.0);
          float n = fract(sin(dot(gp + gtime * 71.3, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
          c += n * grain * (0.35 + 0.65 * (1.0 - smoothstep(0.25, 0.85, max(max(c.r, c.g), c.b))));
        }
        if (bar > 0.0 && (vUv.y < bar || vUv.y > 1.0 - bar)) c = vec3(0.0);
        gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0); }`,
  });
  composer.addPass(grade);
  // THE INK PASS RUNS LAST, AFTER THE BLOOM AND AFTER THE GRADE: composited under the bloom a lit shape's own glow washed
  // its outline away, and composited under the grade the grain and the toe lifted the line back to a dark grey.
  composer.addPass(ink);

  function renderStill() {
    composer.render();
    ov.clearRect(0, 0, 1920, 1080);
    for (const t of desc.text || []) {
      // A TAG'S FILL DEFAULTS TO WHITE IN BOTH PATHS. This read 'paper:0' here and '#ffffff' in main.js, so the same
      // caption came out a palette cream in a still and white in the film - two copies of one rule that drifted, the
      // fourth of those tonight. White is the film path's behaviour, so white is the rule.
      const fill = css(t.fill || '#ffffff');
      ov.save();
      if (t.tilt) { ov.translate(t.x, t.y); ov.rotate(t.tilt); ov.translate(-t.x, -t.y); }
      if (t.style === 'tag') OV.tag(ov, t.text, 1, t.x, t.y, t.size || 48, fill);
      else {
        // hand lettering: the film's brush alphabet, with a hand-drawn underline, because a font on a slab is not drawn
        const w = OV.brushWord(ov, t.text, t.x, t.y + (t.size || 48) * 0.8, t.size || 48, fill);
        if (t.underline) {
          const y = t.y + (t.size || 48) * 1.02, pad = (t.size || 48) * 0.12;
          ov.strokeStyle = fill; ov.lineCap = 'round';
          for (const [k, wd] of [[0, 0.075], [1, 0.04]]) {
            ov.lineWidth = (t.size || 48) * wd; ov.beginPath();
            for (let i = 0; i <= 24; i++) { const x = t.x - pad + (w - t.x + pad * 2) * i / 24; const yy = y + k * (t.size || 48) * 0.14 + Math.sin(i * 0.8 + k) * (t.size || 48) * 0.012; i ? ov.lineTo(x, yy) : ov.moveTo(x, yy); }
            ov.stroke();
          }
        }
      }
      ov.restore();
    }
    return true;
  }
  window.renderStill = renderStill;
  window.__meta = meta;
  window.__ready = true;
}
main().catch((e) => { window.__error = (e && e.stack) || String(e); console.error(window.__error); });
