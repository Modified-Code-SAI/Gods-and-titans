// War Council (24 persistent upgrades + 3-slot Legendary Chapter Relics + Star Milestone Chests)
// and Mythic Codex (20 unlockable War of the Ten Heavens lore chronicles), embedded inside the
// Campaign War Room (src/ui/menu-campaign.js).
import { h, setChildren } from './menu-dom.js';
import {
  STAR_MILESTONES, WAR_COUNCIL_BRANCHES, WAR_COUNCIL_UPGRADES, WAR_COUNCIL_BY_ID,
  CHAPTER_RELICS, CHAPTER_RELIC_BY_ID, MAX_EQUIPPED_RELICS, getBoon, boonStartBonus,
} from '../data/progression.js';
import { CHAPTER_BY_ID } from '../data/campaign.js';
import { CODEX_ENTRIES, isCodexUnlocked, codexStats } from '../data/saga-lore.js';
import {
  getProgression, totalStars, canPurchaseUpgrade, purchaseUpgrade,
  unlockedRelicIds, toggleEquipRelic, activeCampaignBoons,
} from '../game/progression.js';
import { recordProgression } from '../game/career.js';
import { pantheonEmblem } from './menu-pantheons.js';
import { sfx } from '../audio/sfx.js';

const fmt = (n) => Math.round(n || 0).toLocaleString('en-US');

