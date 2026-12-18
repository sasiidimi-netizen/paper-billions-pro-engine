// Screen-space BRUSH INK for a described scene: a normal + depth pre-pass, then every depth break (silhouettes,
// overlaps) and crease (normal change) gets a line whose width breathes like a loaded brush. This is style, not scene:
// the same pass draws any description, which is why it lives in the style layer rather than in a scene file.
import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

// THE ONE LINE WEIGHT. The reference holds 2-3 px from a 70 px lamp base to a 230 px figure: constant in pixels and not
// scaling with the object, so there is no rule to write beyond a number. Our frames measured 4 px on a paper and 6 px on
// a figure, and the film path and the still path carried two different defaults for the same line (2.1 and 4.2), which
// is how they drifted apart on this the same way they did on the grade's lift. One constant, imported by both.
// THE WIDTH ALONE CANNOT SET THE LINE. The detector samples four directions at +-width px and takes the max, so the
// stroke is the union of four responses and it has a floor of its own: measured on one 480p frame, 5 px at width 2.8,
// 4 px at 0.9, 4 px at 0.5 and 3-4 px at 0.3. A 2x normal/depth target does NOT help - the edge occupies twice the
// texels at twice the resolution, and the measurement came back identical. So the next step is the detector's response
// itself, measured on a native 720p render, not this constant.
export const INK_WIDTH = 0.9;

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
    // THE LINE IS BINARY. A smoothstep left the edge of every stroke at partial coverage, so the darkest pixel in a
    // stroke was 0.98 of the way to ink and the measured line came out at 4.6/255 instead of the reference's 0.9-1.1:
    // the last 2% of a bright fill is 4 points of white. Inside the stroke it is now exactly the ink colour.
    e = step(0.45, e) * strength;
    gl_FragColor = vec4(mix(col.rgb, vec3(0.006, 0.005, 0.008), e), col.a);
  }`;

export class InkPass extends Pass {
  constructor(scene, camera, W, H) {
    super();
    this.scene = scene; this.camera = camera;
    this.rt = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType });
    this.rt.depthTexture = new THREE.DepthTexture(W, H); this.rt.depthTexture.type = THREE.UnsignedIntType;
    this.nm = { [THREE.FrontSide]: new THREE.MeshNormalMaterial({ side: THREE.FrontSide }),
                [THREE.BackSide]: new THREE.MeshNormalMaterial({ side: THREE.BackSide }),
                [THREE.DoubleSide]: new THREE.MeshNormalMaterial({ side: THREE.DoubleSide }) };
    this.uniforms = { tColor: { value: null }, tNormal: { value: this.rt.texture }, tDepth: { value: this.rt.depthTexture },
      res: { value: new THREE.Vector2(W, H) }, near: { value: 0.05 }, far: { value: 300 }, width: { value: 1.5 },
      inkFar: { value: 20 }, seed: { value: 0 }, strength: { value: 1.0 } };
    this.quad = new FullScreenQuad(new THREE.ShaderMaterial({ uniforms: this.uniforms,
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: INK_FRAG }));
  }
  render(renderer, writeBuffer, readBuffer) {
    const swaps = [], hidden = [];
    this.scene.traverse((o) => {
      if (!o.visible) return;
      if (o.isSprite || o.userData.hull || o.userData.noInk || (o.isMesh && o.material.transparent && !o.material.alphaTest)) { hidden.push(o); return; }
      if (!o.isMesh) return;
      // an alpha-tested mesh (a character card) is masked by its own texture: without this branch the pass draws the
      // card's QUAD, which puts a rectangle round every figure, and hiding the card instead lets the shelf edges behind
      // it be drawn across its face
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
