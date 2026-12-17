// Screen-space BRUSH INK for a described scene: a normal + depth pre-pass, then every depth break (silhouettes,
// overlaps) and crease (normal change) gets a line whose width breathes like a loaded brush. This is style, not scene:
// the same pass draws any description, which is why it lives in the style layer rather than in a scene file.
import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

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
      inkFar: { value: 20 }, seed: { value: 0 }, strength: { value: 0.92 } };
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
