// In-game HUD: minimap + region chip, party list, vitals, skill/burst buttons,
// stamina arc, prompt pill, toasts, banners, region discovery cards, hurt vignette.
import { el, clear, setText, toggleClass, setVar } from './dom.js';
import { svgIcon, elementIcon, elementIconName, kitIcon, kitIconName } from './icons.js';
import { SPECIES } from '../data/species.js';
import { ELEMENTS, elementColor } from '../data/elements.js';
import { REGION_BY_ID } from '../data/regions.js';
import { createMinimap } from '../game/minimap.js';
import { STAMINA } from '../game/traversal.js';

const ST_C = 2 * Math.PI * 34; // stamina arc circumference

export function createHud(ctx) {
  const parent = ctx.ui || document.getElementById('ui');
  const store = ctx.store;

  const root = el('div', { class: 'hud', dataset: { visible: 'false' } });
  parent.appendChild(root);

  // ---------- Top-left: minimap + region chip ----------
  const mapCanvas = el('canvas', { class: 'minimap-canvas', 'aria-label': 'Minimap' });
  const regionName = el('span', { class: 'region-name' }, 'Heartfield');
  const regionSub = el('span', { class: 'region-sub' });
  const topLeft = el('div', { class: 'hud-topleft' },
    el('div', { class: 'minimap-frame' },
      mapCanvas,
      el('span', { class: 'minimap-tick minimap-tick-n' }, 'N'),
      el('span', { class: 'minimap-tick minimap-tick-e' }), el('span', { class: 'minimap-tick minimap-tick-s' }), el('span', { class: 'minimap-tick minimap-tick-w' }),
    ),
    el('div', { class: 'region-chip' },
      el('span', { class: 'region-kicker', html: `${svgIcon('compass', 12)}<span>Aetheria</span>` }),
      regionName,
      regionSub,
    ),
  );

  // ---------- Top-centre: toasts, banner, region card ----------
  const toastRoot = el('div', { class: 'hud-toasts', 'aria-live': 'polite' });
  const bannerIcon = el('div', { class: 'banner-icon' });
  const bannerKicker = el('div', { class: 'banner-kicker' });
  const bannerTitle = el('div', { class: 'banner-title' });
  const bannerSub = el('div', { class: 'banner-sub' });
  const banner = el('div', { class: 'hud-banner' },
    el('div', { class: 'banner-inner' },
      bannerIcon,
      bannerKicker,
      bannerTitle,
      el('div', { class: 'banner-rule' }, el('i'), el('b'), el('i')),
      bannerSub,
    ),
  );
  const regionCardName = el('div', { class: 'region-card-name' });
  const regionCardSub = el('div', { class: 'region-card-sub' });
  const regionCardEl = el('div', { class: 'region-card' },
    el('div', { class: 'region-card-rule' }),
    regionCardName,
    regionCardSub,
  );

  // ---------- Right: party list ----------
  const partyRoot = el('div', { class: 'hud-party' });
  let partyRefs = [];

  // ---------- Bottom centre: prompt + vitals ----------
  const promptText = el('span', { class: 'prompt-text' });
  // No `interactive` class here: `#ui .interactive` would give the pill pointer-events even while
  // it is faded out. The `.hud[data-visible="true"] .prompt-pill.show` rule (hud.css) enables it only
  // while a prompt is actually showing, and syncPromptA11y() keeps it out of the tab order otherwise.
  const promptPill = el('div', { class: 'prompt-pill', role: 'button', tabindex: '-1', 'aria-hidden': 'true', 'aria-label': 'Interact' },
    el('span', { class: 'keycap prompt-key' }, 'F'),
    promptText,
  );
  // Tapping the pill interacts exactly like pressing F while a prompt is showing.
  promptPill.addEventListener('click', () => { if (promptStr) ctx.input?.tapVirtual?.('KeyF'); });
  // Keyboard activation mirrors the click; stop the event so Space is not also read as Jump.
  promptPill.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    e.stopPropagation();
    if (promptStr) ctx.input?.tapVirtual?.('KeyF');
  });
  const vitalsElIcon = el('div', { class: 'vitals-el' });
  const vitalsName = el('span', { class: 'vitals-name' });
  const vitalsLv = el('span', { class: 'vitals-lv' });
  const vitalsShield = el('span', { class: 'vitals-shield' });
  const hpFill = el('i', { class: 'hp-fill' });
  const hpShield = el('i', { class: 'hp-shield' });
  const hpText = el('span', { class: 'hp-text' });
  const hpBar = el('div', { class: 'hpbar' }, hpFill, hpShield, hpText);
  const vitals = el('div', { class: 'hud-vitals' },
    promptPill,
    el('div', { class: 'vitals-row' },
      vitalsElIcon,
      el('div', { class: 'vitals-main' },
        el('div', { class: 'vitals-top' }, vitalsName, vitalsLv, vitalsShield),
        hpBar,
      ),
    ),
  );
  vitalsShield.innerHTML = `${svgIcon('shield', 12)}<span></span>`;
  const shieldVal = vitalsShield.querySelector('span');

  // ---------- Bottom-right: actions ----------
  const skillIcon = el('span', { class: 'act-icon' });
  const skillCd = el('span', { class: 'act-cd' });
  const skillSecs = el('span', { class: 'act-secs' });
  const skillName = el('span', { class: 'act-name' });
  const skillBtn = el('button', { class: 'act-btn act-skill', type: 'button', 'aria-label': 'Elemental skill' },
    el('span', { class: 'act-ring' }),
    skillIcon, skillCd, skillSecs,
    el('span', { class: 'keycap act-key' }, 'E'),
  );
  const burstIcon = el('span', { class: 'act-icon' });
  const burstRing = el('span', { class: 'act-ring' });
  const burstPulse = el('span', { class: 'act-pulse' });
  const burstName = el('span', { class: 'act-name' });
  const burstBtn = el('button', { class: 'act-btn act-burst', type: 'button', 'aria-label': 'Elemental burst' },
    burstPulse, burstRing, burstIcon,
    el('span', { class: 'keycap act-key' }, 'Q'),
  );
  skillBtn.addEventListener('click', (e) => { e.stopPropagation(); ctx.playerCombat?.trySkill(); });
  burstBtn.addEventListener('click', (e) => { e.stopPropagation(); ctx.playerCombat?.tryBurst(); });
  const orbsChip = el('div', { class: 'orbs-chip', title: 'Capture Orbs are unlimited' }, el('span', { class: 'orbs-ico', html: svgIcon('orb', 15) }), el('span', {}, 'Orbs '), el('b', {}, '∞'));
  const actions = el('div', { class: 'hud-actions' },
    el('div', { class: 'attack-hint' }, el('span', { class: 'keycap' }, 'LMB'), el('span', {}, 'Attack')),
    el('div', { class: 'act-wrap act-wrap-skill' }, skillBtn, skillName),
    el('div', { class: 'act-wrap act-wrap-burst' }, burstBtn, burstName),
  );
  orbsChip.style.display = 'flex';

  // ---------- Centre-right: stamina arc ----------
  const stArc = el('circle', { class: 'st-arc', cx: 40, cy: 40, r: 34 });
  const stVal = el('span', { class: 'st-value' }, '100');
  const staminaEl = el('div', { class: 'hud-stamina' },
    el('div', { class: 'st-ring' },
      el('svg', { viewBox: '0 0 80 80', width: 80, height: 80, html: `<circle class="st-track" cx="40" cy="40" r="34"/><circle class="st-arc" cx="40" cy="40" r="34" style="stroke-dasharray:${ST_C.toFixed(2)};stroke-dashoffset:0"/>` }),
      stVal,
    ),
  );

  // ---------- Hurt vignette + low-HP vignette ----------
  const hurt = el('div', { class: 'hud-hurt' });
  const lowVig = el('div', { class: 'hud-lowhp' });

  root.append(topLeft, toastRoot, banner, regionCardEl, partyRoot, vitals, actions, orbsChip, staminaEl, hurt, lowVig);

  const minimap = createMinimap(mapCanvas, ctx);
  const stArcRef = staminaEl.querySelector('.st-arc');

  // ---------- State ----------
  let visible = false;
  let promptStr = null;
  let toasts = [];
  let bannerT = 0, regionT = 0, hurtT = 0, lowT = 0;
  const cache = { region: '', skillSpecies: '', burstSpecies: '', modeIcon: '' };
  const refs = { partyNodes: [] };

  // =====================================================================
  // Toasts / banners / region cards
  // =====================================================================
  function toast(text, opts = {}) {
    if (!text) return;
    const { color = null, icon = null } = opts;
    const node = el('div', { class: 'toast', style: color ? { '--c': color } : null },
      icon ? el('span', { class: 'toast-ico', html: svgIcon(icon, 15) }) : null,
      el('span', { class: 'toast-text' }, text),
    );
    toastRoot.appendChild(node);
    const entry = { node, t: 0, life: opts.life ?? 3.0 };
    toasts.push(entry);
    while (toasts.length > 4) {
      const old = toasts.shift();
      old.node.remove();
    }
    requestAnimationFrame(() => node.classList.add('in'));
  }

  function bannerShow(title, subtitle = '', opts = {}) {
    const { accent = '#ffe3a6', icon = null, kicker = '' } = opts;
    bannerTitle.textContent = title;
    bannerSub.textContent = subtitle || '';
    bannerSub.style.display = subtitle ? 'block' : 'none';
    bannerKicker.textContent = kicker;
    bannerKicker.style.display = kicker ? 'block' : 'none';
    if (icon) {
      bannerIcon.innerHTML = svgIcon(icon, 22);
      bannerIcon.style.display = 'flex';
    } else {
      bannerIcon.style.display = 'none';
    }
    banner.style.setProperty('--accent', accent);
    bannerT = 3.8;
    banner.classList.remove('show');
    void banner.offsetWidth;
    banner.classList.add('show');
  }

  function regionCard(regionId) {
    const reg = REGION_BY_ID[regionId];
    if (!reg) return;
    regionCardName.textContent = reg.name;
    regionCardSub.textContent = `${ELEMENTS[reg.element]?.name || ''} wilds`;
    regionCardEl.style.setProperty('--accent', elementColor(reg.element));
    regionT = 3.6;
    regionCardEl.classList.remove('show');
    void regionCardEl.offsetWidth;
    regionCardEl.classList.add('show');
  }

  function hurtFlash() {
    hurt.classList.remove('flash');
    void hurt.offsetWidth;
    hurt.classList.add('flash');
    hurtT = 0.5;
  }

  // =====================================================================
  // Vitals + party
  // =====================================================================
  function buildParty() {
    clear(partyRoot);
    partyRefs = [];
    const st = store.get();
    st.party.forEach((c, i) => {
      const sp = SPECIES[c.speciesId];
      const col = elementColor(sp.element);
      const fill = el('i', { class: 'pc-hp-fill' });
      const elIcon = el('span', { class: 'pc-el', html: elementIcon(sp.element, 17) });
      const burstDot = el('span', { class: 'pc-burst', html: svgIcon('spark', 11) });
      const node = el('div', { class: 'pc', dataset: { index: i, species: c.speciesId }, style: { '--el': col }, role: 'button', tabindex: '0', 'aria-label': `Swap to ${sp.name}, Lv ${c.level}` },
        el('span', { class: 'pc-key keycap' }, String(i + 1)),
        el('div', { class: 'pc-el-wrap' }, elIcon, burstDot),
        el('div', { class: 'pc-main' },
          el('div', { class: 'pc-top' },
            el('span', { class: 'pc-name' }, sp.name),
            el('span', { class: 'pc-lv' }, `Lv ${c.level}`),
          ),
          el('div', { class: 'pc-hp' }, fill),
        ),
      );
      node.addEventListener('click', () => { if (i !== store.get().activeIndex) ctx.playerCombat?.trySwap(i); });
      // Enter/Space on a focused card swaps too; stop the event so Space is not also Jump.
      node.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        e.stopPropagation();
        if (i !== store.get().activeIndex) ctx.playerCombat?.trySwap(i);
      });
      partyRoot.appendChild(node);
      partyRefs.push({ node, fill, cache: {} });
    });
    refs.partyNodes = partyRefs.map((r) => r.node);
  }

  function applyVitals() {
    const st = store.get();
    const c = st.party[st.activeIndex];
    if (!c) return;
    const sp = SPECIES[c.speciesId];
    const col = elementColor(sp.element);
    vitals.style.setProperty('--el', col);
    if (cache.vitalsSpecies !== c.speciesId) {
      cache.vitalsSpecies = c.speciesId;
      vitalsElIcon.innerHTML = elementIcon(sp.element, 20);
      vitalsElIcon.style.setProperty('--el', col);
      vitalsName.textContent = sp.name;
      setVar(skillBtn, '--el', col);
      setVar(burstBtn, '--el', col);
    }
    setText(vitalsLv, `Lv ${c.level}`);
    const ratio = Math.max(0, Math.min(1, c.hp / Math.max(1, c.maxHp)));
    setVar(hpFill, 'width', `${(ratio * 100).toFixed(2)}%`);
    toggleClass(vitalsElIcon, 'fainted', !c.alive);
    toggleClass(hpBar, 'low', ratio <= 0.3 && c.alive);
    const sh = c.shield && c.shield.until > (ctx.now || 0) && c.shield.amount > 0 ? c.shield : null;
    if (sh) {
      vitalsShield.style.display = 'inline-flex';
      const shieldPct = Math.max(0, Math.min(1 - ratio, sh.amount / Math.max(1, c.maxHp)) * 100);
      setVar(hpShield, 'left', `${(ratio * 100).toFixed(2)}%`);
      setVar(hpShield, 'width', `${shieldPct.toFixed(2)}%`);
      setText(shieldVal, String(Math.round(sh.amount)));
    } else {
      vitalsShield.style.display = 'none';
      setVar(hpShield, 'width', '0%');
    }
    const hpNow = Math.max(0, Math.round(c.hp));
    setText(hpText, `${hpNow} / ${c.maxHp}`);
    setText(skillName, sp.skill.name);
    setText(burstName, sp.burst.name);
    // Icons only change when the species changes.
    const skillKey = `${sp.skill.id}`;
    if (cache.skillIcon !== skillKey) {
      cache.skillIcon = skillKey;
      skillIcon.innerHTML = kitIcon(sp.skill.id, 26);
      skillBtn.title = `${sp.skill.name} (E) — ${sp.skill.desc}`;
    }
    const burstKey = `${sp.burst.id}`;
    if (cache.burstIcon !== burstKey) {
      cache.burstIcon = burstKey;
      burstIcon.innerHTML = kitIcon(sp.burst.id, 34);
      burstBtn.title = `${sp.burst.name} (Q) — ${sp.burst.desc}`;
    }
  }

  function applyParty() {
    const st = store.get();
    const t = ctx.now || 0;
    if (partyRefs.length !== st.party.length) { buildParty(); }
    for (let i = 0; i < partyRefs.length; i++) {
      const r = partyRefs[i];
      const c = st.party[i];
      const sp = SPECIES[c.speciesId];
      if (r.node.dataset.species !== c.speciesId) { buildParty(); return; }
      const ratio = Math.max(0, Math.min(1, c.hp / Math.max(1, c.maxHp)));
      setVar(r.fill, 'width', `${(ratio * 100).toFixed(1)}%`);
      const active = i === st.activeIndex;
      const ready = c.alive && c.energy >= c.maxEnergy;
      const low = c.alive && ratio <= 0.3;
      const frozenish = low;
      if (r.cache.active !== active) { r.cache.active = active; toggleClass(r.node, 'active', active); }
      if (r.cache.ready !== ready) { r.cache.ready = ready; toggleClass(r.node, 'ready', ready); }
      if (r.cache.low !== low) { r.cache.low = low; toggleClass(r.node, 'low', low); }
      if (r.cache.fainted !== !c.alive) { r.cache.fainted = !c.alive; toggleClass(r.node, 'fainted', !c.alive); }
      void sp; void t; void frozenish;
    }
  }

  function applyRegionChip() {
    const st = store.get();
    const reg = REGION_BY_ID[st.region] || REGION_BY_ID.heartfield;
    const awake = Object.values(st.beacons).filter(Boolean).length;
    const key = `${reg.id}|${awake}|${st.shards}`;
    if (cache.region === key) return;
    cache.region = key;
    regionName.textContent = reg.name;
    regionName.style.setProperty('--el', elementColor(reg.element));
    regionSub.innerHTML = `${svgIcon('beacon', 12)}<span>${awake}/6 beacons</span><span class="chip-dot"></span>${svgIcon('diamond', 12)}<span>${st.shards} shards</span>`;
  }

  function applyActions() {
    const st = store.get();
    const a = st.party[st.activeIndex];
    if (!a) return;
    const cd = ctx.playerCombat?.cooldowns?.get(a.uid);
    const t = ctx.now || 0;
    const sp = SPECIES[a.speciesId];
    const rem = Math.max(0, (cd?.skillUntil || 0) - t);
    const frac = rem > 0 ? Math.min(1, rem / sp.skill.cooldown) : 0;
    setVar(skillCd, '--cd', frac.toFixed(3));
    const secs = rem > 0 ? (rem >= 1 ? String(Math.ceil(rem)) : rem.toFixed(1)) : '';
    setText(skillSecs, secs);
    toggleClass(skillBtn, 'cooling', rem > 0);
    const fracE = a.alive ? Math.max(0, Math.min(1, a.energy / Math.max(1, a.maxEnergy))) : 0;
    setVar(burstRing, '--e', fracE.toFixed(3));
    const ready = a.alive && fracE >= 1;
    toggleClass(burstBtn, 'ready', ready);
    toggleClass(burstBtn, 'fainted', !a.alive);
  }

  function applyStamina() {
    const p = ctx.player;
    if (!p) return;
    const t = p._time || 0;
    const frac = Math.max(0, Math.min(1, p.stamina / STAMINA.max));
    const show = p.staminaVisibleUntil > t || frac < 0.999;
    toggleClass(staminaEl, 'show', show);
    if (!show) return;
    setVar(stArcRef, 'stroke-dashoffset', (ST_C * (1 - frac)).toFixed(2));
    setText(stVal, String(Math.round(p.stamina)));
    toggleClass(staminaEl, 'low', p.stamina < 25);
  }

  // =====================================================================
  // Frame update
  // =====================================================================
  function update(dt) {
    const nowMs = performance.now();
    // Toasts fade + expire (run even when HUD hidden so nothing lingers).
    for (let i = toasts.length - 1; i >= 0; i--) {
      const tt = toasts[i];
      tt.t += dt;
      if (tt.t > tt.life - 0.45) tt.node.classList.add('out');
      if (tt.t >= tt.life) { tt.node.remove(); toasts.splice(i, 1); }
    }
    if (bannerT > 0) { bannerT -= dt; if (bannerT <= 0) banner.classList.remove('show'); }
    if (regionT > 0) { regionT -= dt; if (regionT <= 0) regionCardEl.classList.remove('show'); }
    if (hurtT > 0) { hurtT -= dt; if (hurtT <= 0) hurt.classList.remove('flash'); }

    if (!visible) return;

    const st = store.get();
    applyRegionChip();
    applyVitals();
    applyParty();
    applyActions();
    applyStamina();

    // Prompt pill
    if (promptStr) {
      toggleClass(promptPill, 'show', true);
      setText(promptText, promptStr);
    } else {
      toggleClass(promptPill, 'show', false);
    }
    syncPromptA11y();

    // Low HP vignette
    const a = st.party[st.activeIndex];
    const lowHp = !!a && a.alive && a.hp / Math.max(1, a.maxHp) <= 0.25 && st.mode === 'playing';
    toggleClass(lowVig, 'show', lowHp);
    if (lowHp) lowT += dt; else lowT = 0;

    minimap.draw(nowMs);
  }

  function refresh() {
    buildParty();
    cache.region = '';
    cache.vitalsSpecies = '';
    applyRegionChip();
    applyVitals();
    applyParty();
    applyActions();
    minimap.redraw();
  }

  // The pill is only a real control while the HUD is visible and a prompt is showing.
  function syncPromptA11y() {
    const live = visible && !!promptStr;
    promptPill.setAttribute('tabindex', live ? '0' : '-1');
    promptPill.setAttribute('aria-hidden', live ? 'false' : 'true');
    if (!live && promptPill.ownerDocument?.activeElement === promptPill) promptPill.blur();
  }

  function setVisible(v) {
    visible = !!v;
    root.dataset.visible = visible ? 'true' : 'false';
    if (visible) {
      cache.region = '';
      applyRegionChip();
      minimap.draw(performance.now(), true);
    } else {
      syncPromptA11y();
    }
  }

  function setPrompt(text) { promptStr = text || null; }

  // =====================================================================
  // Store subscriptions
  // =====================================================================
  store.on('partyChanged', () => { if (visible) { applyVitals(); applyParty(); applyActions(); } });
  store.on('energyChanged', () => { if (visible) { applyActions(); applyParty(); } });
  store.on('shardsChanged', () => { cache.region = ''; if (visible) applyRegionChip(); });
  store.on('capture', (p) => {
    const elName = ELEMENTS[p.element]?.name || p.element;
    const title = `${p.name} captured!`;
    const sub = p.where === 'party'
      ? `${elName} companion · joined your party as Lv ${p.creature.level}`
      : `${elName} companion · party full, sent to the Stable (add it with Tab)`;
    bannerShow(title, sub, { accent: elementColor(p.element), icon: elementIconName(p.element), kicker: p.elite ? 'Elite tamed' : 'New companion' });
  });
  store.on('beaconAwakened', (p) => {
    bannerShow(`Beacon of ${p.name} awakened`, '+3 Aether Shards · Party restored · Fast travel unlocked', { accent: p.color, icon: 'beacon', kicker: 'Beacon lit' });
  });
  store.on('chestOpened', (p) => {
    toast(`+${p.shards} Aether Shards${p.ornate ? ' · Ornate chest' : ''}`, { color: '#ffd27a', icon: 'diamond' });
  });
  store.on('regionChanged', (p) => {
    const st = store.get();
    cache.region = '';
    if (visible) applyRegionChip();
    if (!st.regionSeen[p.regionId]) {
      st.regionSeen[p.regionId] = true;
      regionCard(p.regionId);
    }
  });
  store.on('moteCollected', () => {
    toast('+10 burst energy', { color: '#9fe8ff', icon: 'spark', life: 1.8 });
  });

  refresh();

  return {
    root, update, setVisible, banner: bannerShow, toast, regionCard, hurtFlash, refresh, setPrompt,
    get visible() { return visible; },
    minimap,
  };
}
