// Non-blocking Oracle Boon Draft Bar (Wave 3): slides cleanly above the bottom HUD
// whenever `me.bo` holds an active offer of up to 3 in-match blessings. Players can click
// a card, press Alt+1 / Alt+2 / Alt+3, or minimize the bar to a glowing pill mid-battle.
import { el, setHidden } from './hud-dom.js';
import { ORACLE_BOON_BY_ID } from '../data/progression.js';
import { sfx } from '../audio/sfx.js';

const BOON_CAT_BY_TAG = Object.freeze({
  offense: 'offense',
  siege: 'offense',
  defense: 'defense',
  economy: 'economy',
  sustain: 'economy',
  faith: 'divinity',
  divinity: 'divinity',
  tempo: 'tempo',
  creatures: 'tempo',
});

/** Semantic category key for an Oracle Boon tag (used for instant-read card accents). */
export function boonCategoryKey(tag) {
  return BOON_CAT_BY_TAG[String(tag || '').toLowerCase()] || 'divinity';
}

export class BoonBar {
  /**
   * @param {{ onPick: (boonId: string) => void }} opts
   */
  constructor({ onPick }) {
    this.onPick = onPick;
    this.choices = [];
    this.sig = '';
    this.minimized = false;
    this.root = el('div', 'hud-boon-wrap');
    this.root.hidden = true;
    this.build();
  }

  build() {
    this.pill = el('button', 'hud-boon-pill hud-panel',
      el('span', 'hud-boon-pill-ico', '🔮'),
      el('span', 'hud-boon-pill-txt', 'Oracle Boon Ready'),
      el('kbd', 'hud-boon-pill-key', 'Alt+1–3'));
    this.pill.type = 'button';
    this.pill.tabIndex = -1;
    this.pill.hidden = true;
    this.pill.addEventListener('click', () => {
      this.minimized = false;
      this.syncVisibility();
    });

    const minBtn = el('button', 'hud-boon-min', 'Hide');
    minBtn.type = 'button';
    minBtn.tabIndex = -1;
    minBtn.title = 'Minimize while fighting (Alt+1–3 still picks a boon)';
    minBtn.addEventListener('click', () => {
      this.minimized = true;
      this.syncVisibility();
    });

    this.head = el('div', 'hud-boon-head',
      el('div', 'hud-boon-head-l',
        el('span', 'hud-boon-ico', '🔮'),
        el('span', 'hud-boon-title', 'Oracle\'s Blessing'),
        el('span', 'hud-boon-sub', 'Choose one blessing for this battle')),
      minBtn);
    this.cards = el('div', 'hud-boon-cards');
    this.panel = el('div', 'hud-boon hud-panel', this.head, this.cards);
    this.panel.setAttribute('role', 'region');
    this.panel.setAttribute('aria-label', 'Oracle Boon Draft');
    this.root.append(this.pill, this.panel);
  }

  get showing() {
    return this.choices.length > 0 && !this.root.hidden;
  }

  syncVisibility() {
    const has = this.choices.length > 0;
    setHidden(this.root, !has);
    setHidden(this.panel, !has || this.minimized);
    setHidden(this.pill, !has || !this.minimized);
  }

  /** Pick choice slot 0..2 (e.g. from Alt+1..3). Returns true if dispatched. */
  pickIndex(idx) {
    if (!this.showing || !Number.isInteger(idx) || idx < 0 || idx >= this.choices.length) return false;
    const id = this.choices[idx];
    if (typeof this.onPick === 'function') this.onPick(id);
    return true;
  }

  update(me, blocked = false) {
    const offer = me && !me.defeated && !blocked && Array.isArray(me.bo) && me.bo.length ? me.bo : [];
    const sig = offer.join('|');
    if (sig !== this.sig) {
      this.sig = sig;
      this.choices = offer.slice();
      if (offer.length) {
        this.minimized = false;
        this.renderCards();
      } else {
        this.cards.textContent = '';
      }
    }
    this.syncVisibility();
  }

  renderCards() {
    this.cards.textContent = '';
    this.choices.forEach((id, idx) => {
      const b = ORACLE_BOON_BY_ID[id];
      if (!b) return;
      const cat = boonCategoryKey(b.tag);
      const btn = el('button', `hud-boon-card is-cat-${cat}${b.tier >= 2 ? ' is-tier2' : ''}`,
        el('div', 'hud-boon-card-top',
          el('span', 'hud-boon-card-ico', b.icon || '✨'),
          el('span', 'hud-boon-card-tag', b.tag || 'Blessing'),
          b.tier >= 2 ? el('span', 'hud-boon-card-mythic', '★ Mythic') : null,
          el('kbd', 'hud-boon-card-key', `Alt+${idx + 1}`)),
        el('div', 'hud-boon-card-name', b.name),
        el('div', 'hud-boon-card-desc', b.description));
      btn.type = 'button';
      btn.tabIndex = -1;
      btn.dataset.boon = id;
      btn.dataset.cat = cat;
      btn.addEventListener('pointerenter', (e) => { if (e && e.pointerType !== 'touch') sfx.play('hover'); });
      btn.addEventListener('click', () => this.pickIndex(idx));
      this.cards.appendChild(btn);
    });
  }

  dispose() {
    this.choices = [];
    this.sig = '';
    this.root.textContent = '';
  }
}
