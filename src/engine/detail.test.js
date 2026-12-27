import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { injectSurfaceDetail } from './detail.js';

function fakeShader() {
  return {
    uniforms: {},
    vertexShader: `
      #include <common>
      void main() {
        vec3 objectNormal = vec3( 0.0, 1.0, 0.0 );
        vec3 transformed = vec3( 0.0 );
        #include <project_vertex>
      }`,
    fragmentShader: `
      #include <common>
      void main() {
        vec4 diffuseColor = vec4( 1.0 );
        float roughnessFactor = 0.8;
        vec3 normal = vec3( 0.0, 0.0, 1.0 );
        #include <color_fragment>
        #include <roughnessmap_fragment>
        #include <normal_fragment_maps>
      }`,
  };
}

function compile(material) {
  const shader = fakeShader();
  material.onBeforeCompile(shader);
  return shader;
}

describe('surface detail material engine', () => {
  it('throws on an unknown mode', () => {
    const mat = new THREE.MeshStandardMaterial();
    expect(() => injectSurfaceDetail(mat, 'lava')).toThrow(/unknown detail mode: lava/);
  });

  it('injects world and object-space varyings, a surface uniform and a normal update', () => {
    for (const mode of ['terrain', 'bark', 'leaf', 'rock', 'stone', 'wood', 'metal']) {
      const mat = new THREE.MeshStandardMaterial();
      injectSurfaceDetail(mat, mode);
      const shader = compile(mat);
      expect(shader.vertexShader).toContain('vAwWorld');
      expect(shader.vertexShader).toContain('vAwWorldNormal');
      expect(shader.vertexShader).not.toContain('vAwObjPos');
      expect(shader.uniforms.uAwSurf.value).toBeTruthy();
      expect(shader.fragmentShader).toContain('uAwSurf');
      expect(shader.fragmentShader).toContain('normal = normalize( ( viewMatrix * vec4( awNw, 0.0 ) ).xyz );');
      expect(shader.fragmentShader).toContain('roughnessFactor = clamp( roughnessFactor + awRough');
      expect(shader.fragmentShader).toContain('awNw = normalize( awN -');
      expect(shader.fragmentShader).toContain('awTriWeights');
      expect(mat.customProgramCacheKey()).toContain(`aw-surf-${mode}`);
    }
  });

  it('bakes scale, strength and tint options into the shader body', () => {
    const base = new THREE.MeshStandardMaterial();
    injectSurfaceDetail(base, 'rock');
    const tuned = new THREE.MeshStandardMaterial();
    injectSurfaceDetail(tuned, 'rock', { scale: 2, strength: 0.25, tint: 0 });
    const a = compile(base).fragmentShader;
    const b = compile(tuned).fragmentShader;
    expect(b).not.toBe(a);
    expect(b).toContain('1.5000'); // strength 0.25 * rock normal gain 6
    expect(b).toContain('0.0000'); // tint 0 bakes to zero
    // Options are baked into the shader body, so they must also split the program cache key.
    expect(tuned.customProgramCacheKey()).not.toBe(base.customProgramCacheKey());
    expect(tuned.customProgramCacheKey()).toContain('aw-surf-rock');
  });

  it('shares a program cache key between materials with the same mode and options', () => {
    const a = new THREE.MeshStandardMaterial();
    const b = new THREE.MeshStandardMaterial();
    injectSurfaceDetail(a, 'stone', { scale: 2 });
    injectSurfaceDetail(b, 'stone', { scale: 2, strength: 1, tint: 1 });
    expect(a.customProgramCacheKey()).toBe(b.customProgramCacheKey());
    const c = new THREE.MeshStandardMaterial();
    injectSurfaceDetail(c, 'stone', { scale: 3 });
    expect(c.customProgramCacheKey()).not.toBe(a.customProgramCacheKey());
  });

  it('composes with a pre-existing onBeforeCompile and cache key', () => {
    const mat = new THREE.MeshStandardMaterial();
    let ranPrev = false;
    mat.onBeforeCompile = (shader) => {
      ranPrev = true;
      shader.uniforms.uPrev = { value: 1 };
    };
    mat.customProgramCacheKey = () => 'prev-key';
    injectSurfaceDetail(mat, 'leaf');
    const shader = compile(mat);
    expect(ranPrev).toBe(true);
    expect(shader.uniforms.uPrev.value).toBe(1);
    expect(shader.uniforms.uAwSurf.value).toBeTruthy();
    expect(mat.customProgramCacheKey()).toBe('prev-key|aw-surf-leaf|s1|n1|t1');
  });

  it('terrain mode binds the layered surface sets and layer varyings', () => {
    const mat = new THREE.MeshStandardMaterial();
    injectSurfaceDetail(mat, 'terrain');
    const shader = compile(mat);
    for (const u of ['uAwSurf', 'uAwRock', 'uAwDirt', 'uAwSnow', 'uAwSand']) {
      expect(shader.uniforms[u].value).toBeTruthy();
    }
    expect(shader.vertexShader).toContain('aLayer');
    expect(shader.vertexShader).toContain('vAwWet');
    expect(shader.fragmentShader).toContain('vAwLayer');
    expect(shader.fragmentShader).toContain('awTexGrad');
  });

  it('aliases ruin to the stone mode', () => {
    const mat = new THREE.MeshStandardMaterial();
    injectSurfaceDetail(mat, 'ruin');
    expect(mat.customProgramCacheKey()).toContain('aw-surf-stone');
    const shader = compile(mat);
    expect(shader.fragmentShader).toContain('awMoss');
  });
});
