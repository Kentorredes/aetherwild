import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { createWorldObjects } from './worldObjects.js';
import { heightAt } from '../engine/terrain.js';

// Golden chest seeds from the pre-overhaul world (commit ffb4d53). Chest placement, yaw and shard
// rewards are design data: prop-density changes must never move them or alter rewards.
const EXPECTED = [
  ['chest_heartfield_0', 6.8334783027101365, 33.227346652142536, 2.6789724835799413, 3, false],
  ['chest_heartfield_1', 18.018238855414513, -15.979799579648283, 6.237755338587614, 2, true],
  ['chest_heartfield_2', -36.918199055606, -8.403838969279125, 1.4324013228646213, 2, false],
  ['chest_mirrormere_0', -85.0866283407432, 71.96305856811576, 3.9647238439878443, 3, false],
  ['chest_mirrormere_1', -90.42084373554607, 70.65512762563665, 2.762016789702909, 3, true],
  ['chest_mirrormere_2', -68.38185158153252, 52.52531440577403, 5.213647384289216, 2, false],
  ['chest_frostspine_0', -36.12538653139173, -65.17075471513749, 0.5651844027246847, 2, false],
  ['chest_frostspine_1', 16.825380488702365, -124.66774314452525, 0.4487573037429704, 3, true],
  ['chest_frostspine_2', -16.263377043361572, -81.4929736438024, 2.850530307229056, 4, false],
  ['chest_cindercrag_0', 61.28765688807229, 112.84108000556567, 1.8488929706592243, 4, false],
  ['chest_cindercrag_1', 113.34617259630735, 84.25560969006399, 4.826234998871184, 3, true],
  ['chest_cindercrag_2', 117.90690473968948, 83.0915038106082, 4.830122283809348, 3, false],
  ['chest_stormreach_0', 60.470317829971115, -47.98946046482402, 2.4107130275311146, 4, false],
  ['chest_stormreach_1', 135.35158861021188, -0.1314679764340667, 4.019123863018422, 3, true],
  ['chest_stormreach_2', 69.4680311613721, -62.026758981954, 0.27095668931370454, 3, false],
  ['chest_ruinhollow_0', 8.04908219578282, 143.35739571444725, 4.199535875457182, 2, false],
  ['chest_ruinhollow_1', 12.156430431764939, 154.41565605326517, 3.7403953102268366, 3, true],
  ['chest_ruinhollow_2', -5.6849437967247205, 123.18505687689616, 3.4307786246491103, 2, false],
];

function makeWorld(colliders = []) {
  const state = { beacons: {}, chests: {}, motes: {}, party: [], shards: 0, stats: {}, activeIndex: 0 };
  const ctx = {
    scene: new THREE.Scene(),
    props: { colliders },
    fx: { glowTex: new THREE.Texture() },
    store: { get: () => state, emit() {} },
    now: 0,
    player: null,
  };
  return { world: createWorldObjects(ctx), ctx };
}

describe('worldObjects chest data', () => {
  it('keeps the 18 chest positions, yaw, rewards and ornate flags from the design baseline', () => {
    const { world } = makeWorld();
    expect(world.chests).toHaveLength(EXPECTED.length);
    for (let i = 0; i < EXPECTED.length; i++) {
      const [id, x, z, yaw, shards, ornate] = EXPECTED[i];
      const c = world.chests[i];
      expect(c.id).toBe(id);
      expect(c.x).toBe(x);
      expect(c.z).toBe(z);
      expect(c.yaw).toBe(yaw);
      expect(c.shards).toBe(shards);
      expect(c.ornate).toBe(ornate);
      expect(c.y).toBe(heightAt(x, z));
      expect(c.scale).toBe(ornate ? 1.15 : 1);
    }
  });

  it('registers one collider per chest and does not depend on prop colliders', () => {
    const { world: a, ctx: ctxA } = makeWorld();
    const crowd = Array.from({ length: 400 }, (_, i) => ({ x: (i % 20) * 9 - 90, z: Math.floor(i / 20) * 9 - 90, r: 2 }));
    const { world: b } = makeWorld(crowd);
    expect(a.chests.map((c) => [c.id, c.x, c.z, c.yaw, c.shards])).toEqual(b.chests.map((c) => [c.id, c.x, c.z, c.yaw, c.shards]));
    const chestColliders = ctxA.props.colliders.filter((c) => c.r === 0.85);
    expect(chestColliders).toHaveLength(EXPECTED.length);
    for (let i = 0; i < EXPECTED.length; i++) {
      expect(chestColliders[i].x).toBe(EXPECTED[i][1]);
      expect(chestColliders[i].z).toBe(EXPECTED[i][2]);
    }
  });
});
