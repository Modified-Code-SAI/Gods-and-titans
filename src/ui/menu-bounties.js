// War Room "Bounties & Mastery" tab (Cycle 2):
// 1. Three active repeatable Mythic Contracts with progress bars, Swap button, and glowing
//    Claim Favor + XP CTA that rotates in a fresh contract live with forge audio feedback.
// 2. Ten Pantheons Mastery Track (Lv. 1..10 per pantheon) showing XP progress, unlocked titles,
//    and the 5 tangible Milestone Perks (Lv.2 / Lv.4 / Lv.6 / Lv.8 / Lv.10) automatically active
//    whenever you command that Pantheon in Campaign missions.
import { h, setChildren } from './menu-dom.js';
import { PANTHEON_LIST } from '../data/index.js';
import { CHAPTERS } from '../data/campaign.js';
import { PANTHEON_MASTERY_PERKS, TRIAL_MILESTONES, pantheonMastery } from '../data/progression.js';
import { BOUNTY_CATEGORIES, MYTHIC_BOUNTY_BY_ID } from '../data/bounties.js';
import { getBounties, claimBounty, rerollBounty, readyBountyCount } from '../game/bounties.js';
import { getProgression, chapterStars } from '../game/progression.js';
import { chapterUnlocked, getProgress } from '../game/campaign-progress.js';
import { pantheonEmblem } from './menu-pantheons.js';
import { sfx } from '../audio/sfx.js';

const fmt = (n) => Math.round(n || 0).toLocaleString('en-US');
const chapterForPantheon = (pid) => CHAPTERS.find((c) => c.missions[0]?.players?.[0]?.pantheon === pid) || null;

/**
 * Render the Mythic Contracts & Pantheon Mastery screen inside the Campaign War Room.
 * @param {{ onChanged?: () => void, onOpenChapter?: (ch: object) => void, progress?: object|null }} [opts]
 */
