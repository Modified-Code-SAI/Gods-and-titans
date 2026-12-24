// The Career screen (DESIGN 9.1): the commander's title and renown (src/game/renown.js), the profile kept on this
// device (games, wins, win rate, favourite pantheon, records, wins per pantheon, the last games), the replays kept
// here (src/ui/menu-replays.js) and the achievements gallery, grouped, with the locked ones dimmed and a progress bar where one counts.
import { h } from './menu-dom.js';
import { pantheonEmblem } from './menu-pantheons.js';
import { PANTHEON_LIST, PANTHEONS } from '../data/pantheon-list.js';
import { ACHIEVEMENTS, ACHIEVEMENT_GROUPS } from '../data/achievements.js';
import { careerSummary } from '../game/career.js';
import { medalLabel } from '../data/medals.js';
import { renown, RENOWN_PER } from '../game/renown.js';
import { getProgression, totalStars } from '../game/progression.js';
import { getBounties } from '../game/bounties.js';
import { getProgress } from '../game/campaign-progress.js';
import { codexStats } from '../data/saga-lore.js';
import { commanderRank, pantheonMastery, PANTHEON_MASTERY_PERKS, WAR_COUNCIL_UPGRADES, TRIAL_MILESTONES } from '../data/progression.js';

const RESULT_TEXT = { victory: ['Won', '🏆'], defeat: ['Lost', '💀'], draw: ['Draw', '⚖️'], survival: ['Trial of the Titans', '🐉'] };

/** 3725 s -> "1 h 2 min"; 125 -> "2 min". */
export function formatPlayTime(seconds) {
  const min = Math.floor((seconds || 0) / 60);
  if (min < 60) return `${min} min`;
  return `${Math.floor(min / 60)} h ${min % 60} min`;
}

const fmt = (n) => Math.round(n || 0).toLocaleString('en-US');

function stat(label, value, note = null) {
  return h('div.mw-car-stat', h('span.mw-car-stat-value', value), h('span.mw-car-stat-label', label), note ? h('span.mw-car-stat-note', note) : null);
}

function profile(c) {
  const s = careerSummary(c);
  const fav = s.favourite ? PANTHEONS[s.favourite] : null;
  return h('div.mw-car-stats',
    stat('Games', fmt(c.games)),
    stat('Wins', fmt(c.wins), c.games ? `${c.losses} lost${c.draws ? ` · ${c.draws} drawn` : ''}` : null),
    stat('Win rate', c.games ? `${Math.round(s.winRate * 100)}%` : '–'),
    stat('Favourite', fav ? `${pantheonEmblem(fav.id)} ${fav.name}` : '–', fav ? `${c.pantheons[fav.id].games} games` : null),
    stat('Time at war', formatPlayTime(c.seconds)),
    stat('Enemies slain', fmt(c.kills), c.best.kills ? `best ${fmt(c.best.kills)} in a game` : null),
    stat('Resources gathered', fmt(c.gathered), c.best.gathered ? `best ${fmt(c.best.gathered)}` : null),
    c.best.wave ? stat('Best survival wave', fmt(c.best.wave), (() => {
      const claimed = Object.keys(getProgression().claimedTrialMilestones || {}).length;
      return claimed > 0 ? `${claimed} / ${TRIAL_MILESTONES.length} chests` : null;
    })()) : null,
    c.best.medal ? stat('Guided first match', medalLabel(c.best.medal)) : null,
    stat('Campaign Stars', `${totalStars()} / 150 ★`),
    stat('Divine Favor', fmt(getProgression().favor)),
    stat('War Council', `${Object.keys(getProgression().upgrades || {}).length} / ${WAR_COUNCIL_UPGRADES.length}`, 'forged upgrades'),
    stat('Mythic Contracts', fmt(getBounties().completedTotal), 'fulfilled'),
    stat('Mythic Codex', `${codexStats(getProgress()).unlocked} / ${codexStats(getProgress()).total}`, 'chronicles'),
    stat('Achievements', `${s.unlocked} / ${s.total}`),
  );
}

/** The banner over the numbers: the commander's title, the renown that earned it and how far to the next one. */
export function renownBanner(c) {
  const r = renown(c);
  const prog = getProgression();
  const rank = commanderRank(prog.xp);
  const s = careerSummary(c);
  const emblem = s.favourite ? pantheonEmblem(s.favourite) : '✦';
  const how = `Renown: ${RENOWN_PER.game} for every game played to the end, ${RENOWN_PER.win} for every win, ${RENOWN_PER.achievement} for every achievement, 1 for every ${RENOWN_PER.slain} enemies slain.`;
  const pct = `${Math.round(r.progress * 100)}%`;
  return h('div.mw-renown', { class: `is-level-${r.level}`, title: how },
    h('div.mw-renown-crest', { 'aria-hidden': 'true' }, h('span.mw-renown-emblem', emblem), h('span.mw-renown-level', String(r.level))),
    h('div.mw-renown-text',
      h('span.mw-renown-kicker', `Commander Lv. ${rank.level} · ${rank.title}`),
      h('span.mw-renown-title', r.title),
      h('span.mw-renown-bar', { role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(Math.round(r.progress * 100)), 'aria-label': r.next ? `Progress to ${r.next.title}` : 'Highest title', style: { '--p': pct } }, h('i')),
      h('span.mw-renown-line',
        h('b', `${fmt(r.points)} renown`),
        r.next ? ` · ${fmt(r.next.left)} more to ${r.next.title}` : ' · the highest title of all')));
}

