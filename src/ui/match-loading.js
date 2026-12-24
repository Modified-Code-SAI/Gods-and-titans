// The loading screen before a match (DESIGN 9, "Loading screen"): the sides drawn as player cards, each with its
// pantheon's emblem in a ring of the player's colour, their name and who plays them, a carved "vs" between the
// sides, the landscape and the rules under them, and a tip at the foot. Campaign missions and the tutorial keep
// the plain veil. A campaign mission gets its own card instead (buildMissionCard): the chapter and the mission's
// number, its title and place, the chapter map with the road walked so far and this stop lit, and the objectives
// known at the start. The guided first match gets its own too (buildTutorialCard): its steps as a numbered path.
// game.js setLoading puts one of them over the empty canvas.
import { getPantheon } from '../data/index.js';
import { MISSION_BY_ID, chapterOf } from '../data/campaign.js';
import { getProgress, isUnlocked } from '../game/campaign-progress.js';
import { getProgression } from '../game/progression.js';
import { buildChapterMap } from './campaign-map.js';
import { TUTORIAL_STEPS } from '../game/tutorial.js';
import { landscapeInfo } from '../data/landscapes.js';
import { styleInfo } from '../data/ai-styles.js';
import { PANTHEON_EMBLEMS } from './menu-model.js';
import { displayColor } from '../team-colors.js';
import { sanitizeName } from '../net/protocol.js';
import { safeColor } from './hud-dom.js';
import { ASCENSION_MUTATOR_BY_ID, DIFFICULTY_BY_ID, CHAPTER_RELIC_BY_ID, WAR_COUNCIL_BY_ID } from '../data/progression.js';

const LEVELS = { easy: 'Easy', normal: 'Normal', hard: 'Hard', brutal: 'Brutal' };
const SIZES = { small: 'Small map', medium: 'Medium map' };

/** Collect deduplicated War Council upgrades & Chapter Relics from a match setup. */
function loadoutSummary(setup) {
  const hero = setup && Array.isArray(setup.players) ? setup.players[0] : null;
  const ids = new Set();
  if (setup && Array.isArray(setup.campaignBoons)) for (const id of setup.campaignBoons) ids.add(id);
  if (hero && Array.isArray(hero.boons)) for (const id of hero.boons) ids.add(id);
  const relics = [];
  let councilCount = 0;
  for (const id of ids) {
    if (CHAPTER_RELIC_BY_ID[id]) relics.push(CHAPTER_RELIC_BY_ID[id]);
    else if (WAR_COUNCIL_BY_ID[id]) councilCount++;
  }
  return { relics, councilCount };
}

/**
 * The sides of a setup, in team order: [{ team, players: [{ name, pantheon, emblem, color, who, me }] }].
 * Empty for a campaign mission, the tutorial or a setup without players.
 */
export function matchSides(setup, myIndex = -1) {
  if (!setup || !Array.isArray(setup.players) || !setup.players.length || typeof setup.campaign === 'string' || setup.tutorial) return [];
  const sides = new Map();
  for (const p of setup.players) {
    if (!p) continue;
    const key = p.team ?? `solo${p.index}`;
    if (!sides.has(key)) sides.set(key, { team: key, players: [] });
    const pan = p.pantheon ? getPantheon(p.pantheon) : null;
    const me = p.index === myIndex;
    // A computer player's play style (DESIGN 10) follows its level; a balanced one shows the level alone.
    const style = p.kind === 'ai' && p.style ? ` · ${styleInfo(p.style).name}` : '';
    const handicap = p.kind !== 'ai' && Number.isInteger(p.handicap) && p.handicap < 100 ? ` · Handicap ${p.handicap}%` : ''; // DESIGN 5.1
    const who = me ? `You${handicap}` : p.kind === 'ai' ? `Computer · ${LEVELS[p.difficulty] || 'Normal'}${style}` : `Player${handicap}`;
    sides.get(key).players.push({
      name: sanitizeName(p.name, `Player ${(p.index ?? 0) + 1}`),
      pantheon: pan && pan.name ? pan.name : 'Unknown',
      emblem: PANTHEON_EMBLEMS[p.pantheon] || '✦',
      color: safeColor(p.color, '#c8a050'),
      who,
      me,
    });
  }
  return [...sides.values()];
}

