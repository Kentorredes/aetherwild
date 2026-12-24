// Session state: one plain object, one tiny event emitter, explicit mode graph.
import { REGIONS, REGION_BY_ID } from '../data/regions.js';

export const ALL_MODES = ['title', 'starterSelect', 'playing', 'partyMenu', 'pause', 'travel', 'revive'];

const TRANSITIONS = {
  title: ['starterSelect'],
  starterSelect: ['title', 'playing'],
  playing: ['partyMenu', 'pause', 'travel', 'revive'],
  partyMenu: ['playing'],
  pause: ['playing', 'title'],
  travel: ['playing'],
  revive: ['playing'],
};

export const PARTY_MAX = 3;

export function createInitialState() {
  const beacons = {};
  for (const r of REGIONS) beacons[r.id] = r.id === 'heartfield';
  return {
    mode: 'title',
    region: 'heartfield',
    regionSeen: {},
    party: [],
    stable: [],
    activeIndex: 0,
    shards: 0,
    beacons,
    chests: {},
    motes: {},
    stats: { captures: 0, reactions: 0, chests: 0 },
    flags: { journeyStarted: false },
    respawn: { ...REGION_BY_ID.heartfield.beacon },
    _emit: null,
  };
}

export function createStore(initial) {
  let state = initial;
  const listeners = new Map();
  const emit = (event, payload) => {
    const set = listeners.get(event);
    if (!set) return;
    for (const fn of [...set]) fn(payload);
  };
  return {
    get: () => state,
    set(patch) {
      const prevMode = state.mode;
      state = Object.assign(state, patch);
      emit('change', state);
      if (patch.mode && patch.mode !== prevMode) emit('modeChanged', { mode: patch.mode, prev: prevMode });
    },
    on(event, fn) {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event).add(fn);
      return () => listeners.get(event)?.delete(fn);
    },
    emit,
  };
}

export function setMode(store, mode) {
  const cur = store.get().mode;
  if (cur === mode) return false;
  if (!TRANSITIONS[cur]?.includes(mode)) return false;
  store.set({ mode });
  return true;
}

export function setActiveIndex(state, index) {
  if (!Number.isInteger(index) || index < 0 || index >= state.party.length) return false;
  if (index === state.activeIndex) return false;
  const c = state.party[index];
  if (!c || !c.alive) return false;
  state.activeIndex = index;
  state._emit?.('partyChanged', state);
  return true;
}

/** Captured creatures join the party while there is room, then the stable. */
export function addCapturedCreature(state, creature) {
  if (state.party.length < PARTY_MAX) {
    state.party.push(creature);
    state._emit?.('partyChanged', state);
    return 'party';
  }
  state.stable.push(creature);
  state._emit?.('partyChanged', state);
  return 'stable';
}

export function healParty(state) {
  for (const c of state.party) {
    if (c.alive) c.hp = c.maxHp;
  }
}

export function reviveParty(state) {
  for (const c of state.party) {
    c.alive = true;
    c.hp = c.maxHp;
    c.energy = 0;
    c.shield = null;
  }
  state._emit?.('partyChanged', state);
}
