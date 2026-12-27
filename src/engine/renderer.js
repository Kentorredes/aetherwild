import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { resolveTouchMode } from './touchMath.js';

export const MAX_DPR = 1.75;
/** Phones render fewer pixels (capped pixel ratio) and skip composer MSAA; shadows, bloom and grade stay. */
export const TOUCH_MAX_DPR = 1.25;

/** Final display-space grade: gentle contrast/saturation, soft split-tone, corner vignette and a
 *  static dither that removes 8-bit banding from the sky gradient. Runs after tone mapping. */
export const GradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uSaturation: { value: 1.10 },
    uContrast: { value: 1.05 },
    uVignette: { value: 0.42 },
  },
  vertexShader: /* glsl */`
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse;
    uniform float uSaturation;
    uniform float uContrast;
    uniform float uVignette;
    varying vec2 vUv;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main() {
      vec4 src = texture2D(tDiffuse, vUv);
      vec3 col = src.rgb;
      float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(l), col, uSaturation);
      col = (col - 0.5) * uContrast + 0.5;
      // Split-tone: a whisper of warmth in the highlights, coolness in the shadows.
      col += vec3(0.0224, 0.0112, -0.0128) * smoothstep(0.55, 1.0, l);
      col += vec3(-0.0096, 0.0, 0.0192) * (1.0 - smoothstep(0.0, 0.45, l));
      // Soft corner vignette (elliptical so it follows the 16:10 frame).
      vec2 q = (vUv - 0.5) * vec2(1.0, 0.82);
      float vig = smoothstep(0.86, 0.28, length(q) * 1.18);
      col *= mix(1.0, 0.78 + 0.22 * vig, uVignette);
      col += (hash(gl_FragCoord.xy) - 0.5) / 255.0;
      gl_FragColor = vec4(clamp(col, 0.0, 1.0), src.a);
    }`,
};

/** MSAA on the composer targets only when a real GPU is present; software rasterisers skip it. */
function hardwareSamples(renderer) {
  try {
    const gl = renderer.getContext();
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const name = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : '';
    return /swiftshader|llvmpipe|software/i.test(name) ? 0 : 4;
  } catch { return 0; }
}

export function createRenderer(canvas) {
  const touch = resolveTouchMode();
  const dprCap = touch ? TOUCH_MAX_DPR : MAX_DPR;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, dprCap));
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  // We reset manually once per frame so info.render covers the whole composer chain
  // (scene + shadow pass + bloom passes), which is what the debug perf hook reports.
  renderer.info.autoReset = false;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.1, 1200);
  camera.position.set(0, 14, 34);
  camera.lookAt(0, 6, 0);

  let composer = null;
  let bloom = null;
  let grade = null;
  try {
    composer = new EffectComposer(renderer);
    // Composer targets are not multisampled by default, so the canvas `antialias` flag alone
    // would leave edges jaggy once the composer is in the chain. Hardware GPU: 4x MSAA.
    // Phones skip composer MSAA (it is the biggest fill-rate cost on a mobile GPU).
    const samples = touch ? 0 : hardwareSamples(renderer);
    if (samples) {
      composer.renderTarget1.samples = samples;
      composer.renderTarget2.samples = samples;
    }
    composer.addPass(new RenderPass(scene, camera));
    bloom = new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), 0.42, 0.6, 0.82);
    composer.addPass(bloom);
    composer.addPass(new OutputPass());
    grade = new ShaderPass(GradeShader);
    composer.addPass(grade);
  } catch (err) {
    console.warn('[aetherwild] bloom unavailable, using plain rendering', err);
    composer = null;
    bloom = null;
    grade = null;
  }

  function resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, dprCap));
    renderer.setSize(w, h, false);
    camera.aspect = w / Math.max(1, h);
    camera.updateProjectionMatrix();
    composer?.setSize(w, h);
    bloom?.setSize(w, h);
  }
  window.addEventListener('resize', resize);

  function render(dt) {
    renderer.info.reset();
    if (composer) composer.render(dt);
    else renderer.render(scene, camera);
  }

  return { renderer, scene, camera, composer, bloom, grade, render, resize, quality: touch ? 'touch' : 'full' };
}
