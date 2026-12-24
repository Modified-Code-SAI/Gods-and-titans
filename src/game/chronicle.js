// The match's chronicle (DESIGN 9, "After-game chronicle"): every SAMPLE_EVERY seconds of game
// time it writes down each player's score, army, resources and kills from the snapshot, so the
// game-over screen can draw them as lines over time, and it hands out the awards. Client-side
// only: the numbers already ride in each snapshot's player records (stats, tier, up), so nothing
// new is sent over the wire and a client charts the same match the host does.
//
//   const chronicle = new Chronicle({ viewState }).attach();
//   chronicle.samples          // [{ t, p: [{ score, army, res, kills }, …] }, …]
//   chronicle.peakArmy[i]      // the largest army player i fielded
//   awardsFor(players, chronicle.peakArmy)
//   chronicle.dispose();
import { scoreOf } from '../data/score.js';
import { UNITS } from '../data/index.js';
import { POWERS } from '../data/powers.js';
import { getBoon } from '../data/progression.js';

const MAX_MILESTONES = 28;

/** Seconds of game time between two samples. */
export const SAMPLE_EVERY = 30;

/** The lines the timeline can draw: key, label, and how to read it from a player record. */
export const METRICS = [
  { key: 'score', label: 'Score', read: (p) => scoreOf(p).total },
  { key: 'army', label: 'Army', read: (p) => (p.stats && p.stats.army) || 0 },
  { key: 'res', label: 'Resources', read: (p) => { const st = p.stats || {}; return (st.gathered || 0) + (st.faith || 0); } },
  { key: 'kills', label: 'Kills', read: (p) => (p.stats && p.stats.kills) || 0 },
];

export class Chronicle {
  constructor({ viewState } = {}) {
    this.viewState = viewState || null;
    this.off = null;
    this.reset();
  }

  attach() {
    if (this.viewState && !this.off) this.off = this.viewState.on('snapshot', () => this.observe(this.viewState));
    return this;
  }

  dispose() {
    if (this.off) this.off();
    this.off = null;
  }

  reset() {
    this.samples = [];
    this.peakArmy = [];
    this.milestones = [];
    this.next = 0; // game time of the next sample
    this.closed = false; // the game is over and its last sample is written
  }

  /** Prune samples and milestones after `t` when game time rolls back (host migration). */
  resetTime(t = 0) {
    while (this.samples.length && this.samples[this.samples.length - 1].t > t) this.samples.pop();
    while (this.milestones.length && this.milestones[this.milestones.length - 1].t > t) this.milestones.pop();
    const last = this.samples[this.samples.length - 1];
    this.next = last ? (Math.floor(last.t / SAMPLE_EVERY) + 1) * SAMPLE_EVERY : 0;
  }

  /** Record key match turning points for Timeline chart markers (client-side only, zero wire traffic). */
  noteEvent(ev) {
    if (!ev || this.closed || this.milestones.length >= MAX_MILESTONES) return;
    const vs = this.viewState;
    const t = vs && Number.isFinite(vs.time) ? vs.time : 0;
    if (ev.type === 'tierUp' && Number.isInteger(ev.player) && ev.player >= 0) {
      const age = ev.tier === 2 ? 'Town' : ev.tier === 3 ? 'City' : `Tier ${ev.tier}`;
      this.milestones.push({ t, kind: ev.tier >= 3 ? 'city' : 'town', player: ev.player, label: `Reached ${age}` });
    } else if (ev.type === 'spawn' && Number.isInteger(ev.o) && ev.o >= 0) {
      const def = UNITS[ev.t];
      if (def && (def.class === 'god' || def.class === 'titan')) {
        this.milestones.push({ t, kind: def.class, player: ev.o, label: `Summoned ${def.name}` });
      }
    } else if (ev.type === 'godPower' && Number.isInteger(ev.player) && ev.player >= 0) {
      const pw = Object.hasOwn(POWERS, ev.power) ? POWERS[ev.power] : null;
      this.milestones.push({ t, kind: 'power', player: ev.player, label: pw ? `Cast ${pw.name}` : 'God Power' });
    } else if (ev.type === 'boonChosen' && Number.isInteger(ev.player) && ev.player >= 0) {
      const bn = getBoon(ev.boon);
      this.milestones.push({ t, kind: 'boon', player: ev.player, label: bn ? `Oracle: ${bn.name}` : 'Oracle Blessing' });
    }
  }