/** The line under the sides: the landscape, the map size and the rules that change the game. */
export function matchTerms(setup) {
  if (!setup) return '';
  const parts = [landscapeInfo(setup.landscape || 'classic').name];
  if (SIZES[setup.mapSize]) parts.push(SIZES[setup.mapSize]);
  if (setup.survival) parts.push('Trial of the Titans');
  if (Number.isFinite(setup.peaceMinutes) && setup.peaceMinutes > 0) parts.push(`Decade of Peace · ${setup.peaceMinutes} min`);
  if (setup.sacredVictory) parts.push('Sacred Victory');
  if (setup.startPurse === 'plenty' || setup.startPurse === 'rich') parts.push(setup.startPurse === 'rich' ? 'Rich start' : 'Plenty start');
  return parts.join(' · ');
}

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined && text !== null) n.textContent = text;
  return n;
}

function card(p, i) {
  const c = el('div', `mw-ld-card${p.me ? ' is-me' : ''}`);
  const color = displayColor(p.color);
  c.style.setProperty('--pc', color);
  c.style.setProperty('--i', String(i));
  const ring = el('div', 'mw-ld-ring');
  ring.append(el('span', 'mw-ld-emblem', p.emblem));
  const text = el('div', 'mw-ld-text');
  text.append(el('div', 'mw-ld-name', p.name), el('div', 'mw-ld-pan', p.pantheon), el('div', 'mw-ld-who', p.who));
  c.append(ring, text);
  return c;
}

/**
 * The versus block: one column of cards per side with a carved "vs" between them, then the terms.
 * Returns null when the setup has no sides to show (the caller keeps the plain veil).
 */
export function buildMatchup(setup, myIndex = -1) {
  const sides = matchSides(setup, myIndex);
  if (!sides.length) return null;
  const wrap = el('div', 'mw-ld-matchup');
  const row = el('div', `mw-ld-sides${sides.length > 2 ? ' is-many' : ''}`);
  let n = 0;
  sides.forEach((side, s) => {
    if (s > 0) row.append(el('div', 'mw-ld-vs', 'vs'));
    const col = el('div', `mw-ld-side${s === 0 ? ' is-first' : ''}`);
    for (const p of side.players) col.append(card(p, n++));
    row.append(col);
  });
  wrap.append(row);
  const terms = matchTerms(setup);
  if (terms) wrap.append(el('div', 'mw-ld-terms', terms));
  const mut = setup && setup.mutator && setup.mutator !== 'none' ? ASCENSION_MUTATOR_BY_ID[setup.mutator] : null;
  const { relics, councilCount } = loadoutSummary(setup);
  if (mut || relics.length || councilCount > 0) {
    const strip = el('div', 'mw-ld-loadout');
    if (mut) {
      const bonus = mut.mult > 1 ? `+${Math.round((mut.mult - 1) * 100)}% Favor & XP` : 'War Council Active';
      strip.append(el('span', 'mw-ld-badge', `${mut.icon} ${mut.name} · ${bonus}`));
    }
    if (councilCount > 0) strip.append(el('span', 'mw-ld-badge is-wc', `⚒️ ${councilCount} War Council Blessing${councilCount === 1 ? '' : 's'}`));
    for (const r of relics) strip.append(el('span', 'mw-ld-badge is-relic', `${r.icon} ${r.name}`));
    wrap.append(strip);
  }
  return wrap;
}

/**
 * What the mission card shows for a campaign setup: { chapter, kicker, title, place, objectives: [{ icon, text }] },
 * or null when the setup is not a campaign mission. The objectives are the ones the panel shows at the start (not
 * hidden ones), the required first and the optional ones marked.
 */
export function missionCardSpec(setup) {
  const m = setup && typeof setup.campaign === 'string' ? MISSION_BY_ID[setup.campaign] : null;
  const c = m ? chapterOf(m) : null;
  if (!m || !c) return null;
  const shown = (m.objectives || []).filter((o) => !o.hidden && o.kind !== 'protect');
  const guard = (m.objectives || []).filter((o) => !o.hidden && o.kind === 'protect');
  const objectives = [
    ...shown.filter((o) => !o.optional).map((o) => ({ icon: o.icon || '•', text: o.text, optional: false })),
    ...guard.map((o) => ({ icon: o.icon || '🛡️', text: o.text, optional: false })),
    ...shown.filter((o) => o.optional).map((o) => ({ icon: o.icon || '★', text: o.text, optional: true })),
  ];
  return {
    chapter: c,
    mission: m,
    kicker: `${c.chapter} · ${c.title} · Mission ${m.n} of ${c.missions.length}`,
    title: m.title,
    place: m.place,
    objectives,
  };
}

