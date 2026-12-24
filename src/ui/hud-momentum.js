// Carved top-center combat momentum & killstreak callout ribbon.
// Displays brief, high-energy badges (First Blood, Battle Frenzy, Godslayer, Titanbreaker)
// cleanly beneath the top bar without colliding with ArrivalCard or blocking mouse input.
import { el } from './hud-dom.js';

const MOMENTUM_MS = 2800;

export class MomentumBanner {
  constructor() {
    this.el = el('div', 'hud-momentum');
    this.el.hidden = true;
    this.el.setAttribute('role', 'status');
    this.el.setAttribute('aria-live', 'polite');
    this.timer = 0;
    this.hideTimer = 0;
  }

  show(callout) {
    if (!callout || !callout.title) return false;
    const tone = callout.tone || 'gold';
    const ico = el('span', 'hud-mom-ico', callout.icon || '⚔️');
    const title = el('span', 'hud-mom-title', callout.title);
    const sub = callout.sub ? el('span', 'hud-mom-sub', callout.sub) : null;
    const body = el('div', 'hud-mom-body', title, ...(sub ? [sub] : []));
    this.el.replaceChildren(ico, body);
    this.el.className = `hud-momentum is-${tone}`;
    this.el.hidden = false;
    void this.el.offsetWidth;
    this.el.classList.add('is-on');
    clearTimeout(this.timer);
    clearTimeout(this.hideTimer);
    this.timer = setTimeout(() => {
      this.el.classList.remove('is-on');
      this.hideTimer = setTimeout(() => (this.el.hidden = true), 360);
    }, MOMENTUM_MS);
    return true;
  }

  hide() {
    clearTimeout(this.timer);
    clearTimeout(this.hideTimer);
    this.el.classList.remove('is-on');
    this.el.hidden = true;
  }

  cleanup() {
    clearTimeout(this.timer);
    clearTimeout(this.hideTimer);
  }
}