  /** Read one view (ViewState or anything with time, players and gameOver). */
  observe(vs) {
    const players = (vs && vs.players) || [];
    if (!players.length || this.closed) return;
    const t = Number.isFinite(vs.time) ? vs.time : 0;
    const prev = this.samples[this.samples.length - 1];
    if (prev && t < prev.t) this.resetTime(t);
    players.forEach((p, i) => {
      const army = (p && p.stats && p.stats.army) || 0;
      if (!(this.peakArmy[i] >= army)) this.peakArmy[i] = army;
    });
    const over = !!vs.gameOver;
    if (t >= this.next || over) {
      const last = this.samples[this.samples.length - 1];
      const sample = { t, p: players.map((p) => Object.fromEntries(METRICS.map((m) => [m.key, m.read(p || {})]))) };
      if (last && last.t === t) this.samples[this.samples.length - 1] = sample;
      else this.samples.push(sample);
      this.next = (Math.floor(t / SAMPLE_EVERY) + 1) * SAMPLE_EVERY;
    }
    if (over) this.closed = true;
  }

  /** One player's line for a metric: [[t, value], …]. */
  series(metric, index) {
    return this.samples.map((s) => [s.t, (s.p[index] && s.p[index][metric]) || 0]);
  }
}

/**
 * The awards, Age of Empires style: each goes to the player (or the players, on a tie) with the
 * most of something, and only when there is something to show for it.
 */
export const AWARDS = [
  { id: 'warlord', icon: '⚔️', title: 'Warlord', what: 'most enemies slain', read: (p) => (p.stats && p.stats.kills) || 0 },
  { id: 'conqueror', icon: '🔥', title: 'Conqueror', what: 'most enemy buildings razed', read: (p) => (p.stats && p.stats.razed) || 0 },
  { id: 'tactician', icon: '🎯', title: 'Tactician', what: 'best trade: worth destroyed less worth lost', read: (p) => { const st = p.stats || {}; return (st.killValue || 0) - (st.lostValue || 0); } },
  { id: 'marshal', icon: '🛡️', title: 'Marshal', what: 'largest army fielded', read: (p, peak) => peak || 0 },
  { id: 'treasurer', icon: '💰', title: 'Treasurer', what: 'most gold and wood gathered', read: (p) => (p.stats && p.stats.gathered) || 0 },
  { id: 'prophet', icon: '🙏', title: 'Prophet', what: 'most faith earned', read: (p) => (p.stats && p.stats.faith) || 0 },
  { id: 'architect', icon: '🏛️', title: 'Architect', what: 'most buildings raised', read: (p) => (p.stats && p.stats.buildings) || 0 },
];

/** [{ id, icon, title, what, value, winners: [player index…] }] for the awards someone earned. */
export function awardsFor(players, peakArmy = []) {
  const list = (players || []).map((p, i) => ({ p: p || {}, i: Number.isInteger(p && p.i) ? p.i : i }));
  if (list.length < 2) return [];
  const out = [];
  for (const a of AWARDS) {
    let best = 0;
    let winners = [];
    for (const { p, i } of list) {
      const v = a.read(p, peakArmy[i]);
      if (v > best) {
        best = v;
        winners = [i];
      } else if (v === best && v > 0) winners.push(i);
    }
    if (best > 0 && winners.length < list.length) out.push({ id: a.id, icon: a.icon, title: a.title, what: a.what, value: best, winners });
  }
  return out;
}
