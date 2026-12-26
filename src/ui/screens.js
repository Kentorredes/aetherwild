// Full-screen menus and overlays: title, starter select, party & stable,
// pause, revive and the beacon travel modal. Pure DOM on top of the live world.
import { el, clear, setText, toggleClass } from './dom.js';
import { svgIcon, elementIcon } from './icons.js';
import { SPECIES, STARTERS } from '../data/species.js';
import { ELEMENTS, elementColor } from '../data/elements.js';
import { REGION_BY_ID } from '../data/regions.js';
import { regionAt } from '../engine/terrain.js';
import { levelCost, levelUpCreature, MAX_LEVEL } from '../game/creature.js';
import { setActiveIndex, reviveParty, PARTY_MAX } from '../game/state.js';

const CONTROLS = [
  {
    title: 'Explore',
    rows: [
      [['W', 'A', 'S', 'D'], 'Move'],
      [['Mouse'], 'Look around'],
      [['Shift', 'hold'], 'Sprint'],
      [['Shift', 'tap'], 'Dodge dash'],
      [['Space'], 'Jump · Glide in air'],
      [['Walk into rock'], 'Climb steep slopes'],
    ],
  },
  {
    title: 'Fight & Tame',
    rows: [
      [['LMB'], 'Normal attack combo'],
      [['E'], 'Elemental skill'],
      [['Q'], 'Elemental burst'],
      [['1', '2', '3'], 'Swap companion'],
      [['F'], 'Beacon · Chest · Capture orb'],
      [['Tab', 'Esc'], 'Party & Stable · Pause'],
    ],
  },
  {
    title: 'On a phone',
    touch: true,
    rows: [
      [['Left drag'], 'Move'],
      [['Right drag'], 'Look around'],
      [['Attack', 'Jump', 'Dodge'], 'Bottom-right buttons'],
      [['Sprint'], 'Tap to toggle'],
      [['Prompt pill'], 'Interact · Capture'],
      [['Party cards'], 'Tap to swap'],
      [['Party', 'Pause'], 'Top-right buttons'],
    ],
  },
];

function controlsBlock(cls = 'controls', ctx = null) {
  const cols = CONTROLS.filter((col) => !col.touch || ctx?.touch?.enabled);
  return el('div', { class: `${cls}${cols.some((c) => c.touch) ? ' has-touch' : ''}` },
    ...cols.map((col) => el('div', { class: `ctrl-col${col.touch ? ' ctrl-col-touch' : ''}` },
      el('div', { class: 'ctrl-title' }, col.title),
      ...col.rows.map(([keys, label]) => el('div', { class: 'ctrl-row' },
        el('span', { class: 'ctrl-keys' }, ...keys.map((k) => el('span', { class: 'keycap' }, k))),
        el('span', { class: 'ctrl-label' }, label),
      )),
    )),
  );
}

const EMBLEM_SVG = `
<svg class="emblem-svg" viewBox="0 0 140 140" width="140" height="140" fill="none" aria-hidden="true">
  <circle cx="70" cy="70" r="64" stroke="currentColor" stroke-opacity=".38" stroke-width="1"/>
  <circle cx="70" cy="70" r="55" stroke="currentColor" stroke-opacity=".7" stroke-width="1.2" stroke-dasharray="2 6" stroke-linecap="round"/>
  <circle cx="70" cy="70" r="34" stroke="currentColor" stroke-opacity=".55" stroke-width="1"/>
  <path d="M70 18 79 61 122 70 79 79 70 122 61 79 18 70 61 61Z" fill="currentColor" fill-opacity=".14" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/>
  <path d="M70 44 76 64 96 70 76 76 70 96 64 76 44 70 64 64Z" fill="currentColor" fill-opacity=".3" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/>
  <circle cx="70" cy="70" r="4.2" fill="currentColor"/>
  <g fill="currentColor">
    <circle cx="70" cy="12" r="2"/><circle cx="70" cy="128" r="2"/><circle cx="12" cy="70" r="2"/><circle cx="128" cy="70" r="2"/>
    <circle cx="29" cy="29" r="1.4"/><circle cx="111" cy="29" r="1.4"/><circle cx="29" cy="111" r="1.4"/><circle cx="111" cy="111" r="1.4"/>
  </g>
</svg>`;

