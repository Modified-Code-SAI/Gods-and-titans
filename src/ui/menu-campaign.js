// The Campaign War Room (DESIGN 9.6, 5.16 + Wave 4 AAA Expansion):
// - Top Saga Bar: Commander Level & Title, Campaign Stars (X/150 ★), Divine Favor balance, and
//   three War Room tabs: Campaign Map · War Council · Mythic Codex.
// - Campaign Map: 10 chapters × 50 narrated missions with 3-Star mastery indicators, Difficulty
//   selector (Story / Standard / Heroic / Mythic), 3-Star criteria preview, active War Council
//   loadout badge, briefing narration, and interactive chapter map.
// - War Council: 24 persistent upgrades, 3-slot Legendary Chapter Relics, and Star Milestone Chests.
// - Mythic Codex: 20 unlockable War of the Ten Heavens saga chronicles.
//
//   campaignScreen({ go, onBegin, mission, tab, makeVoice }) → { el, focus, onEscape, cleanup }
import { h, setChildren } from './menu-dom.js';
import { CHAPTERS, MISSIONS, MISSION_BY_ID, chapterOf } from '../data/campaign.js';
import { PANTHEONS } from '../data/index.js';
import {
  CAMPAIGN_DIFFICULTIES, WAR_COUNCIL_UPGRADES, STAR_MILESTONES, commanderRank, evaluateMissionStars,
} from '../data/progression.js';
import { codexStats } from '../data/saga-lore.js';
import { chapterUnlocked, chaptersDone, getProgress, isUnlocked, nextToPlay, wonCount } from '../game/campaign-progress.js';
import {
  getProgression, totalStars, chapterStars, canPurchaseUpgrade, setPreferredDifficulty, unlockedMasteryPerks,
} from '../game/progression.js';
import { readyBountyCount } from '../game/bounties.js';
import { CampaignVoice } from '../game/campaign-voice.js';
import { getSettings } from '../settings.js';
import { buildChapterMap } from './campaign-map.js';
import { summaryFor, pantheonEmblem } from './menu-pantheons.js';
import { renderWarCouncil, renderCodex } from './menu-war-council.js';
import { renderBountiesAndMastery } from './menu-bounties.js';

