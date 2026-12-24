import { describe, test, expect } from 'vitest';
import { createInitialState, createStore, setMode, setActiveIndex, addCapturedCreature, reviveParty, healParty, ALL_MODES } from './state.js';
import { createCreature } from './creature.js';

describe('state store', () => {
  test('mode transitions accept only the documented graph', () => {
    const s = createStore(createInitialState());
    expect(ALL_MODES).toEqual(expect.arrayContaining(['title', 'starterSelect', 'playing', 'partyMenu', 'pause', 'travel', 'revive']));
    expect(s.get().mode).toBe('title');
    expect(setMode(s, 'playing')).toBe(false);
    expect(s.get().mode).toBe('title');
    expect(setMode(s, 'starterSelect')).toBe(true);
    expect(setMode(s, 'playing')).toBe(true);
    expect(setMode(s, 'pause')).toBe(true);
    expect(setMode(s, 'revive')).toBe(false);
    expect(setMode(s, 'partyMenu')).toBe(false);
    expect(setMode(s, 'playing')).toBe(true);
    expect(setMode(s, 'partyMenu')).toBe(true);
    expect(setMode(s, 'travel')).toBe(false);
    expect(setMode(s, 'playing')).toBe(true);
    expect(setMode(s, 'travel')).toBe(true);
    expect(setMode(s, 'revive')).toBe(false);
    expect(setMode(s, 'playing')).toBe(true);
    expect(setMode(s, 'revive')).toBe(true);
    expect(setMode(s, 'playing')).toBe(true);
    expect(setMode(s, 'pause')).toBe(true);
    expect(setMode(s, 'title')).toBe(true);
  });
  test('set emits change and modeChanged only when the mode changes', () => {
    const s = createStore(createInitialState());
    const seen = [];
    s.on('modeChanged', (p) => seen.push(p.mode));
    setMode(s, 'starterSelect');
    setMode(s, 'playing');
    s.set({ shards: 5 });
    expect(seen).toEqual(['starterSelect', 'playing']);
    expect(s.get().shards).toBe(5);
    const off = s.on('shardsChanged', () => seen.push('shards'));
    s.emit('shardsChanged', 5);
    off();
    s.emit('shardsChanged', 6);
    expect(seen.filter((x) => x === 'shards').length).toBe(1);
  });
  test('captures fill the party (max 3) then the stable', () => {
    const st = createInitialState();
    for (let i = 0; i < 5; i++) {
      expect(addCapturedCreature(st, createCreature('sparkit', 1))).toBe(i < 3 ? 'party' : 'stable');
    }
    expect(st.party.length).toBe(3);
    expect(st.stable.length).toBe(2);
  });
  test('setActiveIndex rejects bad, dead, and current slots', () => {
    const st = createInitialState();
    st.party = [createCreature('cindercub'), createCreature('mizzlet'), createCreature('breezle')];
    expect(setActiveIndex(st, 1)).toBe(true);
    expect(st.activeIndex).toBe(1);
    expect(setActiveIndex(st, 1)).toBe(false);
    expect(setActiveIndex(st, 5)).toBe(false);
    expect(setActiveIndex(st, -1)).toBe(false);
    st.party[2].alive = false;
    st.party[2].hp = 0;
    expect(setActiveIndex(st, 2)).toBe(false);
    st.party[0].alive = false;
    st.party[0].hp = 0;
    st.party[1].hp = 1;
    st.party[1].energy = 40;
    reviveParty(st);
    expect(st.party.every((c) => c.alive && c.hp === c.maxHp && c.energy === 0)).toBe(true);
    healParty(st);
    expect(st.party[1].hp).toBe(st.party[1].maxHp);
  });
  test('initial state carries the six regions beacon flags, with Heartfield awake', () => {
    const st = createInitialState();
    expect(Object.keys(st.beacons).sort()).toEqual(['cindercrag', 'frostspine', 'heartfield', 'mirrormere', 'ruinhollow', 'stormreach']);
    expect(st.beacons.heartfield).toBe(true);
    expect(Object.values(st.beacons).filter(Boolean).length).toBe(1);
    expect(st.shards).toBe(0);
    expect(st.stats).toEqual({ captures: 0, reactions: 0, chests: 0 });
  });
});