/** The mission card, or null when the setup is not a campaign mission (the caller keeps the plain veil). */
export function buildMissionCard(setup) {
  const spec = missionCardSpec(setup);
  if (!spec) return null;
  const wrap = el('div', `mw-ld-mission is-${spec.chapter.id}`);
  wrap.append(el('div', 'mw-ld-kicker', spec.kicker), el('div', 'mw-ld-title', spec.title), el('div', 'mw-ld-place', spec.place));
  const diffId = setup && (setup.campaignDiff || setup.campaignDifficulty);
  const diff = diffId ? DIFFICULTY_BY_ID[diffId] : null;
  const { relics, councilCount } = loadoutSummary(setup);
  if (diff || relics.length || councilCount > 0) {
    const strip = el('div', 'mw-ld-loadout');
    if (diff) {
      const mText = diff.mult === 1 ? '1.0× Favor & XP' : `${diff.mult.toFixed(1)}× Favor & XP`;
      strip.append(el('span', 'mw-ld-badge', `${diff.icon} ${diff.name} · ${mText}`));
    }
    if (councilCount > 0) strip.append(el('span', 'mw-ld-badge is-wc', `⚒️ ${councilCount} War Council Blessing${councilCount === 1 ? '' : 's'}`));
    for (const r of relics) strip.append(el('span', 'mw-ld-badge is-relic', `${r.icon} ${r.name}`));
    wrap.append(strip);
  }
  let progress = null;
  let prog = null;
  try {
    progress = getProgress();
    prog = getProgression();
  } catch {
    progress = null;
    prog = null;
  }
  try {
    const map = buildChapterMap(spec.chapter, {
      isOpen: (x) => x === spec.mission || (progress ? isUnlocked(x.id, progress) : x.n <= spec.mission.n),
      isWon: (x) => (progress ? !!progress.won[x.id] : x.n < spec.mission.n),
      starsOf: (x) => (prog && prog.missionStars && prog.missionStars[x.id] ? prog.missionStars[x.id].stars : (progress && progress.won[x.id] ? 1 : 0)),
      onPick: () => {},
    });
    map.select(spec.mission);
    const frame = el('div', 'mw-ld-mapframe');
    frame.append(map.el);
    wrap.append(frame);
  } catch {
    // No SVG support (a test DOM): the card still has its words.
  }
  if (spec.objectives.length) {
    const list = el('ul', 'mw-ld-goals');
    spec.objectives.forEach((o, i) => {
      const li = el('li', `mw-ld-goal${o.optional ? ' is-optional' : ''}`);
      li.style.setProperty('--i', String(i));
      li.append(el('span', 'mw-ld-goal-icon', o.icon), el('span', 'mw-ld-goal-text', o.optional ? `${o.text} (bonus)` : o.text));
      list.append(li);
    });
    wrap.append(list);
  }
  return wrap;
}

/** What the guided first match's card shows: { kicker, title, place, steps: [{ n, icon, text }] }, or null. */
export function tutorialCardSpec(setup) {
  if (!setup || !setup.tutorial) return null;
  const steps = TUTORIAL_STEPS.map((s, i) => ({ n: i + 1, icon: s.icon || '•', text: s.title }));
  return {
    kicker: 'Learn to Play · A guided first match',
    title: 'Your First Battle',
    place: `${steps.length} steps, one at a time, against a sleeping camp of raiders`,
    steps,
  };
}

/** The guided first match's card, or null for any other setup. */
export function buildTutorialCard(setup) {
  const spec = tutorialCardSpec(setup);
  if (!spec) return null;
  const wrap = el('div', 'mw-ld-mission is-tutorial');
  wrap.append(el('div', 'mw-ld-kicker', spec.kicker), el('div', 'mw-ld-title', spec.title), el('div', 'mw-ld-place', spec.place));
  const list = el('ol', 'mw-ld-steps');
  list.style.setProperty('--rows', String(Math.ceil(spec.steps.length / 2))); // two columns, read down each
  spec.steps.forEach((st, i) => {
    const li = el('li', 'mw-ld-step');
    li.style.setProperty('--i', String(i));
    li.append(el('span', 'mw-ld-step-n', String(st.n)), el('span', 'mw-ld-step-icon', st.icon), el('span', 'mw-ld-step-text', st.text));
    list.append(li);
  });
  wrap.append(list);
  return wrap;
}
