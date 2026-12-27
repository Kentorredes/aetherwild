import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { SPECIES, SPECIES_IDS } from '../data/species.js';
import { buildCreatureModel, disposeCreatureModel, LIT_MATS } from './creatureModel.js';

const STATES = ['idle', 'run', 'attack', 'cast', 'hit', 'faint'];
const LIT_FOR = {
  beast: 'fur', fox: 'fur', jack: 'fur',
  sprite: 'scale', puffin: 'scale', moth: 'scale', colossus: 'scale',
  golem: 'rock',
};

const meshesOf = (model) => {
  const out = [];
  model.group.traverse((o) => { if (o.isMesh) out.push(o); });
  return out;
};
const trisOf = (geo) => (geo.index ? geo.index.count : geo.attributes.position.count) / 3;

describe('creature models', () => {
  it('build every species smooth, textured and within the triangle floor', () => {
    for (const id of SPECIES_IDS) {
      const sp = SPECIES[id];
      const model = buildCreatureModel(id);
      expect(model.group.name).toBe(`creature:${id}`);
      expect(model.height).toBeCloseTo(1.9 * sp.model.scale, 6);

      const meshes = meshesOf(model);
      expect(meshes.length).toBeGreaterThan(3);
      let tris = 0;
      const litMats = new Set();
      let glossyEyes = 0;
      for (const m of meshes) {
        expect(m.material.flatShading).not.toBe(true);
        tris += trisOf(m.geometry);
        if (m.material.userData?.awLit) litMats.add(m.material);
        if (m.material.userData?.awGloss) glossyEyes++;
      }
      // Floor is well below the real per-species counts but catches a fallback to low-poly primitives.
      expect(tris, `${id} triangles`).toBeGreaterThanOrEqual(3000);

      // One shared lit material per creature (at most 2 distinct lit materials).
      expect(litMats.size).toBeLessThanOrEqual(2);
      expect(Array.from(litMats)).toEqual([LIT_MATS[LIT_FOR[sp.model.archetype]]]);
      expect(model.lit).toBe(LIT_FOR[sp.model.archetype]);

      // Static merging yields at most 2 lit meshes under any rigid node (in practice 1).
      model.group.traverse((o) => {
        if (o.isMesh) return;
        const litChildren = o.children.filter((c) => c.isMesh && c.material.userData?.awLit).length;
        expect(litChildren, `${id} lit meshes under a node`).toBeLessThanOrEqual(2);
      });

      // Flesh-and-fur species have glossy dark eyes; the stone golems have glowing rune eyes.
      if (sp.model.archetype !== 'golem') expect(glossyEyes, `${id} glossy eyes`).toBeGreaterThanOrEqual(1);
      else expect(glossyEyes).toBe(0);

      disposeCreatureModel(model);
    }
  });

  it('animates every state with finite transforms for every species', () => {
    for (const id of SPECIES_IDS) {
      const model = buildCreatureModel(id);
      for (const state of STATES) {
        for (const t of [0, 0.37, 1.91]) {
          const move = state === 'run' ? 1 : 0.35;
          model.setState(state, move);
          model.animate(t, { state, move, speed: 1.4, lean: 0.08, pitch: 0.05, land: state === 'hit' ? 0.8 : 0 });
          model.group.updateMatrixWorld(true);
          for (const m of meshesOf(model)) {
            expect(m.matrixWorld.elements.every(Number.isFinite), `${id} ${state} matrix`).toBe(true);
            const p = m.geometry.attributes.position;
            expect(Number.isFinite(p.getX(0) + p.getY(0) + p.getZ(0))).toBe(true);
          }
        }
      }
      // Recovering from every state back to idle leaves a finite, upright pose.
      model.animate(2.5, { state: 'idle', move: 0, pitch: 0, lean: 0, land: 0 });
      model.group.updateMatrixWorld(true);
      expect(Math.abs(model.root.rotation.x)).toBe(0);
      expect(Math.abs(model.root.rotation.z)).toBe(0);
      disposeCreatureModel(model);
    }
  });

  it('disposes from its parent and rebuilds with shared geometry intact', () => {
    const scene = new THREE.Scene();
    const first = buildCreatureModel('cindercub');
    scene.add(first.group);
    const trisFirst = meshesOf(first).reduce((n, m) => n + trisOf(m.geometry), 0);
    expect(first.group.parent).toBe(scene);

    // A second live model shares cached geometry without interfering with the first.
    const second = buildCreatureModel('cindercub');
    first.animate(0.5, { state: 'run', move: 1 });
    second.animate(0.5, { state: 'idle', move: 0 });
    second.group.updateMatrixWorld(true);
    expect(meshesOf(second).reduce((n, m) => n + trisOf(m.geometry), 0)).toBe(trisFirst);

    disposeCreatureModel(first);
    expect(first.group.parent).toBe(null);
    expect(second.group.parent).toBe(null);
    second.animate(0.9, { state: 'attack', move: 0 });
    second.group.updateMatrixWorld(true);
    expect(second.root.matrixWorld.elements.every(Number.isFinite)).toBe(true);

    const third = buildCreatureModel('cindercub');
    expect(meshesOf(third).reduce((n, m) => n + trisOf(m.geometry), 0)).toBe(trisFirst);
    expect(Object.keys(LIT_MATS).sort()).toEqual(['fur', 'rock', 'scale']);
    disposeCreatureModel(second);
    disposeCreatureModel(third);
  });
});