/** Aggregate active War Council & Chapter Relic bonuses into concise empire-wide chips. */
export function activeEmpireBonuses(state) {
  const ids = activeCampaignBoons(state);
  if (!ids.length) return [];
  const start = boonStartBonus(ids);
  const pcts = new Map();
  const flats = new Map();
  const addPct = (k, v) => pcts.set(k, (pcts.get(k) || 0) + v);
  const addFlat = (k, v) => flats.set(k, (flats.get(k) || 0) + v);
  let carryG = 0;
  let carryW = 0;
  for (const id of ids) {
    const b = getBoon(id);
    if (!b || !Array.isArray(b.effects)) continue;
    for (const ef of b.effects) {
      const amt = ef.amount || 0;
      if (ef.type === 'unit') {
        if (ef.stat === 'armor' || ef.stat === 'regen') addFlat(`u:${ef.stat}`, amt);
        else addPct(`u:${ef.stat}`, amt);
      } else if (ef.type === 'carry') {
        if (ef.resource === 'g') carryG += amt;
        else if (ef.resource === 'w') carryW += amt;
        else { carryG += amt; carryW += amt; }
      } else if (ef.type === 'building') {
        if (ef.stat === 'faith') {
          if (ef.building === 'shrine' || ef.building === '*') addPct('b:faith', amt);
        } else if (ef.stat === 'armor') {
          addFlat('b:armor', amt);
        } else if (ef.stat === 'range') {
          addFlat('b:towerRange', amt);
        } else if (ef.stat === 'hp') {
          if (ef.building === 'town_center' || ef.building === '*') addFlat('b:tcHp', amt);
        } else if (ef.stat === 'pop') {
          if (ef.building === 'house' || ef.building === '*') addFlat('b:housePop', amt);
        } else if (ef.stat === 'damage' || ef.stat === 'train') {
          addPct(`b:${ef.stat}`, amt);
        }
      } else if (ef.type === 'perk') {
        if (ef.stat === 'sacrifice') addFlat('p:sacrifice', amt);
        else addPct(`p:${ef.stat}`, amt);
      } else if (ef.type === 'godLevel') {
        addFlat('godLevel', amt);
      } else {
        addPct(ef.type, amt);
      }
    }
  }
  const chips = [];
  if (start.gold > 0) chips.push(['💰', `+${fmt(start.gold)} Start Gold`]);
  if (start.wood > 0) chips.push(['🌲', `+${fmt(start.wood)} Start Wood`]);
  if (start.faith > 0) chips.push(['✨', `+${fmt(start.faith)} Start Faith`]);
  const PCT_LABELS = [
    ['u:damage', '⚔️', '+', 'Unit Damage'],
    ['u:hp', '🔰', '+', 'Unit Health'],
    ['u:speed', '👣', '+', 'Move Speed'],
    ['work', '⛏️', '+', 'Work Speed'],
    ['chop', '🌲', '+', 'Chop Speed'],
    ['b:faith', '🙏', '+', 'Faith Rate'],
    ['b:train', '🥁', '+', 'Train Speed'],
    ['p:buildSpeed', '🔨', '+', 'Build Speed'],
    ['p:techSpeed', '📜', '+', 'Tech Speed'],
    ['b:damage', '🗼', '+', 'Tower Damage'],
    ['p:cooldown', '⚡', '-', 'Ability CD'],
    ['p:revive', '🌠', '-', 'Revive Cost'],
    ['p:plunder', '💰', '+', 'Plunder'],
  ];
  for (const [k, ico, sign, label] of PCT_LABELS) {
    const v = Math.round((pcts.get(k) || 0) * 100);
    if (v > 0) chips.push([ico, `${sign}${v}% ${label}`]);
  }
  const uArmor = flats.get('u:armor') || 0;
  if (uArmor > 0) chips.push(['🛡️', `+${Math.round(uArmor * 10) / 10} Unit Armor`]);
  const uRegen = flats.get('u:regen') || 0;
  if (uRegen > 0) chips.push(['💖', `+${Math.round(uRegen * 10) / 10} HP/s Regen`]);
  const carry = Math.max(carryG, carryW);
  if (carry > 0) chips.push(['🛒', `+${Math.round(carry)} Carry`]);
  const bArmor = flats.get('b:armor') || 0;
  if (bArmor > 0) chips.push(['🧱', `+${Math.round(bArmor)} Bldg Armor`]);
  const tRange = flats.get('b:towerRange') || 0;
  if (tRange > 0) chips.push(['🔭', `+${Math.round(tRange)} Tower Range`]);
  const tcHp = flats.get('b:tcHp') || 0;
  if (tcHp > 0) chips.push(['🏛️', `+${fmt(tcHp)} TC HP`]);
  const hPop = flats.get('b:housePop') || 0;
  if (hPop > 0) chips.push(['🏠', `+${Math.round(hPop)} House Pop`]);
  const gLv = flats.get('godLevel') || 0;
  if (gLv > 0) chips.push(['🌟', `+${Math.round(gLv)} God Level`]);
  const sac = flats.get('p:sacrifice') || 0;
  if (sac > 0) chips.push(['✨', `+${Math.round(sac * 10) / 10} Kill Faith`]);
  return chips;
}

/**
 * Render the War Council view (Star Milestones, 3-Slot Chapter Relics, and 4-Branch Skill Tree).
 * @param {{ onChanged?: () => void }} [opts]
 */
