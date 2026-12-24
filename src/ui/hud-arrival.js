// The arrival card (DESIGN 9, battle HUD): when one of my gods answers the call or my Titan rises, a carved plate
// slides down under the top bar for a few seconds: the hero's icon in a glowing ring, "Answers your call" or "Has
// risen", the name in carved gold, the title, and the powers it brings. The feed keeps its message (the log for screen
// readers); the card is the moment. An enemy's Titan, and the boss of a Trial of the Titans wave, get the same card
// in red (arrivalSpec's foe and wave), with the powers to watch out for. The same card marks my
// settlement growing into a Town or a City (ageSpec): the new tier's name and what it opens (units, buildings, the
// god power of that tier).
import { el } from './hud-dom.js';
import { sfx } from '../audio/sfx.js';
import { PANTHEONS, UNITS, BUILDINGS, POWERS } from '../data/index.js';
import { tierName } from './hud-data.js';

const AGE_ICONS = ['🏘️', '🏘️', '🏰'];
const POWER_TIERS = ['Village Blessing', 'Town Strike', 'City Cataclysm'];

export const ARRIVAL_MS = 5200;

/**
 * What the card shows for a unit type: { kind: 'god'|'titan'|'foe', kicker, name, title, pantheon, icon, powers: [{ icon, name }] },
 * or null for anything but a god or a Titan. `foe` (an enemy's name) makes it the red card of an enemy Titan;
 * `wave` (a number, with the wave's `count`) the red card of the Trial of the Titans' boss, which may be any monster.
 */
export function arrivalSpec(def, { foe = null, wave = null, count = 1 } = {}) {
  if (!def) return null;
  const boss = Number.isFinite(wave);
  if (!boss && def.class !== 'god' && def.class !== 'titan') return null;
  const titan = def.class === 'titan';
  const pan = def.pantheon && Object.hasOwn(PANTHEONS, def.pantheon) ? PANTHEONS[def.pantheon] : null;
  let kicker = titan ? 'Your Titan has risen' : 'A god answers your call';
  if (boss) kicker = count > 1 ? `Wave ${wave} · It leads ${count - 1} monsters` : `Wave ${wave} · The Titans send their champion`;
  else if (foe) kicker = titan ? `${foe}'s Titan has risen` : `${foe} calls a god`;
  return {
    kind: boss || foe ? 'foe' : titan ? 'titan' : 'god',
    kicker,
    name: String(def.name || ''),
    title: String(def.title || ''),
    pantheon: pan && pan.name ? pan.name : '',
    icon: def.icon || (titan ? '🗿' : '⚡'),
    powers: (def.abilities || []).filter((a) => a && a.name).slice(0, 4).map((a) => ({ icon: a.icon || '✦', name: a.name })),
  };
}

/**
 * The card for my settlement reaching `tier` (2 Town, 3 City) as pantheon `pantheon`: { kind: 'age', kicker, name,
 * title, icon, powers: what the tier opens [{ icon, name }] }, or null for tier 1 or less.
 */
export function ageSpec(tier, pantheon) {
  const t = Math.floor(Number(tier));
  if (!(t >= 2)) return null;
  const mine = (x) => !x.pantheon || x.pantheon === pantheon;
  const units = Object.values(UNITS).filter((u) => u.tier === t && u.class !== 'minion' && mine(u) && u.producedAt);
  const order = { titan: 0, god: 1, creature: 2 };
  units.sort((a, b) => (order[a.class] ?? 3) - (order[b.class] ?? 3));
  const builds = Object.values(BUILDINGS).filter((b) => b.tier === t && mine(b));
  const powers = Object.values(POWERS).filter((p) => p.tier === t && p.pantheon === pantheon);
  const opens = [...powers, ...units, ...builds].filter((x) => x && x.name).slice(0, 5).map((x) => ({ icon: x.icon || '✦', name: x.name }));
  return {
    kind: 'age',
    kicker: `Your ${tierName(t - 1)} has grown`,
    name: `A ${tierName(t)}`,
    title: `Age ${Math.min(t, 3)} of 3`,
    pantheon: '',
    icon: AGE_ICONS[Math.min(t, 3) - 1],
    powers: opens,
  };
}

/**
 * The card for a dramatic God Power cast (Town Strike or City Cataclysm): own casts glow in gold/titan violet,
 * enemy cataclysms flash in red warning framing.
 */
export function powerSpec(pw, { foe = null } = {}) {
  if (!pw || !pw.name) return null;
  const tier = Math.max(1, Math.min(3, Math.floor(Number(pw.tier) || 1)));
  const pan = pw.pantheon && Object.hasOwn(PANTHEONS, pw.pantheon) ? PANTHEONS[pw.pantheon] : null;
  const kicker = foe
    ? `${foe} unleashes a God Power`
    : tier >= 3 ? 'City Cataclysm Unleashed' : tier === 2 ? 'God Power Unleashed' : 'Divine Blessing Invoked';
  return {
    kind: foe ? 'foe' : tier >= 3 ? 'titan' : 'god',
    kicker,
    name: String(pw.name),
    title: POWER_TIERS[tier - 1] || 'God Power',
    pantheon: pan && pan.name ? pan.name : '',
    icon: pw.icon || '⚡',
    powers: [],
  };
}

export class ArrivalCard {
  constructor() {
    this.el = el('div', 'hud-arrival');
    this.el.hidden = true;
    this.el.setAttribute('role', 'status');
    this.timer = 0;
    this._onFocus = null;
    this.el.addEventListener('click', (e) => {
      if (!this._onFocus) return;
      if (e && e.stopPropagation) e.stopPropagation();
      sfx.play('click');
      this._onFocus();
    });
  }

  /** Shows the card for a god or Titan type; returns whether it showed. */
  show(def, opts) {
    return this.showSpec(arrivalSpec(def, opts), opts);
  }

  /** Shows a card spec (arrivalSpec, ageSpec); returns whether it showed. */
  showSpec(s, opts = null) {
    if (!s) return false;
    const onFocus = opts && typeof opts.onFocus === 'function' ? opts.onFocus : null;
    this._onFocus = onFocus;
    const ring = el('div', 'hud-arrival-ring', el('span', 'hud-arrival-icon', s.icon));
    const kickerText = onFocus ? `${s.kicker} · Click to view` : s.kicker;
    const text = el('div', 'hud-arrival-text',
      el('div', 'hud-arrival-kicker', kickerText),
      el('div', 'hud-arrival-name', s.name),
      el('div', 'hud-arrival-title', [s.title, s.pantheon].filter(Boolean).join(' · ')));
    if (s.powers.length) {
      if (s.kind === 'age') text.appendChild(el('div', 'hud-arrival-opens', 'Now open'));
      text.appendChild(el('div', 'hud-arrival-powers', s.powers.map((p) => el('span', 'hud-arrival-power', el('i', null, p.icon), p.name))));
    }
    this.el.replaceChildren(ring, text);
    this.el.className = `hud-arrival is-${s.kind}${onFocus ? ' is-clickable' : ''}`;
    this.el.setAttribute('aria-label', `${s.kicker}: ${s.name}, ${s.title}`);
    this.el.title = onFocus ? 'Click to focus the camera here' : '';
    this.el.hidden = false;
    void this.el.offsetWidth;
    this.el.classList.add('is-on');
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.el.classList.remove('is-on');
      this._onFocus = null;
      this.timer = setTimeout(() => (this.el.hidden = true), 600);
    }, ARRIVAL_MS);
    return true;
  }

  get showing() {
    return !this.el.hidden;
  }

  cleanup() {
    clearTimeout(this.timer);
  }
}