function pantheonGrid(c, onInspectPantheon = null) {
  const prog = getProgression();
  return h('div.mw-car-pantheons', PANTHEON_LIST.map((p) => {
    const r = c.pantheons[p.id] || { games: 0, wins: 0 };
    const m = pantheonMastery(p.id, prog.pantheonXp[p.id] || 0);
    const pct = Math.round(m.progress * 100);
    const unlockedPerks = PANTHEON_MASTERY_PERKS.filter((pk) => m.level >= pk.level);
    const nextPerk = PANTHEON_MASTERY_PERKS.find((pk) => m.level < pk.level) || null;
    const perkLine = unlockedPerks.length
      ? `Perks (${unlockedPerks.length}/5): ${unlockedPerks.map((pk) => pk.short).join(', ')}`
      : `Next perk at Lv. 2: ${PANTHEON_MASTERY_PERKS[0].short}`;
    const tip = `${p.name}: ${r.wins} won of ${r.games} played · Mastery Lv. ${m.level}/10 (${m.title})\n${perkLine}${nextPerk ? `\nNext: Lv. ${nextPerk.level} ${nextPerk.name} (${nextPerk.short})` : ' · All Mastery Perks mastered!'}`;
    const tag = typeof onInspectPantheon === 'function' ? 'button.mw-car-pan.is-clickable' : 'div.mw-car-pan';
    const attrs = {
      class: r.wins ? 'is-won' : r.games ? 'is-played' : '',
      title: tip,
    };
    if (typeof onInspectPantheon === 'function') {
      attrs.type = 'button';
      attrs.onclick = () => onInspectPantheon(p.id);
    }
    return h(tag, attrs,
      h('span.mw-car-pan-emblem', { 'aria-hidden': 'true' }, pantheonEmblem(p.id)),
      h('span.mw-car-pan-name', p.name),
      h('span.mw-car-pan-record', r.games ? `${r.wins} / ${r.games} · Lv.${m.level}` : `Lv.${m.level}`),
      h('span.mw-car-pan-bar', { 'aria-hidden': 'true' }, h('i', { style: { width: `${pct}%` } })),
      h('span.mw-car-pan-perks', { 'aria-label': `${unlockedPerks.length} of ${PANTHEON_MASTERY_PERKS.length} Mastery Perks unlocked` },
        PANTHEON_MASTERY_PERKS.map((pk) => h('i.mw-car-perk-pip', { class: m.level >= pk.level ? 'is-on' : '', title: `Lv.${pk.level} ${pk.name}: ${pk.short}` }))));
  }));
}

function history(c) {
  if (!c.history.length) return h('p.mw-hint', 'No games yet. Your last games show here.');
  return h('ol.mw-car-history', c.history.map((g) => {
    const [text, icon] = RESULT_TEXT[g.r];
    const p = g.p ? PANTHEONS[g.p] : null;
    return h('li.mw-car-game', { class: `is-${g.r}`, title: `${text}${p ? ` as ${p.name}` : ''}, ${formatPlayTime(g.t)}` },
      h('span.mw-car-game-icon', { 'aria-hidden': 'true' }, icon),
      h('span.mw-car-game-res', text),
      h('span.mw-car-game-pan', p ? `${pantheonEmblem(p.id)} ${p.name}` : '✦'),
      h('span.mw-car-game-time', formatPlayTime(g.t)));
  }));
}

/** Summary counts of unlocked, in-progress, and locked achievements (pure). */
export function achievementCounts(c) {
  let unlocked = 0;
  let inProgress = 0;
  let locked = 0;
  for (const a of ACHIEVEMENTS) {
    if (Object.hasOwn(c.unlocked, a.id)) unlocked++;
    else {
      locked++;
      const prog = a.progress ? a.progress(c) : null;
      if (prog && prog[0] > 0) inProgress++;
    }
  }
  const total = ACHIEVEMENTS.length;
  return { total, unlocked, inProgress, locked, pct: total ? Math.round((unlocked / total) * 100) : 0 };
}

function achievementCard(a, c, isNew) {
  const got = Object.hasOwn(c.unlocked, a.id);
  const prog = !got && a.progress ? a.progress(c) : null;
  const status = got ? 'unlocked' : prog && prog[0] > 0 ? 'progress' : 'locked';
  return h('li.mw-ach', { class: `${got ? 'is-unlocked' : 'is-locked'}${isNew ? ' is-new' : ''}`, 'data-status': status, title: got ? `Unlocked ${new Date(c.unlocked[a.id]).toLocaleDateString()}` : 'Locked' },
    h('span.mw-ach-icon', { 'aria-hidden': 'true' }, a.icon),
    h('span.mw-ach-text',
      h('span.mw-ach-name', a.name, isNew ? h('span.mw-ach-badge', 'New') : null),
      h('span.mw-ach-desc', a.desc),
      prog && prog[0] > 0 ? h('span.mw-ach-bar', { style: { '--p': `${Math.round((prog[0] / prog[1]) * 100)}%` }, 'aria-label': `${prog[0]} of ${prog[1]}` }, h('i'), h('small', `${prog[0]} / ${prog[1]}`)) : null,
    ));
}