export function renderWarCouncil({ onChanged = null } = {}) {
  const root = h('div.mw-wc');
  let lastForgedId = null;

  function rebuild() {
    const state = getProgression();
    const stars = totalStars(state);
    const unlockedRelics = new Set(unlockedRelicIds(state));
    const equipped = new Set(state.equippedRelics || []);
    const ownedCount = Object.keys(state.upgrades || {}).length;

    // 1) Star Milestone Chests Track
    const nextMs = STAR_MILESTONES.find((m) => stars < m.stars);
    const msRow = h('div.mw-wc-milestones', STAR_MILESTONES.map((m) => {
      const done = stars >= m.stars || !!(state.claimedMilestones && state.claimedMilestones[m.id]);
      return h('div.mw-wc-ms', { class: done ? 'is-done' : '', title: `${m.name}: reach ${m.stars} Campaign Stars for ${m.reward}` },
        h('span.mw-wc-ms-ico', done ? '✅' : m.icon),
        h('b.mw-wc-ms-stars', `${m.stars}★`),
        h('span.mw-wc-ms-rew', `+${fmt(m.favor)}`));
    }));

    // 2) Legendary Chapter Relics (3-Slot Active Loadout Deck + 10-Relic Gallery)
    const equippedIds = (state.equippedRelics || []).filter((id) => unlockedRelics.has(id) && CHAPTER_RELIC_BY_ID[id]);
    const availableToAuto = [...unlockedRelics].filter((id) => !equipped.has(id));
    const slotsRow = h('div.mw-wc-slots', Array.from({ length: MAX_EQUIPPED_RELICS }, (_, idx) => {
      const rid = equippedIds[idx];
      const rel = rid ? CHAPTER_RELIC_BY_ID[rid] : null;
      if (rel) {
        return h('button.mw-wc-slot.is-filled', {
          type: 'button',
          title: `${rel.name} — ${rel.description} (Click to unequip)`,
          onclick: () => {
            const res = toggleEquipRelic(rel.id);
            if (res.ok) {
              sfx.play('click');
              rebuild();
              if (onChanged) onChanged();
            }
          },
        },
        h('span.mw-wc-slot-ico', rel.icon),
        h('span.mw-wc-slot-text',
          h('small', `Slot ${idx + 1} · Active`),
          h('b', rel.name)),
        h('span.mw-wc-slot-x', { 'aria-hidden': 'true' }, '×'));
      }
      return h('div.mw-wc-slot.is-empty',
        h('span.mw-wc-slot-ico', '💎'),
        h('span.mw-wc-slot-text',
          h('small', `Slot ${idx + 1} · Empty`),
          h('span', availableToAuto.length ? 'Pick a relic below' : 'Unlock relics via Campaign')));
    }));

    const autoEquipBtn = equippedIds.length < MAX_EQUIPPED_RELICS && availableToAuto.length > 0
      ? h('button.mw-btn.mw-btn--small.mw-btn--ghost.mw-wc-auto-btn', {
        type: 'button',
        onclick: () => {
          let added = 0;
          for (const rid of availableToAuto) {
            if (equippedIds.length + added >= MAX_EQUIPPED_RELICS) break;
            if (toggleEquipRelic(rid).ok) added++;
          }
          if (added > 0) {
            sfx.play('boon');
            rebuild();
            if (onChanged) onChanged();
          }
        },
      }, '✨ Auto-Equip')
      : null;

    const relicCards = CHAPTER_RELICS.map((r) => {
      const open = unlockedRelics.has(r.id);
      const isEq = equipped.has(r.id);
      const ch = r.unlockChapter ? CHAPTER_BY_ID[r.unlockChapter] : null;
      const lockText = r.unlockMissions
        ? `Win ${r.unlockMissions} Campaign mission to unlock`
        : ch ? `Complete ${ch.chapter}: ${ch.title} to unlock` : 'Locked';
      const btn = h('button.mw-wc-relic', {
        type: 'button',
        class: [open ? 'is-open' : 'is-locked', isEq ? 'is-equipped' : ''].join(' '),
        disabled: !open,
        title: open ? (isEq ? 'Click to unequip this relic' : `Click to equip (up to ${MAX_EQUIPPED_RELICS} active)`) : lockText,
        onclick: () => {
          const res = toggleEquipRelic(r.id);
          if (res.ok) {
            sfx.play(res.equipped ? 'boon' : 'click');
            rebuild();
            if (onChanged) onChanged();
          } else {
            sfx.play('error');
          }
        },
      },
      h('span.mw-wc-relic-ico', open ? r.icon : '🔒'),
      h('span.mw-wc-relic-body',
        h('span.mw-wc-relic-head',
          h('b', r.name),
          isEq ? h('span.mw-wc-badge.is-eq', 'Equipped') : open ? h('span.mw-wc-badge', 'Click to equip') : null),
        h('small.mw-wc-relic-desc', open ? r.description : lockText)));
      return btn;
    });

    // 3) 4-Branch War Council Skill Tree (24 Upgrades)
    const branches = WAR_COUNCIL_BRANCHES.map((br) => {
      const ups = WAR_COUNCIL_UPGRADES.filter((u) => u.branch === br.id);
      const doneInBranch = ups.filter((u) => !!state.upgrades[u.id]).length;
      const complete = doneInBranch >= ups.length;
      return h('section.mw-wc-branch', { class: complete ? 'is-complete' : '' },
        h('header.mw-wc-branch-head',
          h('span.mw-wc-branch-ico', br.icon),
          h('div.mw-wc-branch-titles',
            h('h4.mw-wc-branch-name', br.name),
            h('p.mw-wc-branch-desc', br.desc)),
          h('span.mw-wc-branch-prog', { class: complete ? 'is-complete' : '' }, `${doneInBranch}/${ups.length}`)),
        h('div.mw-wc-nodes', ups.map((u) => {
          const owned = !!state.upgrades[u.id];
          const canBuy = canPurchaseUpgrade(u.id, state).ok;
          const req = u.requires ? WAR_COUNCIL_BY_ID[u.requires] : null;
          const reqMet = !req || !!state.upgrades[req.id];
          const justForged = owned && u.id === lastForgedId;
          const stateCls = `${owned ? 'is-owned' : canBuy ? 'is-ready' : reqMet ? 'is-short' : 'is-locked'}${justForged ? ' is-just-forged' : ''}`;
          const footText = owned
            ? '✅ Forged'
            : !reqMet
              ? `🔒 Requires ${req.name}`
              : `✨ ${fmt(u.cost)} Favor`;
          return h('button.mw-wc-node', {
            type: 'button',
            class: stateCls,
            disabled: !canBuy,
            title: owned ? `${u.name} (Active in Campaign & Trial)` : u.description,
            onclick: () => {
              const res = purchaseUpgrade(u.id);
              if (res.ok) {
                lastForgedId = u.id;
                const stNow = getProgression();
                recordProgression({ upgrades: Object.keys(stNow.upgrades || {}).length, stars: totalStars(stNow) });
                sfx.play('forge');
                rebuild();
                if (onChanged) onChanged();
              } else {
                sfx.play('error');
              }
            },
          },
          h('div.mw-wc-node-top',
            h('span.mw-wc-node-ico', u.icon),
            h('span.mw-wc-node-tier', `Tier ${u.tier}`),
            h('span.mw-wc-node-cost', footText)),
          h('div.mw-wc-node-name', u.name),
          h('div.mw-wc-node-desc', u.description));
        })));
    });

    // Next recommended affordable upgrade quick-action callout
    const readyList = WAR_COUNCIL_UPGRADES.filter((u) => canPurchaseUpgrade(u.id, state).ok);
    const rec = readyList[0] || null;
    const recCard = rec ? h('div.mw-wc-rec',
      h('span.mw-wc-rec-ico', rec.icon),
      h('div.mw-wc-rec-body',
        h('span.mw-wc-rec-kicker', `Ready to Forge (${readyList.length} upgrade${readyList.length === 1 ? '' : 's'} affordable)`),
        h('b.mw-wc-rec-name', `${rec.name} — ${rec.description}`)),
      h('button.mw-btn.mw-btn--small.mw-btn--primary.mw-wc-rec-btn', {
        type: 'button',
        onclick: () => {
          const res = purchaseUpgrade(rec.id);
          if (res.ok) {
            lastForgedId = rec.id;
            const stNow = getProgression();
            recordProgression({ upgrades: Object.keys(stNow.upgrades || {}).length, stars: totalStars(stNow) });
            sfx.play('forge');
            rebuild();
            if (onChanged) onChanged();
          } else {
            sfx.play('error');
          }
        },
      }, `⚒️ Forge (${fmt(rec.cost)} ✨)`)) : null;

    const empireChips = activeEmpireBonuses(state);
    const empireStrip = empireChips.length ? h('div.mw-wc-bonuses',
      h('span.mw-wc-bonuses-lbl', 'Active Empire Bonuses:'),
      ...empireChips.map(([ico, text]) => h('span.mw-wc-bonus-chip', h('i', ico), h('span', text)))) : null;

    setChildren(root,
      h('div.mw-wc-intro',
        h('div.mw-wc-summary',
          h('span.mw-wc-pill.is-favor', h('i', '✨'), h('b', `${fmt(state.favor)} Divine Favor`)),
          h('span.mw-wc-pill', h('i', '⚒️'), h('b', `${ownedCount} / ${WAR_COUNCIL_UPGRADES.length} Forged`)),
          h('span.mw-wc-pill', h('i', '💎'), h('b', `${equipped.size} / ${MAX_EQUIPPED_RELICS} Relics Equipped`)),
          h('span.mw-wc-pill', h('i', '⭐'), h('b', `${stars} / 150 Stars`))),
        h('p.mw-hint', 'Spend Divine Favor earned from battles, mission stars, and level-ups to permanently empower your forces in Campaign, Trial & Ascension Skirmishes.'),
        empireStrip,
        recCard),
      h('div.mw-wc-section',
        h('div.mw-wc-sec-head',
          h('h3.mw-label', 'Star Milestone Chests'),
          h('span.mw-wc-sec-sub', nextMs ? `${nextMs.stars - stars} more star${nextMs.stars - stars === 1 ? '' : 's'} to ${nextMs.name} (${nextMs.reward})` : 'All Star Milestones Claimed!')),
        msRow),
      h('div.mw-wc-section',
        h('div.mw-wc-sec-head',
          h('h3.mw-label', 'Divine Forge — War Council Upgrades'),
          h('span.mw-wc-sec-sub', 'Permanent blessings across four pillars of war.')),
        h('div.mw-wc-branches', ...branches)),
      h('div.mw-wc-section',
        h('div.mw-wc-sec-head',
          h('h3.mw-label', `Legendary Chapter Relics (${equipped.size}/${MAX_EQUIPPED_RELICS} active)`),
          h('div.mw-wc-sec-actions',
            h('span.mw-wc-sec-sub', 'Equip up to three ancient relics to shape your battle loadout.'),
            autoEquipBtn)),
        slotsRow,
        h('div.mw-wc-relics', ...relicCards)));
  }

  rebuild();
  return root;
}

