// Staged Post-Match Dopamine Reward Ceremony (Wave 4):
// Renders animated 1–3 Star Mission Mastery reveal (with crystal chimes), Commander Level XP bar
// with LEVEL UP burst, Pantheon Mastery progress, itemized Divine Favor payout, Star Milestone
// chests, newly unlocked Legendary Chapter Relics, and a direct War Council shortcut!
import { el } from './hud-dom.js';
import { sfx } from '../audio/sfx.js';
import { PANTHEONS } from '../data/index.js';
import { LEVEL_UP_FAVOR, MASTERY_UP_FAVOR, WAR_COUNCIL_UPGRADES } from '../data/progression.js';
import { getProgression, canPurchaseUpgrade } from '../game/progression.js';
import { pantheonEmblem } from './menu-pantheons.js';

const fmt = (n) => Math.round(n || 0).toLocaleString('en-US');

/**
 * Build the staged post-match reward ceremony card for hud-overlays.js `showGameOver`.
 * @param {object|null} rw payload returned by `claimMatchRewards(...)`
 * @param {{ onWarCouncil?: () => void }} [opts]
 * @returns {{ node: HTMLElement, cleanup: () => void }|null}
 */
export function buildRewardCeremony(rw, { onWarCouncil = null } = {}) {
  if (!rw || (!rw.xpGained && !rw.favorGained && !rw.stars)) return null;
  const timers = [];
  const after = (ms, fn) => {
    const id = setTimeout(fn, ms);
    timers.push(id);
  };
  const prog = getProgression();

  // 1) Mission Mastery Stars (1..3 staggered reveal with crystal chimes!)
  let starsEl = null;
  if (rw.stars) {
    const starNodes = [1, 2, 3].map((n) => {
      const earned = n <= rw.stars.stars;
      const s = el('span', `hud-rw-star${earned ? ' is-earned' : ' is-dim'}`, earned ? '★' : '☆');
      if (earned) {
        after(220 + (n - 1) * 260, () => {
          s.classList.add('is-lit');
          sfx.play('star', { volume: 0.75 + n * 0.08 });
        });
      }
      return s;
    });
    const critNodes = (rw.stars.criteria || []).map((c) => el('span', `hud-rw-crit${c.earned ? ' is-ok' : ''}`,
      el('i', null, c.earned ? '✅' : '⏳'),
      el('b', null, c.label),
      el('small', null, c.detail)));
    starsEl = el('div', 'hud-rw-stars-box',
      el('div', 'hud-rw-stars-row', ...starNodes),
      el('div', 'hud-rw-stars-label', `${rw.stars.stars} / 3 Mission Mastery Stars${rw.newStars > 0 ? ` (+${rw.newStars} new!)` : ''}`),
      el('div', 'hud-rw-criteria', ...critNodes));
  }

  // 2) Commander Level + Animated XP Bar
  const rank = rw.nextRank;
  const prevP = Math.round((rw.prevRank ? rw.prevRank.progress : 0) * 100);
  const afterP = Math.round((rank ? rank.progress : 0) * 100);
  const xpFill = el('i', 'hud-rw-bar-fill');
  xpFill.style.width = `${rw.levelsGained > 0 ? 0 : prevP}%`;
  after(320, () => {
    xpFill.style.width = `${afterP}%`;
    if (rw.levelsGained > 0) sfx.play('milestone', { volume: 0.85 });
  });
  const levelBonusFavor = (rw.levelsGained || 0) * LEVEL_UP_FAVOR;
  const cmdBlock = rank ? el('div', 'hud-rw-xp',
    el('div', 'hud-rw-xp-head',
      el('span', 'hud-rw-lv', `Lv. ${rank.level}`),
      el('span', 'hud-rw-rank-title', rank.title),
      rw.levelsGained > 0 ? el('span', 'hud-rw-lvup', `LEVEL UP! +${fmt(levelBonusFavor)} Favor`) : null,
      el('span', 'hud-rw-gain', `+${fmt(rw.xpGained)} XP`)),
    el('div', 'hud-rw-bar', xpFill),
    el('div', 'hud-rw-xp-foot', !rank.max ? `${fmt(rank.into)} / ${fmt(rank.need)} XP to Lv. ${rank.level + 1}` : 'Maximum Commander Rank Achieved')) : null;

  // 3) Pantheon Mastery chip
  let panBlock = null;
  if (rw.pantheon && rw.nextMastery && rw.pantheonXpGained > 0) {
    const pan = PANTHEONS[rw.pantheon];
    const pFill = el('i', 'hud-rw-bar-fill is-pan');
    pFill.style.width = `${Math.round(rw.nextMastery.progress * 100)}%`;
    const mBonus = (rw.masteryGained || 0) * MASTERY_UP_FAVOR;
    panBlock = el('div', 'hud-rw-pan',
      el('div', 'hud-rw-pan-head',
        el('span', 'hud-rw-pan-ico', pantheonEmblem(rw.pantheon)),
        el('b', null, `${pan ? pan.name : rw.pantheon} Mastery Lv. ${rw.nextMastery.level}`),
        el('span', 'hud-rw-pan-sub', rw.nextMastery.title),
        rw.masteryGained > 0 ? el('span', 'hud-rw-lvup', `MASTERY UP! +${fmt(mBonus)} Favor`) : null,
        el('span', 'hud-rw-gain', `+${fmt(rw.pantheonXpGained)} XP`)),
      el('div', 'hud-rw-bar is-thin', pFill));
  }

  // 4) Divine Favor Payout Breakdown + Milestones + Newly Unlocked Chapter Relics
  const favorChips = (rw.lines || []).filter((l) => l.favor !== 0 || l.xp !== 0).map((l) => el('span', 'hud-rw-chip',
    el('span', null, l.label),
    l.favor ? el('b', null, `${l.favor > 0 ? '+' : ''}${fmt(l.favor)} ✨`) : null));
  const milestoneNodes = (rw.unlockedMilestones || []).map((m) => el('div', 'hud-rw-banner is-chest',
    el('span', 'hud-rw-banner-ico', m.icon || '🏆'),
    el('span', null, el('b', null, `Star Milestone Chest: ${m.name}! `), `${m.stars}★ reached — ${m.reward}`)));
  const relicNodes = (rw.newlyUnlockedRelics || []).map((r) => {
    if (!r) return null;
    const equipped = Array.isArray(prog.equippedRelics) && prog.equippedRelics.includes(r.id);
    return el('div', 'hud-rw-banner is-relic',
      el('span', 'hud-rw-banner-ico', r.icon || '💎'),
      el('span', null, el('b', null, `Legendary Relic Unlocked: ${r.name}! `), `${r.description}${equipped ? ' (Auto-equipped for your next mission!)' : ''}`));
  }).filter(Boolean);

  // Can the player afford a War Council upgrade right now?
  const affordable = WAR_COUNCIL_UPGRADES.filter((u) => canPurchaseUpgrade(u.id, prog).ok).length;
  let ctaBtn = null;
  if (typeof onWarCouncil === 'function') {
    ctaBtn = el('button', `mw-btn mw-btn--small${affordable > 0 ? ' mw-btn--primary' : ' mw-btn--ghost'} hud-rw-wc-btn`,
      affordable > 0 ? `⚒️ War Council (${affordable} upgrade${affordable === 1 ? '' : 's'} ready!)` : '⚒️ Open War Council');
    ctaBtn.type = 'button';
    ctaBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      sfx.play('click');
      onWarCouncil();
    });
  }

  const favorBar = el('div', 'hud-rw-favor',
    el('div', 'hud-rw-favor-main',
      el('span', 'hud-rw-favor-ico', '✨'),
      el('b', 'hud-rw-favor-gain', `+${fmt(rw.favorGained)} Divine Favor`),
      el('span', 'hud-rw-favor-bal', `Treasury: ${fmt(rw.favorBalance)} Favor`)),
    ctaBtn);

  const node = el('section', 'hud-rewards',
    el('div', 'hud-rw-head', 'Campaign & Commander Spoils'),
    starsEl,
    cmdBlock,
    panBlock,
    favorBar,
    favorChips.length ? el('div', 'hud-rw-chips', ...favorChips) : null,
    ...milestoneNodes,
    ...relicNodes);

  return {
    node,
    cleanup() {
      for (const id of timers) clearTimeout(id);
      timers.length = 0;
    },
  };
}