function achievementsSection(c, unseen) {
  const counts = achievementCounts(c);
  const sections = [];
  const groups = ACHIEVEMENT_GROUPS.map(([id, label]) => {
    const list = ACHIEVEMENTS.filter((a) => a.group === id);
    const have = list.filter((a) => Object.hasOwn(c.unlocked, a.id)).length;
    const cards = list.map((a) => ({ a, el: achievementCard(a, c, unseen.has(a.id)), got: Object.hasOwn(c.unlocked, a.id), prog: !Object.hasOwn(c.unlocked, a.id) && a.progress ? a.progress(c) : null }));
    const sec = h('section.mw-ach-group',
      h('h3.mw-label', `${label} `, h('span.mw-ach-count', `${have} / ${list.length}`)),
      h('ul.mw-ach-list', cards.map((x) => x.el)));
    sections.push({ sec, cards });
    return sec;
  });

  const emptyNote = h('p.mw-hint.mw-ach-empty', { hidden: true }, 'No achievements match this filter yet.');
  const filters = [
    { id: 'all', label: `All (${counts.total})` },
    { id: 'unlocked', label: `Unlocked (${counts.unlocked})` },
    { id: 'progress', label: `In Progress (${counts.inProgress})` },
    { id: 'locked', label: `Locked (${counts.locked})` },
  ];
  const btns = [];
  const apply = (mode) => {
    let shown = 0;
    for (const b of btns) {
      const on = b.getAttribute('data-filter') === mode;
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
    for (const g of sections) {
      let groupShown = 0;
      for (const item of g.cards) {
        const match = mode === 'all'
          || (mode === 'unlocked' && item.got)
          || (mode === 'locked' && !item.got)
          || (mode === 'progress' && !item.got && item.prog && item.prog[0] > 0);
        item.el.hidden = !match;
        if (match) groupShown++;
      }
      g.sec.hidden = groupShown === 0;
      shown += groupShown;
    }
    emptyNote.hidden = shown > 0;
  };
  for (const f of filters) {
    const btn = h('button.mw-ach-filter', {
      type: 'button',
      'data-filter': f.id,
      class: f.id === 'all' ? 'is-on' : '',
      'aria-pressed': f.id === 'all' ? 'true' : 'false',
      onclick: () => apply(f.id),
    }, f.label);
    btns.push(btn);
  }
  const head = h('div.mw-ach-head',
    h('div.mw-ach-head-top',
      h('h2.mw-h2.mw-car-ach-title', 'Achievements'),
      h('span.mw-ach-meter-label', `${counts.unlocked} / ${counts.total} · ${counts.pct}%`)),
    h('div.mw-ach-meter', { role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(counts.pct), 'aria-label': 'Achievement completion' },
      h('i', { style: { width: `${counts.pct}%` } })),
    h('div.mw-ach-filters', { role: 'group', 'aria-label': 'Filter achievements' }, ...btns));

  return [head, emptyNote, ...groups];
}

/**
 * The screen's body for a career `c`; `unseen` (ids unlocked since the screen was last open)
 * get a "New" badge. Organized into clean tabs so every section fits above the fold.
 */
export function renderCareerContent(c, unseen = new Set(), replays = null, { onInspectPantheon = null } = {}) {
  const counts = achievementCounts(c);
  const defs = [
    ['overview', 'Overview', [profile(c), h('h3.mw-label', 'Recent Matches'), history(c)]],
    ['pantheons', 'Pantheons', [h('h3.mw-label', 'Wins & Mastery (click to inspect)'), pantheonGrid(c, onInspectPantheon)]],
    replays ? ['replays', 'Replays', [replays]] : null,
    ['achievements', `Achievements (${counts.unlocked}/${counts.total})`, achievementsSection(c, unseen)],
  ].filter(Boolean);

  const btns = [];
  const panes = [];
  const pick = (id) => {
    for (const b of btns) {
      const on = b.dataset.tab === id;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    }
    for (const p of panes) p.hidden = p.dataset.tab !== id;
  };
  for (const [id, label, kids] of defs) {
    const b = h('button.mw-stab', {
      type: 'button',
      role: 'tab',
      dataset: { tab: id },
      onclick: () => pick(id),
    }, label);
    btns.push(b);
    panes.push(h('div.mw-car-pane', { role: 'tabpanel', dataset: { tab: id } }, ...kids));
  }
  pick(defs[0][0]);

  return [
    renownBanner(c),
    h('div.mw-stabs.mw-car-tabs', { role: 'tablist', 'aria-label': 'Career sections' }, ...btns),
    ...panes,
  ];
}
