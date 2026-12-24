// Painted character portrait dialogue banner for campaign story moments (Wave 4).
// Replaces plain toast-only narrative speech with a gilded speaker medallion, character
// title, voice indicator, XAG >= 4.5:1 readable subtitles, and click-to-dismiss.
import { el } from './hud-dom.js';

const BASE_DWELL_MS = 6200;
const MS_PER_CHAR = 38;
const MAX_DWELL_MS = 11500;

export class DialogueBanner {
  constructor() {
    this.el = el('div', 'hud-dialogue');
    this.el.hidden = true;
    this.el.setAttribute('role', 'status');
    this.el.setAttribute('aria-live', 'polite');
    this.timer = 0;
    this.hideTimer = 0;
  }

  /**
   * Show a spoken campaign character line.
   * @param {{ name: string, title: string, icon: string, accent?: string, host?: 'ally'|'enemy', text: string }} spec
   */
  show(spec) {
    if (!spec || !spec.text) return false;
    const host = spec.host === 'enemy' ? 'enemy' : 'ally';
    const closeBtn = el('button', 'hud-dlg-close', '✕');
    closeBtn.type = 'button';
    closeBtn.tabIndex = -1;
    closeBtn.setAttribute('aria-label', 'Dismiss dialogue');
    closeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.hide();
    });

    const portrait = el('div', 'hud-dlg-portrait',
      el('span', 'hud-dlg-ico', spec.icon || '📜'),
      el('span', 'hud-dlg-pulse'));
    const meta = el('div', 'hud-dlg-meta',
      el('span', 'hud-dlg-name', spec.name || 'Narrator'),
      spec.title ? el('span', 'hud-dlg-title', spec.title) : null);
    const quote = el('p', 'hud-dlg-text', `“${spec.text}”`);
    const body = el('div', 'hud-dlg-body', meta, quote);
    const dwell = Math.min(MAX_DWELL_MS, Math.max(BASE_DWELL_MS, 2600 + spec.text.length * MS_PER_CHAR));
    const bar = el('i', 'hud-dlg-bar');
    bar.style.setProperty('--dlg-ms', `${dwell}ms`);
    this.el.replaceChildren(portrait, body, closeBtn, bar);
    this.el.className = `hud-dialogue is-${host}`;
    if (spec.accent) this.el.style.setProperty('--dlg-accent', spec.accent);
    this.el.hidden = false;
    void this.el.offsetWidth;
    this.el.classList.add('is-on');

    clearTimeout(this.timer);
    clearTimeout(this.hideTimer);
    this.timer = setTimeout(() => {
      this.el.classList.remove('is-on');
      this.hideTimer = setTimeout(() => (this.el.hidden = true), 360);
    }, dwell);
    return true;
  }

  hide() {
    clearTimeout(this.timer);
    clearTimeout(this.hideTimer);
    this.el.classList.remove('is-on');
    this.el.hidden = true;
  }

  get showing() {
    return !this.el.hidden;
  }

  cleanup() {
    clearTimeout(this.timer);
    clearTimeout(this.hideTimer);
  }
}
