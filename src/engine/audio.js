// Aetherwild — fully synthesized WebAudio: generative region music + table-driven SFX.
// Nothing is created until the first user gesture (unlock()); every call is a safe no-op
// before that, and all scheduling is wrapped so a missing/locked context can never throw.
import { REGION_BY_ID } from '../data/regions.js';

const MODES = {
  major: [0, 2, 4, 5, 7, 9, 11],
  lydian: [0, 2, 4, 6, 7, 9, 11],
  minor: [0, 2, 3, 5, 7, 8, 10],
  phrygian: [0, 1, 3, 5, 7, 8, 10],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  mixolydian: [0, 2, 4, 5, 7, 9, 10],
};

// Per-region musical personality: progression degrees, chord length in beats, pad timbre,
// pluck density, arp density, optional noise rumble / rhythmic pulse.
const PROFILES = {
  heartfield: { prog: [0, 5, 3, 4], beats: 4, atk: 1.8, rel: 2.4, cutoff: 1050, transpose: 0, saw: 0.7, pluckRate: 1.15, pluck: 'triangle', arp: 0, rumble: 0, pulse: 0, gain: 1.0 },
  mirrormere: { prog: [0, 3, 5, 4], beats: 4, atk: 1.6, rel: 2.4, cutoff: 1250, transpose: 0, saw: 0.55, pluckRate: 1.0, pluck: 'sine', arp: 0.9, rumble: 0, pulse: 0, gain: 0.95 },
  frostspine: { prog: [0, 4, 5, 3], beats: 4, atk: 1.5, rel: 2.7, cutoff: 1750, transpose: 12, saw: 0.4, pluckRate: 1.6, pluck: 'bell', arp: 0.45, rumble: 0, pulse: 0, gain: 0.82 },
  cindercrag: { prog: [0, 1, 0, 6], beats: 4, atk: 1.4, rel: 2.2, cutoff: 520, transpose: -12, saw: 1.0, pluckRate: 0.9, pluck: 'triangle', arp: 0, rumble: 0.32, pulse: 0, gain: 1.08 },
  stormreach: { prog: [0, 6, 5, 6], beats: 3, atk: 1.1, rel: 2.0, cutoff: 1150, transpose: 0, saw: 0.9, pluckRate: 1.6, pluck: 'square', arp: 0.6, rumble: 0.08, pulse: 0.6, gain: 0.84 },
  ruinhollow: { prog: [0, 5, 2, 6], beats: 6, atk: 2.5, rel: 3.2, cutoff: 780, transpose: -12, saw: 0.5, pluckRate: 0.8, pluck: 'sine', arp: 0, rumble: 0.14, pulse: 0, gain: 1.0 },
};

const PENTA = [0, 1, 2, 4, 5];
const hz = (midi) => 440 * Math.pow(2, (midi - 69) / 12);

