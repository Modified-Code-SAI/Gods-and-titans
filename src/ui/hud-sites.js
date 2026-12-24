// The Sacred Sites chip in the HUD's top bar (DESIGN 5.11 and 9): how many of the map's
// sacred sites your side holds and, with Sacred Victory on, the countdown of whichever side
// holds them all. Pure: reads the ViewState, returns what to show (hud.js draws it).
import { SITE_FAITH, SACRED_HOLD, SACRED_NAME } from '../config.js';
import { peaceClock } from '../sim/peace.js';

/** The emblem of a sacred site (chip, alerts, How to Play). */
export const SITE_ICON = '🛐';

/** Seconds left on a Sacred Victory countdown at which the alerts speak up once. */
export const SACRED_WARNINGS = [120, 60, 30];

/** The chip's tooltip. */
export function siteChipTitle(vs) {
  const lines = [`Sacred sites held by your side. A Worshipper or Priest standing at a site with no enemy near captures it; each site you hold gives ${SITE_FAITH} faith a second.`];
  if (vs.sacredVictoryOn()) lines.push(`${SACRED_NAME} is on: the side that holds every site for ${SACRED_HOLD / 60} minutes in a row wins.`);
  lines.push('Click to jump the camera between Sacred Sites.');
  return lines.join('\n');
}

/**
 * Sacred Sites ordered for strategic camera cycling: contested/capturing first, then
 * uncaptured/enemy, then already held by our side. Pure, always fog-safe (map landmarks).
 */
export function orderedSites(vs) {
  const list = (vs && Array.isArray(vs.sites)) ? vs.sites : [];
  if (!list.length) return [];
  const team = vs.myTeam;
  const rank = (s) => {
    if (s.cn || (s.p > 0 && s.p < 1)) return 0; // contested or actively capturing
    const own = Number.isInteger(s.o) && s.o >= 0 && vs.players && vs.players[s.o] && vs.players[s.o].team === team;
    return own ? 2 : 1;
  };
  return list
    .map((s, idx) => ({ x: s.x, y: s.y, idx, r: rank(s) }))
    .filter((s) => Number.isFinite(s.x) && Number.isFinite(s.y))
    .sort((a, b) => (a.r - b.r) || (a.idx - b.idx));
}

/**
 * Fog-safe known Relic coordinates for top-bar camera cycling (never reveals unexplored relics!).
 * Priority: free unclaimed ground relics -> carried -> known guarded -> housed in visible Temple.
 */
export function knownRelicTargets(vs) {
  const list = (vs && Array.isArray(vs.relics)) ? vs.relics : [];
  if (!list.length) return [];
  const out = [];
  for (const r of list) {
    if (!r) continue;
    if (r.s === 'g' || r.s === 'k') {
      if (typeof vs.relicKnown === 'function' && !vs.relicKnown(r)) continue;
      if (Number.isFinite(r.x) && Number.isFinite(r.y)) out.push({ x: r.x, y: r.y, prio: r.s === 'g' ? 0 : 2, i: r.i ?? 0 });
    } else if (r.s === 'c') {
      const u = vs.entities && vs.entities.get(r.c);
      if (u && (typeof vs.isEntityVisible !== 'function' || vs.isEntityVisible(u))) {
        out.push({ x: u.ix ?? u.x, y: u.iy ?? u.y, prio: 1, i: r.i ?? 0 });
      }
    } else if (r.s === 'h') {
      const b = vs.entities && vs.entities.get(r.b);
      if (b && (typeof vs.isEntityVisible !== 'function' || vs.isEntityVisible(b))) {
        out.push({ x: b.x, y: b.y, prio: 3, i: r.i ?? 0 });
      }
    }
  }
  return out.sort((a, b) => (a.prio - b.prio) || (a.i - b.i));
}

/**
 * What the chip shows: { hidden, text, cls } where cls is '' (nobody holds them all), 'is-ours' (my
 * side's Sacred Victory clock runs) or 'is-theirs' (a rival's does).
 */
export function siteChip(vs) {
  const total = vs.sites.length;
  if (!total) return { hidden: true, text: '', cls: '' };
  const team = vs.myTeam;
  const held = team === null || team === undefined ? 0 : vs.sitesHeld(team);
  let text = `${held}/${total}`;
  let cls = '';
  if (vs.sacred) {
    text += ` · ${peaceClock(vs.sacredLeft())}`;
    cls = vs.sacred.tm === team ? 'is-ours' : 'is-theirs';
  }
  return { hidden: false, text, cls };
}

/** The line shown once as a game with Sacred Victory opens. */
export function sacredStartText() {
  return `${SACRED_NAME} is on: hold every sacred site ${SITE_ICON} for ${SACRED_HOLD / 60} minutes to win. Send a Worshipper or Priest to capture one.`;
}

/** "2 minutes" / "30 seconds". */
export function sacredWhen(sec) {
  return sec >= 60 ? `${Math.round(sec / 60)} minute${sec === 60 ? '' : 's'}` : `${sec} seconds`;
}