export function renderBountiesAndMastery({ onChanged = null, onOpenChapter = null, progress = null } = {}) {
  const root = h('div.mw-bounties');
  let claimFlash = null;
  let subTab = 'contracts';

  function rebuild() {
    const state = getBounties();
    const prog = getProgression();
    const readyN = readyBountyCount(state);

    // 1) Active Mythic Contracts (3 slots)
    const cards = state.slots.map((slot) => {
      const def = MYTHIC_BOUNTY_BY_ID[slot.id];
      if (!def) return null;
      const cat = BOUNTY_CATEGORIES[def.category] || { name: 'Contract', icon: '📜' };
      const cur = Math.min(def.target, slot.progress || 0);
      const pct = Math.min(100, Math.round((cur / def.target) * 100));
      const done = cur >= def.target;

      const action = done
        ? h('button.mw-btn.mw-btn--small.mw-btn--primary.mw-bounty-claim', {
          type: 'button',
          onclick: () => {
            const res = claimBounty(def.id);
            if (res.ok) {
              sfx.play('forge');
              const g = res.grant;
              claimFlash = g && g.levelsGained > 0
                ? `${def.name}: +${fmt(g.favorGained)} Favor · +${fmt(g.xpGained)} XP · Lv.${g.nextRank.level}!`
                : `${def.name}: +${fmt(def.favor)} Favor · +${fmt(def.xp)} XP`;
              rebuild();
              if (onChanged) onChanged();
            } else {
              sfx.play('error');
            }
          },
        }, `✅ Claim +${fmt(def.favor)} ✨`)
        : h('button.mw-btn.mw-btn--small.mw-btn--ghost.mw-bounty-swap', {
          type: 'button',
          title: 'Swap for a new contract',
          onclick: () => {
            const res = rerollBounty(def.id);
            if (res.ok) {
              sfx.play('click');
              claimFlash = null;
              rebuild();
              if (onChanged) onChanged();
            }
          },
        }, '🔁 Swap');

      return h('article.mw-bounty-card', { class: done ? 'is-done' : '' },
        h('div.mw-bounty-top',
          h('span.mw-bounty-cat', h('i', cat.icon), h('span', cat.name)),
          h('span.mw-bounty-rewards',
            h('span.mw-bounty-rew.is-favor', `+${fmt(def.favor)} ✨`),
            h('span.mw-bounty-rew', `+${fmt(def.xp)} XP`))),
        h('div.mw-bounty-head',
          h('span.mw-bounty-ico', def.icon),
          h('div.mw-bounty-titles',
            h('h4.mw-bounty-name', def.name),
            h('p.mw-bounty-desc', def.desc))),
        h('div.mw-bounty-prog',
          h('div.mw-bounty-bar', h('i.mw-bounty-fill', { style: { width: `${pct}%` } })),
          h('span.mw-bounty-num', `${fmt(cur)} / ${fmt(def.target)}`)),
        h('div.mw-bounty-foot', action));
    }).filter(Boolean);

    // 2) Trial of the Titans Endless Wave Milestones
    const bestWave = prog.bestTrialWave || 0;
    const nextTrial = TRIAL_MILESTONES.find((m) => bestWave < m.wave && !(prog.claimedTrialMilestones && prog.claimedTrialMilestones[m.id]));
    const trialRow = h('div.mw-wc-milestones.is-trial', TRIAL_MILESTONES.map((m) => {
      const done = bestWave >= m.wave || !!(prog.claimedTrialMilestones && prog.claimedTrialMilestones[m.id]);
      return h('div.mw-wc-ms', { class: done ? 'is-done' : '', title: `${m.name}: Wave ${m.wave} → ${m.reward}` },
        h('span.mw-wc-ms-ico', done ? '✅' : m.icon),
        h('b.mw-wc-ms-stars', `Wave ${m.wave}`),
        h('span.mw-wc-ms-rew', `+${fmt(m.favor)} ✨`));
    }));

    // 3) 10 Pantheons Mastery Track (shared perk legend + crisp per-pantheon cards)
    const totalPerksUnlocked = PANTHEON_LIST.reduce((sum, p) => {
      const m = pantheonMastery(p.id, (prog.pantheonXp && prog.pantheonXp[p.id]) || 0);
      return sum + PANTHEON_MASTERY_PERKS.filter((pk) => m.level >= pk.level).length;
    }, 0);

    const perkLegend = h('div.mw-mp-legend',
      PANTHEON_MASTERY_PERKS.map((pk) => h('span.mw-mp-leg-item', { title: `${pk.name}: ${pk.description}` },
        h('i', pk.icon), h('b', `Lv.${pk.level}`), h('span', pk.short))));

    const cp = progress || getProgress();
    const masteryCards = PANTHEON_LIST.map((p) => {
      const xp = (prog.pantheonXp && prog.pantheonXp[p.id]) || 0;
      const m = pantheonMastery(p.id, xp);
      const pct = Math.round(m.progress * 100);
      const nextPerk = PANTHEON_MASTERY_PERKS.find((pk) => m.level < pk.level) || null;
      const perkChips = PANTHEON_MASTERY_PERKS.map((pk) => {
        const open = m.level >= pk.level;
        const isNext = !open && nextPerk && nextPerk.level === pk.level;
        return h('span.mw-mp-chip', {
          class: open ? 'is-open' : isNext ? 'is-next' : 'is-locked',
          title: `Lv.${pk.level} ${pk.name}: ${pk.description}${isNext ? ' (Next)' : ''}`,
        },
        h('i', pk.icon),
        h('b', `Lv.${pk.level}`));
      });
      const ch = chapterForPantheon(p.id);
      let chBtn = null;
      if (ch) {
        const openCh = chapterUnlocked(ch.id, cp);
        const stars = chapterStars(ch.id, prog);
        const maxStars = ch.missions.length * 3;
        if (openCh && typeof onOpenChapter === 'function') {
          chBtn = h('button.mw-mastery-ch', {
            type: 'button',
            title: `Open ${ch.chapter}: ${ch.title}`,
            onclick: () => {
              sfx.play('click');
              onOpenChapter(ch);
            },
          },
          h('span', `⚔️ ${ch.chapter}: ${ch.title}`),
          h('b', stars > 0 ? `${stars}/${maxStars}★ ›` : 'Play ›'));
        } else {
          chBtn = h('span.mw-mastery-ch.is-locked',
            h('span', `${openCh ? '⚔️' : '🔒'} ${ch.chapter}: ${ch.title}`),
            h('b', openCh ? `${stars}/${maxStars}★` : 'Locked'));
        }
      }
      return h('article.mw-mastery-card', { class: m.level >= 2 ? 'is-active' : '' },
        h('div.mw-mastery-head',
          h('span.mw-mastery-emblem', { 'aria-hidden': 'true' }, pantheonEmblem(p.id)),
          h('div.mw-mastery-titles',
            h('div.mw-mastery-row',
              h('b.mw-mastery-name', p.name),
              h('span.mw-mastery-lv', `Lv.${m.level}/10`)),
            h('small.mw-mastery-sub', `${m.title}${m.max ? ' · Max' : ` · ${fmt(m.into)}/${fmt(m.need)} XP`}`))),
        h('div.mw-mastery-bar', h('i.mw-mastery-fill', { style: { width: `${pct}%` } })),
        h('div.mw-mp-list', ...perkChips),
        chBtn ? h('div.mw-mastery-foot', chBtn) : null);
    });

    const readySlots = state.slots.filter((sl) => {
      const d = MYTHIC_BOUNTY_BY_ID[sl.id];
      return d && (sl.progress || 0) >= d.target;
    });
    const readyFavorSum = readySlots.reduce((sum, sl) => sum + ((MYTHIC_BOUNTY_BY_ID[sl.id] && MYTHIC_BOUNTY_BY_ID[sl.id].favor) || 0), 0);
    const claimAllBtn = readySlots.length >= 2
      ? h('button.mw-btn.mw-btn--small.mw-btn--primary.mw-bounty-claim-all', {
        type: 'button',
        onclick: () => {
          let totFavor = 0;
          let totXp = 0;
          let totLv = 0;
          let claimed = 0;
          let finalRank = null;
          for (const sl of readySlots) {
            const d = MYTHIC_BOUNTY_BY_ID[sl.id];
            const res = claimBounty(sl.id);
            if (res.ok) {
              claimed++;
              totFavor += (res.grant && res.grant.favorGained) || (d ? d.favor : 0);
              totXp += (res.grant && res.grant.xpGained) || (d ? d.xp : 0);
              if (res.grant && res.grant.levelsGained > 0) {
                totLv += res.grant.levelsGained;
                finalRank = res.grant.nextRank;
              }
            }
          }
          if (claimed > 0) {
            sfx.play(totLv > 0 ? 'milestone' : 'forge');
            claimFlash = totLv > 0 && finalRank
              ? `Claimed ${claimed}: +${fmt(totFavor)} Favor · +${fmt(totXp)} XP · Lv.${finalRank.level}!`
              : `Claimed ${claimed}: +${fmt(totFavor)} Favor · +${fmt(totXp)} XP`;
            rebuild();
            if (onChanged) onChanged();
          }
        },
      }, `✨ Claim All (+${fmt(readyFavorSum)} ✨)`)
      : null;

    const subBar = h('div.mw-subtabs', { role: 'tablist', 'aria-label': 'Bounties sections' },
      h('button.mw-chip-btn', {
        type: 'button',
        role: 'tab',
        class: subTab === 'contracts' ? 'is-active' : '',
        'aria-selected': String(subTab === 'contracts'),
        onclick: () => { subTab = 'contracts'; rebuild(); },
      }, `🎯 Contracts & Trial${readyN > 0 ? ` (${readyN})` : ''}`),
      h('button.mw-chip-btn', {
        type: 'button',
        role: 'tab',
        class: subTab === 'mastery' ? 'is-active' : '',
        'aria-selected': String(subTab === 'mastery'),
        onclick: () => { subTab = 'mastery'; rebuild(); },
      }, `👑 Pantheon Mastery (${totalPerksUnlocked}/${PANTHEON_LIST.length * PANTHEON_MASTERY_PERKS.length})`));

    setChildren(root,
      subBar,
      h('div.mw-wc-section', { hidden: subTab !== 'contracts' },
        h('div.mw-wc-sec-head',
          h('h3.mw-label', `Active Contracts${readyN > 0 ? ` (${readyN} Ready)` : ''}`),
          h('div.mw-wc-sec-actions',
            h('span.mw-wc-sec-sub', `${fmt(state.completedTotal)} completed`),
            claimAllBtn)),
        claimFlash ? h('div.mw-bounty-toast', { role: 'status' }, h('span', '✨'), h('b', claimFlash)) : null,
        h('div.mw-bounty-grid', ...cards),
        h('div.mw-wc-sec-head',
          h('h3.mw-label', `Trial Wave Chests · Best Wave ${bestWave}`),
          h('span.mw-wc-sec-sub', nextTrial ? `Next: Wave ${nextTrial.wave} (${nextTrial.reward})` : 'All Claimed')),
        trialRow),
      h('div.mw-wc-section', { hidden: subTab !== 'mastery' },
        perkLegend,
        h('div.mw-mastery-grid', ...masteryCards)));
  }

  rebuild();
  return root;
}