function hashStr(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

export function createAudio() {
  let ac = null;
  let master = null, musicBus = null, sfxBus = null, noiseBuf = null;
  let layer = null;
  let regionId = 'heartfield';
  let muted = false;
  let wobblePhase = 0;
  let motePhase = 0;

  // ---------------------------------------------------------------------
  // Low-level synth helpers (all take absolute AudioContext time t)
  // ---------------------------------------------------------------------
  function envGain(t, dur, peak, attack = 0.005) {
    const g = ac.createGain();
    const p = Math.max(0.0002, peak);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(p, t + Math.min(attack, dur * 0.9));
    g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(dur, attack + 0.02));
    return g;
  }

  function tone(t, o) {
    const { type = 'sine', f0, f1 = f0, dur = 0.2, gain = 0.2, attack = 0.006, bus = sfxBus, detune = 0, freqScale = 1 } = o;
    const osc = ac.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, f0), t);
    if (f1 !== f0) osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur * freqScale);
    if (detune) osc.detune.setValueAtTime(detune, t);
    const g = envGain(t, dur, gain, attack);
    osc.connect(g); g.connect(bus);
    osc.start(t); osc.stop(t + dur + 0.08);
    return osc;
  }

  function noise(t, o) {
    const { dur = 0.2, gain = 0.15, attack = 0.004, type = 'bandpass', f0 = 1000, f1 = f0, q = 1, bus = sfxBus } = o;
    const src = ac.createBufferSource();
    src.buffer = noiseBuf; src.loop = true;
    const filt = ac.createBiquadFilter();
    filt.type = type; filt.Q.setValueAtTime(q, t);
    filt.frequency.setValueAtTime(Math.max(30, f0), t);
    if (f1 !== f0) filt.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
    const g = envGain(t, dur, gain, attack);
    src.connect(filt); filt.connect(g); g.connect(bus);
    src.start(t, Math.random() * 1.2); src.stop(t + dur + 0.08);
  }

  // A soft multi-partial "music box" pluck used for both plucks and arps.
  function pluck(t, midi, dur, gain, kind, bus) {
    const f = hz(midi);
    if (kind === 'bell') {
      tone(t, { type: 'sine', f0: f, dur, gain, attack: 0.004, bus });
      tone(t, { type: 'sine', f0: f * 2.01, dur: dur * 0.55, gain: gain * 0.34, attack: 0.003, bus });
      tone(t, { type: 'sine', f0: f * 3.03, dur: dur * 0.3, gain: gain * 0.14, attack: 0.003, bus });
    } else if (kind === 'square') {
      tone(t, { type: 'triangle', f0: f, dur, gain, attack: 0.004, bus });
      tone(t, { type: 'square', f0: f, dur: dur * 0.6, gain: gain * 0.22, attack: 0.004, bus });
    } else if (kind === 'sine') {
      tone(t, { type: 'sine', f0: f, dur, gain, attack: 0.006, bus });
      tone(t, { type: 'triangle', f0: f * 2, dur: dur * 0.45, gain: gain * 0.2, attack: 0.004, bus });
    } else {
      tone(t, { type: 'triangle', f0: f, dur, gain, attack: 0.004, bus });
      tone(t, { type: 'sine', f0: f * 2, dur: dur * 0.5, gain: gain * 0.24, attack: 0.003, bus });
    }
  }

  // =====================================================================
  // SFX recipes — (t, pitch, volume, opts)
  // =====================================================================
  const SFX = {
    attack(t, p, v, o) {
      const k = p * (o.heavy ? 0.78 : 1);
      noise(t, { dur: 0.16, gain: 0.2 * v, type: 'bandpass', f0: 650 * k, f1: 2300 * k, q: 1.4, attack: 0.02 });
      if (o.ranged) tone(t, { type: 'triangle', f0: 900 * p, f1: 380 * p, dur: 0.16, gain: 0.11 * v });
      if (o.heavy) tone(t, { type: 'sine', f0: 130, f1: 50, dur: 0.22, gain: 0.32 * v });
    },
    hit(t, p, v, o) {
      const k = p * (o.low ? 0.72 : 1) * (o.reaction ? 0.9 : 1);
      tone(t, { type: 'sine', f0: 170 * k, f1: 52 * k, dur: 0.13, gain: 0.42 * v });
      noise(t, { dur: 0.05, gain: 0.15 * v, type: 'highpass', f0: 1800 * k, q: 0.7 });
    },
    skill(t, p, v, o) {
      const k = p * (o.low ? 0.55 : 1);
      tone(t, { type: 'sawtooth', f0: 240 * k, f1: 760 * k, dur: 0.3, gain: 0.12 * v, attack: 0.02 });
      tone(t, { type: 'triangle', f0: 480 * k, f1: 1500 * k, dur: 0.26, gain: 0.1 * v, attack: 0.01 });
      noise(t, { dur: 0.28, gain: 0.1 * v, type: 'bandpass', f0: 900 * k, f1: 3200 * k, q: 0.9, attack: 0.03 });
    },
    burst(t, p, v) {
      tone(t, { type: 'sawtooth', f0: 70 * p, f1: 300 * p, dur: 0.5, gain: 0.2 * v, attack: 0.03 });
      tone(t, { type: 'sine', f0: 110 * p, f1: 40 * p, dur: 0.7, gain: 0.36 * v });
      noise(t, { dur: 0.65, gain: 0.2 * v, type: 'bandpass', f0: 380 * p, f1: 3600 * p, q: 0.8, attack: 0.06 });
      for (const [m, d] of [[74, 0.9], [81, 0.8], [86, 0.7]]) {
        tone(t + 0.04, { type: 'triangle', f0: hz(m) * p, dur: d, gain: 0.08 * v, attack: 0.02 });
      }
    },
    reaction(t, p, v, o) {
      const id = o.id || 'generic';
      const boom = (f0, f1, dur, g) => {
        tone(t, { type: 'sine', f0: f0 * p, f1: f1 * p, dur, gain: g * v });
        noise(t, { dur: dur * 0.7, gain: g * 0.5 * v, type: 'lowpass', f0: 900, f1: 140, q: 0.8 });
      };
      switch (id) {
        case 'scald':
          boom(110, 42, 0.42, 0.4);
          noise(t, { dur: 0.55, gain: 0.19 * v, type: 'bandpass', f0: 2600, f1: 900, q: 1.1, attack: 0.03 });
          break;
        case 'shatter':
          boom(160, 50, 0.3, 0.32);
          for (let i = 0; i < 5; i++) tone(t + i * 0.028, { type: 'triangle', f0: (2200 + i * 430) * p, f1: (1500 + i * 210) * p, dur: 0.22, gain: 0.09 * v });
          noise(t, { dur: 0.2, gain: 0.15 * v, type: 'highpass', f0: 3800, q: 0.7 });
          break;
        case 'bind':
          tone(t, { type: 'sine', f0: 1150 * p, f1: 320 * p, dur: 0.5, gain: 0.2 * v, attack: 0.02 });
          for (let i = 0; i < 4; i++) tone(t + i * 0.05, { type: 'sine', f0: (2600 - i * 280) * p, dur: 0.18, gain: 0.065 * v });
          break;
        case 'arc':
          tone(t, { type: 'sawtooth', f0: 190 * p, f1: 70 * p, dur: 0.26, gain: 0.22 * v, attack: 0.004 });
          for (let i = 0; i < 3; i++) noise(t + i * 0.045, { dur: 0.05, gain: 0.18 * v, type: 'highpass', f0: 2600 + i * 700, q: 0.9 });
          tone(t + 0.04, { type: 'square', f0: 1400 * p, f1: 420 * p, dur: 0.16, gain: 0.06 * v });
          break;
        case 'blast':
          boom(88, 30, 0.6, 0.52);
          noise(t, { dur: 0.4, gain: 0.28 * v, type: 'lowpass', f0: 1800, f1: 160, q: 0.9, attack: 0.008 });
          break;
        case 'fracture':
          noise(t, { dur: 0.12, gain: 0.28 * v, type: 'highpass', f0: 2200, q: 0.7 });
          tone(t, { type: 'triangle', f0: 1900 * p, f1: 1150 * p, dur: 0.3, gain: 0.15 * v });
          boom(120, 46, 0.28, 0.28);
          break;
        case 'spread':
          noise(t, { dur: 0.36, gain: 0.19 * v, type: 'bandpass', f0: 700 * p, f1: 2400 * p, q: 1.6, attack: 0.05 });
          noise(t + 0.08, { dur: 0.34, gain: 0.15 * v, type: 'bandpass', f0: 2200 * p, f1: 800 * p, q: 1.6, attack: 0.04 });
          tone(t, { type: 'sine', f0: 330 * p, f1: 660 * p, dur: 0.3, gain: 0.11 * v });
          break;
        case 'crystal':
          for (const [m, g, d] of [[1720, 0.15, 0.9], [2280, 0.09, 0.7], [2580, 0.055, 0.5]]) tone(t, { type: 'sine', f0: m * p, dur: d, gain: g * v, attack: 0.003 });
          boom(110, 60, 0.25, 0.24);
          break;
        default:
          boom(100, 36, 0.45, 0.44);
      }
    },
    freeze(t, p, v) {
      tone(t, { type: 'sine', f0: 1500 * p, f1: 520 * p, dur: 0.34, gain: 0.17 * v, attack: 0.01 });
      noise(t, { dur: 0.26, gain: 0.12 * v, type: 'highpass', f0: 3200, q: 0.7 });
      tone(t + 0.05, { type: 'triangle', f0: 2400 * p, f1: 1800 * p, dur: 0.2, gain: 0.06 * v });
    },
    shield(t, p, v) {
      tone(t, { type: 'sine', f0: 240 * p, f1: 370 * p, dur: 0.32, gain: 0.2 * v, attack: 0.06 });
      tone(t, { type: 'triangle', f0: 120 * p, f1: 180 * p, dur: 0.36, gain: 0.12 * v, attack: 0.05 });
      noise(t, { dur: 0.4, gain: 0.1 * v, type: 'bandpass', f0: 500 * p, f1: 1500 * p, q: 1.2, attack: 0.1 });
    },
    heal(t, p, v) {
      [72, 76, 79, 84].forEach((m, i) => {
        const tt = t + i * 0.08;
        tone(tt, { type: 'sine', f0: hz(m) * p, dur: 0.36, gain: 0.11 * v, attack: 0.01 });
        tone(tt, { type: 'triangle', f0: hz(m + 12) * p, dur: 0.2, gain: 0.035 * v, attack: 0.01 });
      });
    },
    jump(t, p, v) {
      tone(t, { type: 'sine', f0: 260 * p, f1: 540 * p, dur: 0.15, gain: 0.16 * v });
      tone(t, { type: 'triangle', f0: 520 * p, f1: 1080 * p, dur: 0.1, gain: 0.04 * v });
    },
    land(t, p, v, o) {
      const k = (o.soft ? 0.15 : 0.3) * v;
      tone(t, { type: 'sine', f0: 120 * p, f1: 48 * p, dur: 0.14, gain: k });
      noise(t, { dur: 0.08, gain: k * 0.35, type: 'lowpass', f0: 420 * p, q: 0.7 });
    },
    dodge(t, p, v) {
      noise(t, { dur: 0.2, gain: 0.16 * v, type: 'bandpass', f0: 1400 * p, f1: 500 * p, q: 1.1, attack: 0.015 });
      tone(t, { type: 'sine', f0: 420 * p, f1: 760 * p, dur: 0.12, gain: 0.07 * v });
    },
    glideOpen(t, p, v) {
      noise(t, { dur: 0.38, gain: 0.15 * v, type: 'bandpass', f0: 420 * p, f1: 1300 * p, q: 0.9, attack: 0.09 });
      tone(t, { type: 'triangle', f0: 520 * p, f1: 780 * p, dur: 0.22, gain: 0.055 * v, attack: 0.02 });
    },
    glideClose(t, p, v) {
      noise(t, { dur: 0.3, gain: 0.12 * v, type: 'bandpass', f0: 1300 * p, f1: 380 * p, q: 0.9, attack: 0.03 });
      tone(t, { type: 'triangle', f0: 780 * p, f1: 480 * p, dur: 0.2, gain: 0.045 * v, attack: 0.02 });
    },
    step(t, p, v, o) {
      const g = (o.soft ? 0.035 : o.sprint ? 0.09 : 0.055) * v;
      noise(t, { dur: 0.055, gain: g, type: 'bandpass', f0: 820 * p * (o.sprint ? 1.15 : 1), f1: 420 * p, q: 1.3 });
      tone(t, { type: 'sine', f0: 95 * p, f1: 60 * p, dur: 0.05, gain: g * 1.1 });
    },
    hurt(t, p, v) {
      tone(t, { type: 'sawtooth', f0: 230 * p, f1: 105 * p, dur: 0.2, gain: 0.17 * v, attack: 0.004 });
      tone(t, { type: 'sine', f0: 95 * p, f1: 50 * p, dur: 0.18, gain: 0.26 * v });
      noise(t, { dur: 0.14, gain: 0.12 * v, type: 'bandpass', f0: 900 * p, f1: 300 * p, q: 0.9 });
    },
    faint(t, p, v) {
      tone(t, { type: 'triangle', f0: 540 * p, f1: 130 * p, dur: 0.65, gain: 0.2 * v, attack: 0.02, freqScale: 1 });
      tone(t, { type: 'sine', f0: 270 * p, f1: 65 * p, dur: 0.7, gain: 0.16 * v });
      noise(t, { dur: 0.5, gain: 0.05 * v, type: 'bandpass', f0: 700, f1: 220, q: 0.8, attack: 0.05 });
    },
    swap(t, p, v) {
      tone(t, { type: 'sine', f0: 520 * p, f1: 780 * p, dur: 0.1, gain: 0.13 * v });
      tone(t + 0.08, { type: 'sine', f0: 780 * p, f1: 1170 * p, dur: 0.13, gain: 0.13 * v });
      noise(t + 0.04, { dur: 0.16, gain: 0.045 * v, type: 'highpass', f0: 2600, q: 0.7 });
    },
    orbThrow(t, p, v) {
      noise(t, { dur: 0.24, gain: 0.13 * v, type: 'bandpass', f0: 500 * p, f1: 1900 * p, q: 1.5, attack: 0.04 });
      tone(t, { type: 'triangle', f0: 320 * p, f1: 720 * p, dur: 0.22, gain: 0.09 * v, attack: 0.02 });
    },
    orbWobble(t, p, v) {
      wobblePhase = (wobblePhase + 1) % 2;
      const k = p * (wobblePhase ? 1.12 : 0.92);
      tone(t, { type: 'sine', f0: 420 * k, f1: 330 * k, dur: 0.15, gain: 0.14 * v });
      tone(t + 0.11, { type: 'sine', f0: 330 * k, f1: 420 * k, dur: 0.14, gain: 0.1 * v });
      noise(t, { dur: 0.16, gain: 0.03 * v, type: 'bandpass', f0: 1400 * k, q: 2 });
    },
    capture(t, p, v) {
      [72, 76, 79, 84, 88].forEach((m, i) => {
        const tt = t + i * 0.075;
        tone(tt, { type: 'triangle', f0: hz(m) * p, dur: 0.42, gain: 0.12 * v, attack: 0.004 });
        tone(tt, { type: 'sine', f0: hz(m + 12) * p, dur: 0.26, gain: 0.045 * v, attack: 0.004 });
      });
      [72, 79, 84].forEach((m) => tone(t + 0.38, { type: 'sine', f0: hz(m) * p, dur: 0.9, gain: 0.07 * v, attack: 0.02 }));
      noise(t + 0.3, { dur: 0.7, gain: 0.035 * v, type: 'highpass', f0: 4200, q: 0.7, attack: 0.1 });
    },
    orbFail(t, p, v) {
      tone(t, { type: 'square', f0: 300 * p, f1: 170 * p, dur: 0.3, gain: 0.09 * v });
      tone(t, { type: 'sine', f0: 170 * p, f1: 68 * p, dur: 0.3, gain: 0.3 * v });
      noise(t, { dur: 0.2, gain: 0.12 * v, type: 'lowpass', f0: 320 * p, q: 0.7 });
    },
    chest(t, p, v) {
      [76, 81, 88].forEach((m, i) => {
        const tt = t + i * 0.07;
        tone(tt, { type: 'triangle', f0: hz(m) * p, dur: 0.8, gain: 0.12 * v, attack: 0.004 });
        tone(tt, { type: 'sine', f0: hz(m) * 2 * p, dur: 0.45, gain: 0.04 * v, attack: 0.004 });
      });
      tone(t, { type: 'sine', f0: 95 * p, f1: 55 * p, dur: 0.18, gain: 0.2 * v });
      noise(t + 0.05, { dur: 0.5, gain: 0.035 * v, type: 'highpass', f0: 3600, q: 0.7, attack: 0.08 });
    },
    mote(t, p, v) {
      motePhase = (motePhase + 1) % 3;
      const k = p * [0.94, 1, 1.07][motePhase];
      tone(t, { type: 'sine', f0: 1040 * k, f1: 1560 * k, dur: 0.11, gain: 0.1 * v });
      tone(t + 0.05, { type: 'sine', f0: 1560 * k, dur: 0.1, gain: 0.07 * v });
      noise(t, { dur: 0.14, gain: 0.025 * v, type: 'highpass', f0: 4200, q: 0.7 });
    },
    beacon(t, p, v, o) {
      const g = v * (o.soft ? 0.55 : 1);
      [62, 69, 74, 78].forEach((m, i) => {
        tone(t, { type: 'sine', f0: hz(m) * p, dur: 2.0, gain: 0.055 * g, attack: 0.55 });
        tone(t + i * 0.05, { type: 'triangle', f0: hz(m + 12) * p, dur: 1.5, gain: 0.035 * g, attack: 0.5 });
      });
      tone(t, { type: 'sine', f0: 65 * p, f1: 130 * p, dur: 0.9, gain: 0.14 * g, attack: 0.35, freqScale: 0.6 });
      noise(t, { dur: 1.0, gain: 0.08 * g, type: 'bandpass', f0: 400 * p, f1: 2400 * p, q: 0.9, attack: 0.4 });
    },
    levelUp(t, p, v) {
      [72, 76, 79, 84].forEach((m, i) => {
        const tt = t + i * 0.085;
        tone(tt, { type: 'triangle', f0: hz(m) * p, dur: 0.36, gain: 0.12 * v, attack: 0.004 });
        tone(tt, { type: 'sine', f0: hz(m + 12) * p, dur: 0.24, gain: 0.045 * v, attack: 0.004 });
      });
      [72, 76, 79, 84].forEach((m) => tone(t + 0.36, { type: 'sine', f0: hz(m) * p, dur: 0.9, gain: 0.06 * v, attack: 0.02 }));
      noise(t + 0.32, { dur: 0.6, gain: 0.03 * v, type: 'highpass', f0: 4200, q: 0.7, attack: 0.1 });
    },
    uiHover(t, p, v) {
      tone(t, { type: 'sine', f0: 780 * p, f1: 900 * p, dur: 0.05, gain: 0.05 * v, attack: 0.004 });
    },
    uiClick(t, p, v) {
      tone(t, { type: 'sine', f0: 520 * p, f1: 700 * p, dur: 0.07, gain: 0.12 * v, attack: 0.003 });
      noise(t, { dur: 0.03, gain: 0.05 * v, type: 'highpass', f0: 2400, q: 0.7 });
    },
    banner(t, p, v) {
      [67, 74].forEach((m, i) => {
        const tt = t + i * 0.12;
        tone(tt, { type: 'sine', f0: hz(m) * p, dur: 1.1, gain: 0.095 * v, attack: 0.01 });
        tone(tt, { type: 'triangle', f0: hz(m + 12) * p, dur: 0.7, gain: 0.03 * v, attack: 0.01 });
      });
      noise(t, { dur: 0.5, gain: 0.028 * v, type: 'bandpass', f0: 1200 * p, f1: 2000 * p, q: 0.8, attack: 0.12 });
    },
  };

  // =====================================================================
  // Music layer (one per region, crossfaded on region change)
  // =====================================================================
  let seedCounter = 0;
  function makeRng(seed) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function createLayer(id) {
    const reg = REGION_BY_ID[id] || REGION_BY_ID.heartfield;
    const p = PROFILES[id] || PROFILES.heartfield;
    const scale = MODES[reg.music?.mode] || MODES.major;
    const beat = 60 / (reg.music?.tempo || 84);
    const chordDur = beat * p.beats;
    const gain = ac.createGain();
    gain.gain.value = 0.0001;
    gain.connect(musicBus);
    const filter = ac.createBiquadFilter();
    filter.type = 'lowpass'; filter.frequency.value = p.cutoff; filter.Q.value = 0.7;
    filter.connect(gain);

    let rumbleSrc = null;
    if (p.rumble > 0) {
      rumbleSrc = ac.createBufferSource();
      rumbleSrc.buffer = noiseBuf; rumbleSrc.loop = true; rumbleSrc.playbackRate.value = 0.5;
      const rf = ac.createBiquadFilter(); rf.type = 'lowpass'; rf.frequency.value = 140; rf.Q.value = 0.6;
      const rg = ac.createGain(); rg.gain.value = p.rumble * 0.55;
      rumbleSrc.connect(rf); rf.connect(rg); rg.connect(gain);
      rumbleSrc.start(ac.currentTime + 0.1, Math.random());
    }

    return {
      id, p, scale, root: reg.music?.root ?? 62, beat, chordDur,
      gain, filter, rng: makeRng(hashStr(id) + (seedCounter++) * 7919),
      chordIndex: 0, lastDeg: 0, tones: [],
      nextChordAt: ac.currentTime + 0.12, nextPluckAt: ac.currentTime + 1.1,
      alive: true,
    };
  }

  const scaleNote = (L, degree) => {
    const oct = Math.floor(degree / 7);
    const idx = ((degree % 7) + 7) % 7;
    return L.root + L.p.transpose + oct * 12 + L.scale[idx];
  };

  function scheduleChord(L, when) {
    const { p, beat, chordDur } = L;
    const deg = p.prog[L.chordIndex % p.prog.length];
    L.lastDeg = deg;
    const tones = [0, 2, 4].map((o) => scaleNote(L, deg + o));
    L.tones = tones;
    const atk = p.atk, rel = p.rel;
    const cg = ac.createGain();
    cg.gain.setValueAtTime(0.0001, when);
    cg.gain.linearRampToValueAtTime(1, when + Math.min(atk, chordDur * 0.8));
    cg.gain.setValueAtTime(1, when + chordDur);
    cg.gain.exponentialRampToValueAtTime(0.0001, when + chordDur + rel);
    cg.connect(L.filter);

    let lfo = null;
    if (p.pulse > 0) {
      lfo = ac.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.value = 1 / (beat * 0.5);
      const lg = ac.createGain();
      lg.gain.value = p.pulse * 0.32;
      lfo.connect(lg); lg.connect(cg.gain);
      lfo.start(when); lfo.stop(when + chordDur + rel);
    }

    const end = when + chordDur + rel + 0.08;
    for (const m of tones) {
      const f = hz(m);
      const tri = ac.createOscillator(); tri.type = 'triangle'; tri.frequency.value = f; tri.detune.value = -5;
      const tg = ac.createGain(); tg.gain.value = 0.085; tri.connect(tg); tg.connect(cg);
      tri.start(when); tri.stop(end);
      const saw = ac.createOscillator(); saw.type = 'sawtooth'; saw.frequency.value = f; saw.detune.value = 6;
      const sg = ac.createGain(); sg.gain.value = 0.085 * p.saw * 0.45; saw.connect(sg); sg.connect(cg);
      saw.start(when); saw.stop(end);
    }

    // Flowing / pulsing arpeggio tucked beneath the pad.
    if (p.arp > 0) {
      const stepDur = beat * 0.5;
      const count = Math.floor(chordDur / stepDur);
      const order = [0, 1, 2, 1, 2, 0, 1, 2];
      for (let i = 0; i < count; i++) {
        const m = tones[order[i % order.length]] + 12;
        pluck(when + i * stepDur + 0.01, m, 0.42, 0.05 * p.arp, 'sine', L.gain);
      }
    }
  }

  function schedulePluck(L, when) {
    const penta = PENTA[Math.floor(L.rng() * PENTA.length)];
    const deg = L.lastDeg + penta + 7 + (L.rng() < 0.22 ? 7 : 0);
    const m = scaleNote(L, deg) + 12;
    const vel = 0.6 + L.rng() * 0.4;
    pluck(when, m, 1.4, 0.105 * vel, L.p.pluck, L.gain);
  }

  function updateLayer(L, horizon) {
    let guard = 0;
    while (L.nextChordAt < horizon && guard++ < 4) {
      scheduleChord(L, L.nextChordAt);
      L.nextChordAt += L.chordDur;
      L.chordIndex++;
    }
    // Keep the pluck scheduler loosely aligned to the beat grid.
    let g2 = 0;
    while (L.nextPluckAt < horizon && g2++ < 12) {
      if (L.rng() < L.p.pluckRate) schedulePluck(L, L.nextPluckAt);
      L.nextPluckAt += L.beat * (0.5 + L.rng() * 1.1);
    }
  }

  function fadeOutLayer(L) {
    if (!L) return;
    L.alive = false;
    const now = ac.currentTime;
    try {
      L.gain.gain.cancelScheduledValues(now);
      L.gain.gain.setValueAtTime(Math.max(0.0001, L.gain.gain.value), now);
      L.gain.gain.linearRampToValueAtTime(0.0001, now + 2.0);
    } catch { /* ignore */ }
    setTimeout(() => { try { L.gain.disconnect(); } catch { /* ignore */ } }, 2600);
  }

  function startMusic(id) {
    if (!ac) return;
    const old = layer;
    if (old) { old.alive = false; fadeOutLayer(old); }
    layer = createLayer(id);
    const now = ac.currentTime;
    layer.gain.gain.setValueAtTime(0.0001, now);
    layer.gain.gain.linearRampToValueAtTime(layer.p.gain, now + 2.0);
  }

  // =====================================================================
  // Public API
  // =====================================================================
  function doUnlock() {
    try {
      if (!ac) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return false;
        ac = new AC();
        noiseBuf = ac.createBuffer(1, Math.floor(ac.sampleRate * 1.5), ac.sampleRate);
        const data = noiseBuf.getChannelData(0);
        for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

        master = ac.createGain();
        master.gain.value = muted ? 0.0001 : 0.85;
        const comp = ac.createDynamicsCompressor();
        comp.threshold.value = -18; comp.knee.value = 18; comp.ratio.value = 3; comp.attack.value = 0.01; comp.release.value = 0.25;
        master.connect(comp); comp.connect(ac.destination);
        musicBus = ac.createGain(); musicBus.gain.value = 0.22; musicBus.connect(master);
        sfxBus = ac.createGain(); sfxBus.gain.value = 0.55; sfxBus.connect(master);
        startMusic(regionId);
      }
      if (ac.state === 'suspended') ac.resume().catch(() => {});
      return true;
    } catch (err) {
      console.warn('[aetherwild] audio unlock failed', err);
      return false;
    }
  }

  function setRegion(id) {
    if (!id || id === regionId) return;
    regionId = id;
    if (ac && (REGION_BY_ID[id] || PROFILES[id])) startMusic(id);
  }

  function setMuted(value) {
    muted = !!value;
    if (master && ac) {
      try {
        const now = ac.currentTime;
        master.gain.cancelScheduledValues(now);
        master.gain.setTargetAtTime(muted ? 0.0001 : 0.85, now, 0.04);
      } catch { /* ignore */ }
    }
    return muted;
  }

  function toggleMute() { return setMuted(!muted); }

  function playSfx(name, opts = {}) {
    if (!ac || ac.state !== 'running') return;
    const recipe = SFX[name];
    if (!recipe) return;
    try {
      const pitch = Math.min(1.6, Math.max(0.5, opts.pitch ?? 1));
      const vol = Math.min(1.5, Math.max(0, opts.volume ?? 1));
      recipe(ac.currentTime + 0.002, pitch, vol, opts);
    } catch (err) {
      console.warn('[aetherwild] sfx failed', name, err);
    }
  }

  function update() {
    if (!ac || ac.state !== 'running') return;
    const now = ac.currentTime;
    if (layer && layer.alive) {
      try {
        // If the tab slept, don't dump a backlog of chords all at once.
        if (layer.nextChordAt < now - 0.5) layer.nextChordAt = now + 0.05;
        if (layer.nextPluckAt < now - 0.5) layer.nextPluckAt = now + 0.2;
        updateLayer(layer, now + 0.7);
      } catch (err) {
        console.warn('[aetherwild] music scheduling failed', err);
      }
    }
  }

  // Schedule the first chord/plucks immediately on unlock.
  function unlock() {
    const ok = doUnlock();
    update();
    return ok;
  }

  return {
    unlock,
    setRegion, setMuted, toggleMute, playSfx, update,
    get muted() { return muted; },
    get unlocked() { return !!ac; },
    get contextState() { return ac ? ac.state : 'none'; },
  };
}