export function createScreens(ctx) {
  const parent = ctx.ui || document.getElementById('ui');
  const store = ctx.store;

  const root = el('div', { class: 'screens' });
  parent.appendChild(root);

  const screens = {};
  const sel = { partySlot: 0, stableUid: null };
  let travelBeaconId = null;

  // ---------------------------------------------------------------------
  // Sound helpers
  // ---------------------------------------------------------------------
  function sfx(name, opts) { ctx.audio?.playSfx?.(name, opts); }
  function bindSound(node, click = true) {
    node.addEventListener('mouseenter', () => sfx('uiHover'));
    if (click) node.addEventListener('click', () => sfx('uiClick'));
    return node;
  }

  // =====================================================================
  // TITLE
  // =====================================================================
  const titleControls = controlsBlock('controls title-controls', ctx);
  titleControls.style.display = 'none';
  const titleControlsBtn = el('button', { class: 'btn btn-quiet btn-lg', type: 'button', dataset: { action: 'controls' } },
    el('span', { html: svgIcon('key', 16) }), el('span', {}, 'Controls'));
  titleControlsBtn.addEventListener('click', () => {
    const open = titleControls.style.display === 'none';
    titleControls.style.display = open ? '' : 'none'; // '' restores the .controls grid display
    titleControlsBtn.classList.toggle('is-open', open);
  });

  const titleStartBtn = el('button', { class: 'btn btn-gold btn-xl title-begin', type: 'button', dataset: { action: 'begin-journey' } },
    el('span', {}, 'Begin Journey'),
    el('span', { class: 'title-begin-arrow', html: svgIcon('arrow', 18) }),
  );
  titleStartBtn.addEventListener('click', () => ctx.goMode('starterSelect'));

  const titleScreen = el('section', { class: 'screen screen-title', dataset: { screen: 'title' } },
    el('div', { class: 'title-shade' }),
    el('div', { class: 'title-content' },
      el('div', { class: 'title-emblem' }, el('div', { class: 'emblem', html: EMBLEM_SVG })),
      el('div', { class: 'title-kicker' }, 'The wilds of Aetheria have stirred'),
      el('h1', { class: 'title-logo', 'aria-label': 'Aetherwild' },
        ...'AETHERWILD'.split('').map((ch) => el('span', { class: 'logo-ch' }, ch))),
      el('div', { class: 'title-rule' }, el('i'), el('b'), el('i')),
      el('p', { class: 'title-tagline' }, 'Tame the Elements'),
      el('p', { class: 'title-premise' },
        'Awaken the six Beacons, befriend the creatures of each element, and restore balance to a world on the edge of storm.'),
      el('div', { class: 'title-actions' }, titleStartBtn, titleControlsBtn),
      titleControls,
    ),
    el('div', { class: 'title-footer' },
      el('span', {}, 'An original creature-collecting adventure'),
      el('span', { class: 'foot-dot' }),
      el('span', {}, 'Six regions · Six elements · Eleven species')),
  );
  bindSound(titleStartBtn);
  bindSound(titleControlsBtn);
  screens.title = titleScreen;

  // =====================================================================
  // STARTER SELECT
  // =====================================================================
  const starterGrid = el('div', { class: 'starter-grid' });
  const starterScreen = el('section', { class: 'screen screen-starter', dataset: { screen: 'starter' } },
    el('div', { class: 'starter-shade' }),
    el('div', { class: 'starter-inner' },
      el('header', { class: 'starter-head' },
        el('div', { class: 'kicker' }, el('span', { class: 'kicker-line' }), 'The Heartfield Beacon answers', el('span', { class: 'kicker-line' })),
        el('h2', { class: 'screen-title-lg' }, 'Choose Your First Companion'),
        el('p', { class: 'screen-sub' }, 'Three young spirits felt the beacon wake and came to find you. Your journey begins at their side.'),
      ),
      starterGrid,
      el('div', { class: 'starter-foot' },
        el('button', { class: 'btn btn-quiet btn-sm', type: 'button', dataset: { action: 'back-title' } },
          el('span', { html: svgIcon('arrow', 14, 'flip-x') }), el('span', {}, 'Back to Title')),
      ),
    ),
  );
  starterScreen.querySelector('[data-action="back-title"]').addEventListener('click', () => ctx.goMode('title'));

  function buildStarters() {
    clear(starterGrid);
    const stat = (id, k) => SPECIES[id].stats[k];
    const maxHp = Math.max(...STARTERS.map((id) => stat(id, 'hp')));
    const maxAtk = Math.max(...STARTERS.map((id) => stat(id, 'atk')));
    const spds = STARTERS.map((id) => stat(id, 'speed'));
    const minSpd = Math.min(...spds), maxSpd = Math.max(...spds);
    STARTERS.forEach((id, i) => {
      const sp = SPECIES[id];
      const col = elementColor(sp.element);
      const en = ELEMENTS[sp.element];
      const bars = [
        ['HP', stat(id, 'hp') / maxHp, Math.round(stat(id, 'hp'))],
        ['ATK', stat(id, 'atk') / maxAtk, Math.round(stat(id, 'atk'))],
        ['SPD', maxSpd === minSpd ? 1 : 0.35 + 0.65 * ((stat(id, 'speed') - minSpd) / (maxSpd - minSpd)), stat(id, 'speed').toFixed(1)],
      ];
      const chooseBtn = el('button', { class: 'btn btn-gold starter-choose', type: 'button', dataset: { action: 'choose', species: id } },
        el('span', {}, `Choose ${sp.name}`), el('span', { html: svgIcon('arrow', 16) }));
      chooseBtn.addEventListener('click', () => ctx.startJourney(id));
      bindSound(chooseBtn);
      const card = el('article', {
        class: 'starter-card', style: { '--el': col, '--delay': `${i * 90}ms` }, dataset: { species: id },
      },
        el('div', { class: 'starter-card-glow' }),
        el('div', { class: 'starter-el' },
          el('span', { class: 'starter-el-icon', html: elementIcon(sp.element, 20) }),
          el('span', { class: 'starter-el-name' }, en.name),
          el('span', { class: 'starter-role' }, sp.roleLabel),
        ),
        el('div', { class: 'starter-ornament' }, el('span', { class: 'starter-orn-ring', html: svgIcon(elementIconNameFor(sp.element), 110) })),
        el('div', { class: 'starter-body' },
          el('h3', { class: 'starter-name' }, sp.name),
          el('p', { class: 'starter-lore' }, sp.lore),
          el('div', { class: 'starter-stats' },
            ...bars.map(([label, frac, val]) => el('div', { class: 'sstat' },
              el('span', { class: 'sstat-label' }, label),
              el('div', { class: 'sstat-track' }, el('i', { style: { width: `${Math.round(frac * 100)}%` } })),
              el('span', { class: 'sstat-val' }, String(val)),
            )),
          ),
          el('div', { class: 'starter-kit' },
            el('div', { class: 'kit-row' },
              el('span', { class: 'kit-key keycap' }, 'E'),
              el('div', { class: 'kit-text' },
                el('div', { class: 'kit-name' }, sp.skill.name),
                el('div', { class: 'kit-desc' }, sp.skill.desc))),
            el('div', { class: 'kit-row' },
              el('span', { class: 'kit-key keycap kit-key-q' }, 'Q'),
              el('div', { class: 'kit-text' },
                el('div', { class: 'kit-name' }, sp.burst.name),
                el('div', { class: 'kit-desc' }, sp.burst.desc))),
          ),
        ),
        el('div', { class: 'starter-foot-btn' }, chooseBtn),
      );
      starterGrid.appendChild(card);
    });
  }
  function elementIconNameFor(element) {
    return { ember: 'flame', tide: 'droplet', frost: 'snowflake', volt: 'bolt', gale: 'swirl', stone: 'diamond' }[element] || 'star';
  }
  screens.starter = starterScreen;

  // =====================================================================
  // PARTY & STABLE
  // =====================================================================
  const partyShards = el('b', {}, '0');
  const partyListEl = el('div', { class: 'party-cards' });
  const stableGridEl = el('div', { class: 'stable-grid' });
  const stableInfoEl = el('div', { class: 'stable-info' });
  const addBtn = el('button', { class: 'btn btn-gold btn-sm', type: 'button', dataset: { action: 'add-to-party' } }, 'Add to Party');
  const closePartyBtn = el('button', { class: 'btn btn-sm party-close', type: 'button', dataset: { action: 'close-party' } },
    el('span', {}, 'Resume'), el('span', { class: 'keycap' }, 'Tab'));
  closePartyBtn.addEventListener('click', () => ctx.goMode('playing'));
  bindSound(closePartyBtn);
  bindSound(addBtn);

  const partyScreen = el('section', { class: 'screen screen-party', dataset: { screen: 'party' } },
    el('div', { class: 'party-panel glass' },
      el('header', { class: 'party-head' },
        el('div', { class: 'party-head-title' },
          el('div', { class: 'kicker' }, 'Companions'),
          el('h2', { class: 'screen-title-md' }, 'Party & Stable'),
        ),
        el('div', { class: 'party-shards' },
          el('span', { class: 'shard-ico', html: svgIcon('diamond', 16) }),
          el('span', {}, 'Aether Shards'), partyShards,
          el('span', { class: 'party-shards-note' }, 'Level up cost: 2 × level'),
        ),
        closePartyBtn,
      ),
      el('div', { class: 'party-body' },
        el('div', { class: 'party-col' },
          el('div', { class: 'col-head' }, el('span', {}, 'In the field'), el('span', { class: 'col-hint' }, 'Click a card to pick the slot to replace')),
          partyListEl,
        ),
        el('div', { class: 'stable-col' },
          el('div', { class: 'col-head' }, el('span', {}, 'Stable'), el('span', { class: 'col-hint' }, 'Captured companions rest here')),
          stableGridEl,
          el('div', { class: 'stable-bar' }, stableInfoEl, addBtn),
        ),
      ),
    ),
  );

  function kitLine(kind, k) {
    return el('span', { class: 'pcard-kititem', title: k.desc },
      el('i', { class: `kit-chip kit-chip-${kind}` }, kind.toUpperCase()),
      el('span', {}, k.name));
  }

  function renderParty() {
    const st = store.get();
    setText(partyShards, String(st.shards));
    clear(partyListEl);
    for (let i = 0; i < PARTY_MAX; i++) {
      const c = st.party[i];
      if (!c) {
        partyListEl.appendChild(el('div', { class: 'pcard pcard-empty' },
          el('span', { class: 'pcard-empty-ico', html: svgIcon('orb', 26) }),
          el('span', { class: 'pcard-empty-txt' }, 'Open slot'),
          el('span', { class: 'pcard-empty-sub' }, 'Capture a weakened wild creature to fill it'),
        ));
        continue;
      }
      const sp = SPECIES[c.speciesId];
      const col = elementColor(sp.element);
      const isActive = i === st.activeIndex;
      const selected = sel.partySlot === i;
      const cost = levelCost(c.level);
      const capped = c.level >= MAX_LEVEL;
      const canLevel = !capped && st.shards >= cost;
      const hpPct = Math.max(0, Math.min(100, (c.hp / Math.max(1, c.maxHp)) * 100));
      const enPct = Math.max(0, Math.min(100, (c.energy / Math.max(1, c.maxEnergy)) * 100));
      const activeBtn = el('button', {
        class: 'btn btn-sm pcard-btn', type: 'button', dataset: { act: 'make-active' },
        disabled: isActive || !c.alive,
      }, isActive ? 'In the Field' : 'Make Active');
      const lvBtn = el('button', {
        class: 'btn btn-sm btn-gold pcard-btn', type: 'button', dataset: { act: 'level-up' }, disabled: !canLevel,
      }, capped ? 'Max Level' : `Level Up · ${cost} ◈`);
      activeBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (setActiveIndex(st, i)) {
          ctx.player?.setActiveCreature?.(c);
          sfx('swap');
          renderParty();
        }
      });
      lvBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (levelUpCreature(st, c)) {
          sfx('levelUp');
          renderParty();
          const card = partyListEl.querySelector(`.pcard[data-index="${i}"]`);
          if (card) { card.classList.remove('leveled'); void card.offsetWidth; card.classList.add('leveled'); }
        }
      });
      bindSound(activeBtn, false);
      bindSound(lvBtn, false);
      const card = el('div', {
        class: `pcard${isActive ? ' active' : ''}${selected ? ' selected' : ''}${!c.alive ? ' fainted' : ''}`,
        style: { '--el': col }, dataset: { index: i, uid: c.uid },
      },
        el('div', { class: 'pcard-stripe' }),
        el('div', { class: 'pcard-head' },
          el('div', { class: 'pcard-el', html: elementIcon(sp.element, 22) }),
          el('div', { class: 'pcard-title' },
            el('div', { class: 'pcard-name-row' },
              el('span', { class: 'pcard-name' }, sp.name),
              isActive ? el('span', { class: 'pcard-badge' }, 'Active') : null,
              !c.alive ? el('span', { class: 'pcard-badge badge-faint' }, 'Fainted') : null,
            ),
            el('div', { class: 'pcard-role' }, `${ELEMENTS[sp.element].name} ${sp.roleLabel.toLowerCase()} · ${i + 1}`),
          ),
          el('div', { class: 'pcard-lv' }, el('span', {}, 'Lv'), el('b', {}, String(c.level))),
        ),
        el('div', { class: 'pcard-bars' },
          el('div', { class: 'pbar pbar-hp' },
            el('span', { class: 'pbar-label' }, 'HP'),
            el('div', { class: 'pbar-track' }, el('i', { style: { width: `${hpPct.toFixed(1)}%` } })),
            el('span', { class: 'pbar-val' }, `${Math.max(0, Math.round(c.hp))} / ${c.maxHp}`),
          ),
          el('div', { class: 'pbar pbar-en' },
            el('span', { class: 'pbar-label' }, 'Energy'),
            el('div', { class: 'pbar-track' }, el('i', { style: { width: `${enPct.toFixed(1)}%` } })),
            el('span', { class: 'pbar-val' }, `${Math.round(c.energy)} / ${c.maxEnergy}`),
          ),
        ),
        el('div', { class: 'pcard-meta' },
          el('span', { class: 'pcard-stat' }, el('b', {}, String(c.atk)), ' ATK'),
          el('span', { class: 'pcard-stat' }, el('b', {}, c.speed.toFixed(1)), ' SPD'),
          el('span', { class: 'pcard-kits' }, kitLine('e', sp.skill), kitLine('q', sp.burst)),
        ),
        el('div', { class: 'pcard-actions' }, activeBtn, lvBtn),
      );
      card.addEventListener('click', () => {
        if (sel.partySlot === i) return;
        sel.partySlot = i;
        sfx('uiHover');
        renderParty();
        updateStableBar();
      });
      partyListEl.appendChild(card);
    }
    renderStable();
  }

  function renderStable() {
    const st = store.get();
    clear(stableGridEl);
    if (!st.stable.length) {
      stableGridEl.appendChild(el('div', { class: 'stable-empty' },
        el('span', { class: 'stable-empty-ico', html: svgIcon('orb', 30) }),
        el('span', { class: 'stable-empty-title' }, 'No companions yet'),
        el('span', { class: 'stable-empty-sub' }, 'Weaken a wild creature and throw an orb — extra companions wait here.'),
      ));
    } else {
      st.stable.forEach((c) => {
        const sp = SPECIES[c.speciesId];
        const col = elementColor(sp.element);
        const selected = sel.stableUid === c.uid;
        const hpPct = Math.max(0, Math.min(100, (c.hp / Math.max(1, c.maxHp)) * 100));
        const node = el('button', {
          class: `scard${selected ? ' selected' : ''}`, type: 'button', style: { '--el': col }, dataset: { uid: c.uid },
        },
          el('span', { class: 'scard-check', html: svgIcon('check', 12) }),
          el('span', { class: 'scard-el', html: elementIcon(sp.element, 18) }),
          el('span', { class: 'scard-name' }, sp.name),
          el('span', { class: 'scard-sub' }, `${ELEMENTS[sp.element].name} · Lv ${c.level}`),
          el('span', { class: 'scard-hp' }, el('i', { style: { width: `${hpPct.toFixed(1)}%` } })),
        );
        node.addEventListener('click', () => {
          sel.stableUid = sel.stableUid === c.uid ? null : c.uid;
          sfx('uiClick');
          renderStable();
          updateStableBar();
        });
        node.addEventListener('mouseenter', () => sfx('uiHover'));
        stableGridEl.appendChild(node);
      });
    }
    updateStableBar();
  }

  function updateStableBar() {
    const st = store.get();
    const c = st.stable.find((x) => x.uid === sel.stableUid) || null;
    clear(stableInfoEl);
    if (c) {
      const sp = SPECIES[c.speciesId];
      appendInfo(stableInfoEl, sp, c);
      addBtn.disabled = false;
      addBtn.textContent = st.party.length >= PARTY_MAX ? `Replace Slot ${sel.partySlot + 1}` : 'Add to Party';
    } else {
      stableInfoEl.appendChild(el('span', { class: 'stable-info-hint' },
        st.stable.length ? 'Select a companion to bring it into your party.' : 'Your captures will appear here.'));
      addBtn.disabled = true;
      addBtn.textContent = 'Add to Party';
    }
  }
  function appendInfo(container, sp, c) {
    container.appendChild(el('span', { class: 'info-el', html: elementIcon(sp.element, 15) }));
    container.appendChild(el('span', { class: 'info-name' }, sp.name));
    container.appendChild(el('span', { class: 'info-dot' }, '·'));
    container.appendChild(el('span', { class: 'info-stat' }, `Lv ${c.level}`));
    container.appendChild(el('span', { class: 'info-dot' }, '·'));
    container.appendChild(el('span', { class: 'info-stat' }, `HP ${c.maxHp}`));
    container.appendChild(el('span', { class: 'info-dot' }, '·'));
    container.appendChild(el('span', { class: 'info-stat' }, `ATK ${c.atk}`));
  }

  addBtn.addEventListener('click', () => {
    const st = store.get();
    const idx = st.stable.findIndex((x) => x.uid === sel.stableUid);
    if (idx < 0) return;
    const incoming = st.stable[idx];
    const name = SPECIES[incoming.speciesId].name;
    if (st.party.length < PARTY_MAX) {
      st.stable.splice(idx, 1);
      st.party.push(incoming);
      if (st.party.length === 1) st.activeIndex = 0;
    } else {
      const slot = Math.max(0, Math.min(PARTY_MAX - 1, sel.partySlot));
      const outgoing = st.party[slot];
      st.party[slot] = incoming;
      st.stable.splice(idx, 1);
      st.stable.push(outgoing);
    }
    sel.stableUid = null;
    sfx('swap');
    store.emit('partyChanged', st);
    ctx.player?.syncActiveCreature?.();
    renderParty();
  });

  screens.party = partyScreen;

  // =====================================================================
  // PAUSE
  // =====================================================================
  const muteLabel = el('span', {}, 'Sound: On');
  const resumeBtn = el('button', { class: 'btn btn-gold pause-btn', type: 'button', dataset: { action: 'resume' } },
    el('span', { html: svgIcon('play', 15) }), el('span', {}, 'Resume'));
  resumeBtn.addEventListener('click', () => ctx.goMode('playing'));
  const muteBtn = el('button', { class: 'btn btn-quiet pause-btn', type: 'button', dataset: { action: 'mute' } },
    el('span', { html: svgIcon('sound', 15) }), muteLabel);
  muteBtn.addEventListener('click', () => {
    const muted = ctx.toggleMute ? ctx.toggleMute() : false;
    setText(muteLabel, muted ? 'Sound: Off' : 'Sound: On');
    muteBtn.classList.toggle('is-muted', !!muted);
  });
  const titleBtn = el('button', { class: 'btn btn-quiet pause-btn pause-btn-quiet', type: 'button', dataset: { action: 'to-title' } },
    el('span', { html: svgIcon('home', 15) }), el('span', {}, 'Return to Title'));
  titleBtn.addEventListener('click', () => ctx.resetJourney());
  [resumeBtn, muteBtn, titleBtn].forEach((b) => bindSound(b));

  const pauseScreen = el('section', { class: 'screen screen-pause', dataset: { screen: 'pause' } },
    el('div', { class: 'pause-panel glass' },
      el('header', { class: 'pause-head' },
        el('div', { class: 'kicker' }, 'Journey paused'),
        el('h2', { class: 'screen-title-lg' }, 'Paused'),
        el('p', { class: 'screen-sub' }, 'The wilds wait. Time stands still while this menu is open.'),
      ),
      el('div', { class: 'pause-actions' }, resumeBtn, muteBtn, titleBtn),
      controlsBlock('controls pause-controls', ctx),
    ),
  );
  screens.pause = pauseScreen;

  // =====================================================================
  // TRAVEL
  // =====================================================================
  const travelList = el('div', { class: 'travel-list' });
  const travelCloseBtn = el('button', { class: 'btn btn-quiet btn-sm', type: 'button', dataset: { action: 'cancel-travel' } }, 'Cancel');
  travelCloseBtn.addEventListener('click', () => ctx.goMode('playing'));
  bindSound(travelCloseBtn);
  const travelScreen = el('section', { class: 'screen screen-travel', dataset: { screen: 'travel' } },
    el('div', { class: 'travel-panel glass' },
      el('header', { class: 'travel-head' },
        el('span', { class: 'travel-ico', html: svgIcon('beacon', 22) }),
        el('div', {},
          el('div', { class: 'kicker' }, 'Rest at Beacon'),
          el('h2', { class: 'screen-title-md' }, 'Travel Aetheria'),
          el('p', { class: 'screen-sub' }, 'Your party is restored at every beacon. Choose where to appear.'),
        ),
      ),
      travelList,
      el('div', { class: 'travel-foot' }, travelCloseBtn),
    ),
  );
  screens.travel = travelScreen;

  function renderTravel() {
    const st = store.get();
    clear(travelList);
    const wo = ctx.worldObjects;
    const awake = (wo?.beacons || []).filter((b) => st.beacons[b.id]);
    if (!awake.length) {
      travelList.appendChild(el('div', { class: 'travel-empty' }, 'No beacons awakened yet.'));
      return;
    }
    for (const b of awake) {
      const reg = REGION_BY_ID[b.regionId];
      const col = b.color || elementColor(b.element);
      const btn = el('button', { class: 'btn btn-gold btn-sm travel-go', type: 'button', dataset: { beacon: b.id } },
        el('span', {}, 'Travel'));
      btn.addEventListener('click', () => {
        wo.travelTo(b.id);
        ctx.goMode('playing');
      });
      bindSound(btn);
      travelList.appendChild(el('div', { class: 'travel-row', style: { '--el': col } },
        el('span', { class: 'travel-row-el', html: elementIcon(b.element, 20) }),
        el('div', { class: 'travel-row-text' },
          el('div', { class: 'travel-row-name' }, b.name),
          el('div', { class: 'travel-row-sub' }, `${ELEMENTS[b.element]?.name || ''} wilds · ${reg?.blurb || 'Awakened beacon'}`)),
        btn,
      ));
    }
  }
  screens.travel = travelScreen;

  // =====================================================================
  // REVIVE
  // =====================================================================
  const reviveWhere = el('span', { class: 'revive-where' });
  const reviveBtn = el('button', { class: 'btn btn-gold btn-lg revive-btn', type: 'button', dataset: { action: 'revive' } },
    el('span', { html: svgIcon('beacon', 18) }), el('span', {}, 'Revive at Last Beacon'));
  reviveBtn.addEventListener('click', () => ctx.reviveAtBeacon());
  bindSound(reviveBtn);
  const reviveScreen = el('section', { class: 'screen screen-revive', dataset: { screen: 'revive' } },
    el('div', { class: 'revive-shade' }),
    el('div', { class: 'revive-content' },
      el('div', { class: 'revive-crest', html: svgIcon('heart', 34) }),
      el('div', { class: 'kicker' }, 'The bond endures'),
      el('h2', { class: 'revive-title' }, 'Your Bond Falters…'),
      el('p', { class: 'revive-sub' }, 'Your companions fall, but the beacons remember you. Rise again in their light — your party will be restored.'),
      reviveBtn,
      el('div', { class: 'revive-dest' }, 'Return to ', reviveWhere),
    ),
  );
  screens.revive = reviveScreen;

  root.append(titleScreen, starterScreen, partyScreen, pauseScreen, travelScreen, reviveScreen);

  // =====================================================================
  // Mode sync + refresh
  // =====================================================================
  const MODE_SCREEN = { title: 'title', starterSelect: 'starter', partyMenu: 'party', pause: 'pause', travel: 'travel', revive: 'revive' };

  function syncMode(mode) {
    for (const [k, node] of Object.entries(screens)) {
      const on = MODE_SCREEN[mode] === k;
      node.dataset.active = on ? 'true' : 'false';
      node.setAttribute('aria-hidden', on ? 'false' : 'true');
    }
    root.dataset.mode = mode;
    if (MODE_SCREEN[mode] === 'starter') buildStarters();
    if (mode === 'partyMenu') { sel.partySlot = store.get().activeIndex; sel.stableUid = null; renderParty(); }
    if (mode === 'travel') renderTravel();
    if (mode === 'revive') {
      const r = store.get().respawn;
      const reg = REGION_BY_ID[regionAt(r.x, r.z)];
      setText(reviveWhere, reg ? `the ${reg.name} Beacon` : 'the last Beacon');
    }
    if (mode === 'pause') {
      const muted = !!ctx.audio?.muted;
      setText(muteLabel, muted ? 'Sound: Off' : 'Sound: On');
      muteBtn.classList.toggle('is-muted', muted);
    }
  }

  function refresh() {
    const mode = store.get().mode;
    if (mode === 'partyMenu') renderParty();
    else if (mode === 'travel') renderTravel();
    else if (mode === 'revive') syncMode('revive');
  }

  store.on('modeChanged', ({ mode }) => syncMode(mode));

  function openTravel(beaconId) {
    travelBeaconId = beaconId || null;
    ctx.goMode('travel');
    return true;
  }
  function closeTravel() { ctx.goMode('playing'); }

  return {
    root, syncMode, refresh, openTravel, closeTravel, renderParty, renderTravel,
    get travelBeaconId() { return travelBeaconId; },
  };
}