function clock(sec) {
  return `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;
}

function starGlyphs(n) {
  const k = Math.max(0, Math.min(3, Math.floor(n || 0)));
  return '★'.repeat(k) + '☆'.repeat(3 - k);
}

/** "Raiders of Jarl Hrolf (Norse)" for the mission's enemies, "Legions of the Pharaoh (Egyptian)" for its allies. */
function sides(m) {
  const hero = m.players[0];
  const list = (pred) => m.players.slice(1).filter(pred).map((p) => `${p.name} (${(PANTHEONS[p.pantheon] || {}).name || p.pantheon})`);
  return { enemies: list((p) => p.team !== hero.team), allies: list((p) => p.team === hero.team) };
}

/**
 * @param {object} o
 * @param {(name: string, opts?: object) => void} o.go the menu's screen switch
 * @param {(id: string, opts?: { difficulty?: string }) => void} o.onBegin start a mission
 * @param {string} [o.mission] the mission to show first (else the next one to play)
 * @param {'map'|'council'|'codex'} [o.tab] initial War Room tab
 * @param {(m: object) => CampaignVoice} [o.makeVoice] tests
 */
export function campaignScreen({ go, onBegin, mission = null, tab = 'map', makeVoice = (m) => new CampaignVoice({ mission: m, parts: ['briefing'] }) }) {
  const progress = getProgress();
  let prog = getProgression();
  let selected = mission && MISSION_BY_ID[mission] && isUnlocked(mission, progress) ? MISSION_BY_ID[mission] : nextToPlay(progress);
  let activeTab = tab === 'council' || tab === 'bounties' || tab === 'codex' ? tab : 'map';
  let difficulty = prog.preferredDiff || 'normal';
  let voice = null;
  let live = true; // false once the screen is left or a mission begins: a late briefing must not start
  let briefTimer = 0;

  const backBtn = h('button.mw-btn.mw-btn--ghost', { type: 'button', onclick: () => go('title') }, '‹ Back');
  const heading = h('h2.mw-h2');
  const sagaStrip = h('div.mw-saga-strip');
  const roomTabsEl = h('div.mw-room-tabs', { role: 'tablist', 'aria-label': 'Campaign War Room' });
  const blurb = h('p.mw-campaign-blurb');
  const hint = h('p.mw-hint');
  const list = h('ol.mw-mission-list', { 'aria-label': 'Missions' });
  const detail = h('div.mw-briefing', { 'aria-live': 'polite' });
  const mapView = h('div.mw-room-view');
  const councilView = h('div.mw-room-view');
  const bountiesView = h('div.mw-room-view');
  const codexView = h('div.mw-room-view');
  const scrollBox = h('div.mw-scroll', mapView, councilView, bountiesView, codexView);
  let shownChapter = null;
  let items = [];
  let map = null;

  const tabs = CHAPTERS.map((c) => {
    const open = chapterUnlocked(c.id, progress);
    const won = wonCount(progress, c.id);
    const done = won === c.missions.length;
    const csEarned = chapterStars(c.id, prog);
    const csPossible = c.missions.length * 3;
    return h('button.mw-chapter-tab', {
      type: 'button',
      class: [open ? '' : 'is-locked', done ? 'is-won' : ''].join(' '),
      disabled: !open,
      'aria-pressed': 'false',
      title: open ? `${c.chapter}: ${c.title} (${won}/${c.missions.length} won · ${csEarned}/${csPossible} ★)` : `Finish ${CHAPTERS[c.n - 2].chapter} to open this chapter`,
      onclick: () => {
        const first = c.missions.find((m) => isUnlocked(m.id, progress) && !progress.won[m.id]) || c.missions[0];
        choose(first, true);
      },
    },
    h('span.mw-chapter-tab-n', done ? `✓ ${c.chapter}` : open ? c.chapter : `🔒 ${c.chapter}`, csEarned > 0 ? h('span.mw-chapter-stars', ` ${csEarned}/${csPossible}★`) : null),
    h('span.mw-chapter-tab-title', c.title));
  });

  function renderSagaBar() {
    prog = getProgression();
    const rank = commanderRank(prog.xp);
    const stars = totalStars(prog);
    const affordable = WAR_COUNCIL_UPGRADES.filter((u) => canPurchaseUpgrade(u.id, prog).ok).length;
    const readyB = readyBountyCount();
    const codex = codexStats(progress);
    const nextStar = STAR_MILESTONES.find((m) => stars < m.stars);
    const rankTip = rank.max
      ? `Max Commander Rank (${rank.title}) — click to view Bounties & Pantheon Mastery`
      : `Commander Lv. ${rank.level} (${rank.title}) · ${rank.into.toLocaleString('en-US')} / ${rank.need.toLocaleString('en-US')} XP to Lv. ${rank.level + 1} — click for Bounties & Mastery`;
    const starTip = nextStar
      ? `${stars} / 150 Campaign Stars · ${nextStar.stars - stars} more for ${nextStar.name} (${nextStar.reward}) — click to open War Council`
      : `${stars} / 150 Campaign Stars — All Star Milestone Chests unlocked!`;
    const favorTip = affordable > 0
      ? `${prog.favor.toLocaleString('en-US')} Divine Favor · ${affordable} War Council upgrade${affordable === 1 ? '' : 's'} ready to forge — click to open War Council`
      : `${prog.favor.toLocaleString('en-US')} Divine Favor — spend in the War Council on permanent upgrades`;
    setChildren(sagaStrip,
      h('button.mw-saga-chip.is-rank', { type: 'button', title: rankTip, onclick: () => setTab('bounties') }, h('i', '👑'), h('b', `Lv. ${rank.level}`), h('span', rank.title)),
      h('button.mw-saga-chip.is-stars', { type: 'button', title: starTip, onclick: () => setTab('council') }, h('i', '⭐'), h('b', `${stars} / 150 ★`)),
      h('button.mw-saga-chip.is-favor', { type: 'button', title: favorTip, onclick: () => setTab('council') }, h('i', '✨'), h('b', `${prog.favor.toLocaleString('en-US')} Favor`)));
    const mkTab = (id, icon, label, badge = null) => h('button.mw-room-tab', {
      type: 'button',
      role: 'tab',
      class: activeTab === id ? 'is-active' : '',
      'aria-selected': String(activeTab === id),
      onclick: () => setTab(id),
    }, h('span.mw-room-tab-ico', icon), h('span', label), badge ? h('span.mw-room-badge', badge) : null);
    setChildren(roomTabsEl,
      mkTab('map', '⚔️', 'Campaign Map'),
      mkTab('council', '⚒️', 'War Council', affordable > 0 ? `${affordable} ready` : null),
      mkTab('bounties', '🎯', 'Bounties & Mastery', readyB > 0 ? `${readyB} claim` : null),
      mkTab('codex', '📜', 'Mythic Codex', `${codex.unlocked}/${codex.total}`));
  }

  function setTab(id) {
    activeTab = id;
    if (id !== 'map' && voice) voice.stop();
    mapView.hidden = id !== 'map';
    councilView.hidden = id !== 'council';
    bountiesView.hidden = id !== 'bounties';
    codexView.hidden = id !== 'codex';
    scrollBox.scrollTop = 0;
    renderSagaBar();
    if (id === 'council') {
      heading.textContent = 'War Council & Relics';
      setChildren(councilView, renderWarCouncil({
        onChanged: () => {
          renderSagaBar();
          renderBriefing();
        },
      }));
    } else if (id === 'bounties') {
      heading.textContent = 'Mythic Bounties & Mastery';
      setChildren(bountiesView, renderBountiesAndMastery({
        progress,
        onOpenChapter: (ch) => {
          const first = ch.missions.find((m) => isUnlocked(m.id, progress) && !progress.won[m.id]) || ch.missions[0];
          choose(first, true);
          setTab('map');
        },
        onChanged: () => {
          renderSagaBar();
          renderBriefing();
        },
      }));
    } else if (id === 'codex') {
      heading.textContent = 'Mythic Codex';
      setChildren(codexView, renderCodex({ progress }));
    } else {
      const c = chapterOf(selected);
      heading.textContent = `${c.chapter}: ${c.title}`;
      renderBriefing();
    }
  }

  /** The mission list, heading and blurb of the selected mission's chapter (rebuilt when the chapter changes). */
  function showChapter() {
    const c = chapterOf(selected);
    if (c === shownChapter) return;
    shownChapter = c;
    CHAPTERS.forEach((x, i) => {
      tabs[i].classList.toggle('is-selected', x === c);
      tabs[i].setAttribute('aria-pressed', String(x === c));
    });
    if (activeTab === 'map') heading.textContent = `${c.chapter}: ${c.title}`;
    blurb.textContent = c.blurb;
    const csEarned = chapterStars(c.id, prog);
    const csPossible = c.missions.length * 3;
    hint.textContent = `${wonCount(progress, c.id)} of ${c.missions.length} won · ${csEarned}/${csPossible} ★ mastery. Progress is kept on this device.`;
    list.textContent = '';
    items = c.missions.map((m) => {
      const open = isUnlocked(m.id, progress);
      const won = progress.won[m.id];
      const starRec = prog.missionStars && prog.missionStars[m.id];
      const mStars = starRec ? starRec.stars : (won ? 1 : 0);
      const b = h('button.mw-mission', {
        type: 'button',
        class: [open ? '' : 'is-locked', won ? 'is-won' : ''].join(' '),
        disabled: !open,
        title: open ? `Mission ${m.n}: ${m.title}${mStars ? ` (${mStars}/3 ★)` : ''}` : 'Win the mission before it to open this one',
        onclick: () => choose(m, true),
      },
      h('span.mw-mission-n', won ? '✓' : open ? String(m.n) : '🔒'),
      h('span.mw-mission-body',
        h('span.mw-mission-title', m.title),
        h('span.mw-mission-place', open ? m.place : 'Locked')),
      h('span.mw-mission-meta',
        won ? h('span.mw-mission-stars', { title: `${mStars} of 3 Mastery Stars` }, starGlyphs(mStars)) : null,
        won ? h('span.mw-mission-best', { title: 'Your best time' }, clock(won.best)) : null));
      list.appendChild(h('li', b));
      return b;
    });
    map = buildChapterMap(c, {
      isOpen: (m) => isUnlocked(m.id, progress),
      isWon: (m) => progress.won[m.id],
      starsOf: (m) => (prog.missionStars && prog.missionStars[m.id] ? prog.missionStars[m.id].stars : (progress.won[m.id] ? 1 : 0)),
      onPick: (m) => choose(m, true),
    });
  }

  function speak() {
    if (!live || activeTab !== 'map') return false;
    if (voice) voice.stop();
    voice = makeVoice(selected);
    return voice.say(selected.briefing);
  }

  function renderBriefing() {
    showChapter();
    prog = getProgression();
    const missions = shownChapter.missions;
    missions.forEach((m, i) => items[i].classList.toggle('is-selected', m === selected));
    const m = selected;
    const { enemies, allies } = sides(m);
    const narrating = getSettings().narration;
    const starRec = prog.missionStars && prog.missionStars[m.id];
    const mStars = starRec ? starRec.stars : (progress.won[m.id] ? 1 : 0);
    const previewStars = evaluateMissionStars(m, { difficulty });
    const ownedUps = Object.keys(prog.upgrades || {}).length;
    const eqRelics = (prog.equippedRelics || []).length;
    const heroPan = m.players && m.players[0] ? m.players[0].pantheon : null;
    const masteryPerks = unlockedMasteryPerks(heroPan, prog).length;
    const foePlayer = (m.players || []).slice(1).find((p) => p.team !== (m.players[0] && m.players[0].team));
    const foePan = foePlayer ? summaryFor(foePlayer.pantheon) : null;

    const intelCard = foePan ? h('div.mw-intel-card',
      h('div.mw-intel-head',
        h('span.mw-intel-ico', { 'aria-hidden': 'true' }, pantheonEmblem(foePan.id)),
        h('div.mw-intel-titles',
          h('span.mw-intel-kicker', `Tactical Intel · Enemy Pantheon: ${foePan.name}`),
          h('b.mw-intel-tag', foePan.tagline || foePan.culture)),
        h('div.mw-intel-threats',
          foePan.elite ? h('span.mw-intel-chip', { title: foePan.elite.description }, `${foePan.elite.icon} ${foePan.elite.name}`) : null,
          foePan.titan ? h('span.mw-intel-chip.is-titan', { title: foePan.titan.description }, `${foePan.titan.icon} ${foePan.titan.name}`) : null)),
      foePan.playstyle ? h('p.mw-intel-note', foePan.playstyle) : null) : null;

    const diffRow = h('div.mw-camp-diff',
      h('span.mw-label', 'Difficulty'),
      h('div.mw-segmented', CAMPAIGN_DIFFICULTIES.map((d) => h('button.mw-seg', {
        type: 'button',
        class: difficulty === d.id ? 'is-active' : '',
        title: d.desc,
        onclick: () => {
          difficulty = d.id;
          setPreferredDifficulty(d.id);
          renderBriefing();
        },
      }, h('span', d.name), h('small', `${d.mult.toFixed(1)}×`)))));

    const loadoutBtn = h('button.mw-camp-loadout', {
      type: 'button',
      title: 'Open the War Council to forge upgrades and equip Chapter Relics',
      onclick: () => setTab('council'),
    },
    h('span', `⚒️ ${ownedUps} War Council Upgrade${ownedUps === 1 ? '' : 's'}`),
    h('span', `💎 ${eqRelics} Relic${eqRelics === 1 ? '' : 's'} Active`),
    masteryPerks > 0 ? h('span', `👑 ${masteryPerks} Mastery Perk${masteryPerks === 1 ? '' : 's'}`) : null,
    h('span.mw-camp-loadout-go', 'Manage ›'));

    const begin = h('button.mw-btn.mw-btn--primary.mw-begin-btn', { type: 'button', onclick: () => {
      leave();
      onBegin(m.id, { difficulty });
    } }, 'Begin Mission');
    const hear = h('button.mw-btn.mw-btn--small.mw-btn--ghost', { type: 'button', onclick: () => speak(), title: narrating ? 'The narrator reads the briefing' : 'Narration is off in Settings', disabled: !narrating }, '🔊 Hear the briefing');
    setChildren(detail,
      h('div.mw-briefing-top',
        h('p.mw-briefing-kicker', `${shownChapter.chapter} · Mission ${m.n} of ${missions.length} · ${m.place}`),
        h('span.mw-briefing-stars', { title: `Best Mastery: ${mStars} / 3 Stars` }, starGlyphs(mStars))),
      h('h3.mw-briefing-title', m.title),
      h('p.mw-briefing-text', m.briefing),
      h('div.mw-briefing-sides',
        enemies.length ? h('span', h('b', 'Against: '), enemies.join(', ')) : null,
        allies.length ? h('span', h('b', 'Beside you: '), allies.join(', ')) : null),
      intelCard,
      diffRow,
      loadoutBtn,
      h('h4.mw-label', 'Objectives'),
      h('ul.mw-briefing-goals', m.objectives.filter((o) => !o.hidden).map((o) => h('li', { class: o.optional ? 'is-optional' : o.kind === 'protect' ? 'is-protect' : '' }, h('span.mw-goal-icon', o.icon || '•'), h('span', o.text)))),
      h('div.mw-briefing-mastery',
        h('span.mw-label', '3-Star Mastery Criteria'),
        h('div.mw-mastery-pills', previewStars.criteria.map((c) => h('span.mw-mastery-pill', { title: c.detail }, `★ ${c.label}: ${c.detail}`)))),
      h('div.mw-briefing-btns', begin, hear),
      h('div.mw-cmap-frame', map.el));
    map.select(m);
    updateSagaJump();
    return begin;
  }

  function choose(m, say) {
    selected = m;
    const begin = renderBriefing();
    if (say) {
      speak();
      begin.focus({ preventScroll: true });
    }
  }

  /** Next unlocked mission that still needs a first win, else first unlocked mission below 3 Mastery Stars. */
  function quickJumpTarget() {
    const nextUnwon = nextToPlay(progress);
    if (nextUnwon && !progress.won[nextUnwon.id]) return { mission: nextUnwon, mode: 'continue' };
    for (const m of MISSIONS) {
      if (!isUnlocked(m.id, progress)) continue;
      const sr = prog.missionStars && prog.missionStars[m.id];
      const stars = sr ? sr.stars : (progress.won[m.id] ? 1 : 0);
      if (stars < 3) return { mission: m, mode: 'stars' };
    }
    return null;
  }

  const sagaJumpSlot = h('span.mw-saga-jump-slot');
  function updateSagaJump() {
    const target = quickJumpTarget();
    if (!target) {
      setChildren(sagaJumpSlot, h('span.mw-saga-mastered', '🏆 150/150 ★ Saga Mastered'));
      return;
    }
    if (selected && target.mission.id === selected.id) {
      setChildren(sagaJumpSlot);
      return;
    }
    const ch = chapterOf(target.mission);
    const label = target.mode === 'continue'
      ? `⚔️ Next Mission: ${target.mission.title}`
      : `⭐ Next 3★ Target: ${target.mission.title}`;
    setChildren(sagaJumpSlot, h('button.mw-saga-jump', {
      type: 'button',
      title: `Jump to ${ch.chapter} · Mission ${target.mission.n}: ${target.mission.title}`,
      onclick: () => choose(target.mission, true),
    }, label));
  }

  const totalWonMissions = wonCount(progress);
  const doneChaps = chaptersDone(progress).length;
  const totalStarsNow = totalStars(prog);
  const sagaPct = Math.round((totalWonMissions / Math.max(1, MISSIONS.length)) * 100);
  const sagaBanner = h('div.mw-saga-progress',
    h('div.mw-saga-prog-head',
      h('span.mw-saga-prog-title', 'The War of the Ten Heavens'),
      h('span.mw-saga-prog-meta', `${doneChaps} / ${CHAPTERS.length} Chapters Conquered · ${totalWonMissions} / ${MISSIONS.length} Missions · ${totalStarsNow} / ${MISSIONS.length * 3} ★`),
      sagaJumpSlot),
    h('div.mw-saga-prog-bar', h('i.mw-saga-prog-fill', { style: { width: `${sagaPct}%` } })));

  setChildren(mapView,
    sagaBanner,
    h('div.mw-chapter-tabs', { role: 'group', 'aria-label': 'Chapters' }, ...tabs),
    h('div.mw-campaign-body',
      h('aside.mw-campaign-side', blurb, list, hint),
      detail));

  const el = h('div.mw-center-screen.mw-wide-screen',
    h('section.mw-panel.mw-howto-panel.mw-campaign-panel',
      h('header.mw-panel-head', backBtn, heading, h('span.mw-head-spacer')),
      h('div.mw-warroom-bar', roomTabsEl, sagaStrip),
      scrollBox));

  const focus = renderBriefing();
  setTab(activeTab);
  // The briefing is read when the map tab opens (a browser that has not had a click yet stays quiet until one).
  briefTimer = setTimeout(() => {
    if (el.isConnected && activeTab === 'map') speak();
  }, 350);
  function leave() {
    live = false;
    clearTimeout(briefTimer);
    if (voice) voice.stop();
  }
  return {
    el,
    focus: activeTab === 'map' ? focus : backBtn,
    onEscape: () => go('title'),
    cleanup: leave,
  };
}
