// In-match combat momentum & killstreak tracker (view-side, zero sim mutation).
// Watches ViewState snapshots and combat events for player `myIndex` and emits
// punchy, non-spammy dopamine callouts: First Blood, Battle Frenzy, Warpath,
// Divine Wrath, Unstoppable, Mythic Rampage, Godslayer, Titanbreaker, Siegebreaker.
import { UNITS } from '../data/index.js';

export const STREAK_WINDOW_S = 18;
export const CALLOUT_COOLDOWN_S = 3.2;

export const STREAK_TIERS = Object.freeze([
  { kills: 3, id: 'frenzy', title: 'Battle Frenzy', sub: '3 enemies slain in rapid succession', icon: '⚔️', tone: 'gold' },
  { kills: 6, id: 'warpath', title: 'Warpath', sub: '6 kills — your army surges forward', icon: '🔥', tone: 'gold' },
  { kills: 10, id: 'wrath', title: 'Divine Wrath', sub: '10 kills — foes scatter before you', icon: '⚡', tone: 'crimson' },
  { kills: 16, id: 'unstoppable', title: 'Unstoppable', sub: '16 kills — an unbroken tide of glory', icon: '👑', tone: 'divine' },
  { kills: 25, id: 'rampage', title: 'Mythic Rampage', sub: '25 kills — songs will be sung of this battle', icon: '🌟', tone: 'divine' },
]);

export class MomentumTracker {
  /**
   * @param {{ viewState: object, onCallout: (c: object) => void }} opts
   */
  constructor({ viewState, onCallout }) {
    this.vs = viewState;
    this.onCallout = onCallout;
    this.offs = [];
    this.reset();
  }

  reset() {
    this.seeded = false;
    this.lastKills = 0;
    this.lastRazed = 0;
    this.firstBloodDone = false;
    this.streakKills = 0;
    this.streakTier = -1;
    this.lastKillTime = -Infinity;
    this.lastCalloutTime = -Infinity;
    this.bestStreak = 0;
  }

  attach() {
    this.offs.push(this.vs.on('snapshot', () => this.onSnapshot()));
    this.offs.push(this.vs.on('*', (ev) => this.onEvent(ev)));
    return this;
  }

  dispose() {
    for (const off of this.offs.splice(0)) off();
  }

  fire(callout, force = false) {
    const t = this.vs.time || 0;
    if (!force && t - this.lastCalloutTime < CALLOUT_COOLDOWN_S) return false;
    this.lastCalloutTime = t;
    if (typeof this.onCallout === 'function') this.onCallout(callout);
    return true;
  }

  onSnapshot() {
    const vs = this.vs;
    const me = vs.me;
    if (!me || me.defeated || vs.gameOver) return;
    const st = me.stats || {};
    const kills = Math.max(0, Math.floor(st.kills || 0));
    const razed = Math.max(0, Math.floor(st.razed || 0));
    const t = vs.time || 0;

    if (!this.seeded) {
      this.seeded = true;
      this.lastKills = kills;
      this.lastRazed = razed;
      if (kills > 0) this.firstBloodDone = true;
      return;
    }

    const dk = kills - this.lastKills;
    const dr = razed - this.lastRazed;
    this.lastKills = kills;
    this.lastRazed = razed;

    if (t - this.lastKillTime > STREAK_WINDOW_S && this.streakKills > 0) {
      this.streakKills = 0;
      this.streakTier = -1;
    }

    if (dk > 0) {
      if (t - this.lastKillTime <= STREAK_WINDOW_S) this.streakKills += dk;
      else {
        this.streakKills = dk;
        this.streakTier = -1;
      }
      this.lastKillTime = t;
      if (this.streakKills > this.bestStreak) this.bestStreak = this.streakKills;

      if (!this.firstBloodDone) {
        this.firstBloodDone = true;
        if (this.streakKills < STREAK_TIERS[0].kills) {
          this.fire({ id: 'first_blood', title: 'First Blood', sub: 'First enemy felled in battle', icon: '⚔️', tone: 'gold', count: kills }, true);
        }
      }

      let highest = this.streakTier;
      for (let i = 0; i < STREAK_TIERS.length; i++) {
        if (this.streakKills >= STREAK_TIERS[i].kills) highest = i;
      }
      if (highest > this.streakTier) {
        this.streakTier = highest;
        const tier = STREAK_TIERS[highest];
        this.fire({ ...tier, count: this.streakKills }, true);
      }
    }

    if (dr > 0 && razed >= 3 && Math.floor((razed - dr) / 3) < Math.floor(razed / 3)) {
      this.fire({ id: 'siegebreaker', title: 'Siegebreaker', sub: `${razed} enemy structures razed`, icon: '💥', tone: 'crimson', count: razed });
    }
  }

  onEvent(ev) {
    const vs = this.vs;
    if (!ev || vs.gameOver || !vs.me || vs.me.defeated) return;
    if (ev.type === 'death' && ev.k === 'u' && ev.o >= 0 && vs.isEnemy(ev.o) && vs.isVisibleAt(ev.x, ev.y)) {
      const def = UNITS[ev.t];
      if (!def) return;
      if (def.class === 'titan') {
        this.fire({ id: 'titanbreaker', title: 'Titanbreaker!', sub: `${def.name} has been brought down`, icon: '🌋', tone: 'divine' }, true);
      } else if (def.class === 'god') {
        this.fire({ id: 'godslayer', title: 'Godslayer!', sub: `${def.name} has fallen on the field`, icon: '⚡', tone: 'crimson' }, true);
      }
    } else if (ev.type === 'relic' && ev.ev === 'house' && ev.player === vs.myIndex) {
      this.fire({ id: 'relic_housed', title: 'Relic Enshrined', sub: 'Its blessing now strengthens your realm', icon: '💎', tone: 'gold' }, true);
    }
  }
}