/**
 * Render the Mythic Codex lore archive (20 chronicles of The War of the Ten Heavens).
 * @param {{ progress: object }} opts
 */
export function renderCodex({ progress }) {
  const stats = codexStats(progress);
  let filter = 'all';
  let visible = CODEX_ENTRIES.slice();
  let active = visible.find((e) => isCodexUnlocked(e, progress)) || visible[0];
  const reader = h('article.mw-codex-reader');
  const list = h('div.mw-codex-list');
  const filtersEl = h('div.mw-codex-filters');
  const buttons = new Map();

  function showEntry(entry) {
    active = entry;
    for (const [id, b] of buttons) b.classList.toggle('is-selected', id === entry.id);
    const unlocked = isCodexUnlocked(entry, progress);
    const ch = CHAPTER_BY_ID[entry.chapter];
    const chPan = ch && ch.missions && ch.missions[0] && ch.missions[0].players && ch.missions[0].players[0] ? ch.missions[0].players[0].pantheon : null;
    const chEmblem = chPan ? `${pantheonEmblem(chPan)} ` : '';
    const idx = visible.indexOf(entry);
    const prev = idx > 0 ? visible[idx - 1] : null;
    const next = idx >= 0 && idx < visible.length - 1 ? visible[idx + 1] : null;
    setChildren(reader,
      h('div.mw-codex-kicker', `${chEmblem}${ch ? `${ch.chapter}: ${ch.title}` : 'Chronicle'} · ${entry.kind === 'prologue' ? 'Chapter Prologue' : 'Secret Chronicle'}`),
      h('h3.mw-codex-title', h('span.mw-codex-ico', unlocked ? entry.icon : '🔒'), ' ', unlocked ? entry.title : 'Sealed Chronicle'),
      h('p.mw-codex-sub', unlocked ? entry.subtitle : (entry.kind === 'prologue'
        ? `Unlock ${ch ? ch.chapter : 'this chapter'} to read this chronicle.`
        : `Conquer all five missions of ${ch ? `${ch.chapter}: ${ch.title}` : 'this chapter'} to unseal this secret chronicle.`)),
      unlocked ? h('p.mw-codex-body', entry.text) : h('p.mw-codex-locked-msg', 'The ink of this tablet remains sealed until your banners triumph in battle.'),
      h('div.mw-codex-nav',
        h('button.mw-btn.mw-btn--small.mw-btn--ghost', { type: 'button', disabled: !prev, onclick: () => { if (prev) { sfx.play('click'); showEntry(prev); } } }, '‹ Previous'),
        h('span.mw-codex-pos', `${idx >= 0 ? idx + 1 : 1} / ${visible.length}`),
        h('button.mw-btn.mw-btn--small.mw-btn--ghost', { type: 'button', disabled: !next, onclick: () => { if (next) { sfx.play('click'); showEntry(next); } } }, 'Next ›')));
  }

  function rebuildList() {
    visible = CODEX_ENTRIES.filter((e) => {
      if (filter === 'unlocked') return isCodexUnlocked(e, progress);
      if (filter === 'prologue') return e.kind === 'prologue';
      if (filter === 'chronicle') return e.kind === 'chronicle';
      return true;
    });
    if (!visible.length) visible = CODEX_ENTRIES.slice();
    if (!visible.includes(active)) active = visible[0];
    buttons.clear();
    list.textContent = '';
    for (const entry of visible) {
      const unlocked = isCodexUnlocked(entry, progress);
      const b = h('button.mw-codex-item', {
        type: 'button',
        class: unlocked ? 'is-open' : 'is-locked',
        onclick: () => { sfx.play('click'); showEntry(entry); },
      },
      h('span.mw-codex-item-ico', unlocked ? entry.icon : '🔒'),
      h('span.mw-codex-item-text',
        h('b', unlocked ? entry.title : 'Sealed Chronicle'),
        h('small', unlocked ? entry.subtitle : (entry.kind === 'prologue' ? 'Unlocks with chapter' : 'Conquer chapter to unseal'))));
      buttons.set(entry.id, b);
      list.appendChild(b);
    }
    const defs = [
      ['all', `All (${CODEX_ENTRIES.length})`],
      ['unlocked', `Unsealed (${stats.unlocked})`],
      ['prologue', 'Prologues (10)'],
      ['chronicle', 'Secret Chronicles (10)'],
    ];
    setChildren(filtersEl, defs.map(([id, label]) => h('button.mw-chip-btn', {
      type: 'button',
      class: filter === id ? 'is-active' : '',
      onclick: () => { filter = id; sfx.play('click'); rebuildList(); },
    }, label)));
    showEntry(active);
  }

  rebuildList();

  const codexPct = Math.round((stats.unlocked / Math.max(1, stats.total)) * 100);
  return h('div.mw-codex',
    h('div.mw-codex-head',
      h('div.mw-codex-prog',
        h('span.mw-wc-pill', h('i', '📜'), h('b', `${stats.unlocked} / ${stats.total} Chronicles Unsealed`)),
        h('div.mw-codex-bar', { title: `${codexPct}% of the War of the Ten Heavens archive unsealed` },
          h('i.mw-codex-bar-fill', { style: { width: `${codexPct}%` } }))),
      filtersEl),
    h('div.mw-codex-grid', list, reader));
}
