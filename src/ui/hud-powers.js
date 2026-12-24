// The god power bar (DESIGN 9): three buttons on the left of the minimap, one per power of my
// pantheon (Village blessing, Town strike, City cataclysm). A button is locked until my settlement
// reaches its tier, ready (glowing) once it has, and dark once the power is spent; a blessing that
// is still running counts its seconds down on its button. Pressing a ready one arms it: the next
// click on the map or minimap casts it there (input.js armPower).
import { powersFor, isHarmfulPower, powerRadius, BOON_TEXT } from '../data/powers.js';
import { peaceClock } from '../sim/peace.js';
import { el, setClass, setText } from './hud-dom.js';

const TIER_NAMES = ['Village', 'Town', 'City'];
const TIER_NUMERALS = ['I', 'II', 'III'];

/**
 * Where a power of mine stands: 'ready', 'locked' (tier not reached), 'used' or 'peace'
 * (a strike while the Decade of Peace holds), with the reason for any but 'ready'.
 * @param {object} vs ViewState
 * @param {object} pw power
 * @param {number} slot its index (0..2)
 */
export function powerState(vs, pw, slot) {
  const me = vs.me;
  if (!me) return { state: 'locked', reason: 'Not in this match.' };
  if ((me.gp || 0) & (1 << slot)) return { state: 'used', reason: `${pw.name} has already been used.` };
  if ((me.tier || 1) < pw.tier) return { state: 'locked', reason: `Requires ${TIER_NAMES[pw.tier - 1]}.` };
  if (isHarmfulPower(pw) && vs.peaceActive && vs.peaceActive()) {
    return { state: 'peace', reason: `The Decade of Peace holds for another ${peaceClock(vs.peaceLeft())}: no god powers against other players yet.` };
  }
  return { state: 'ready', reason: null };
}

/** Seconds left of my boons from this power (0 when none runs). */
export function boonLeft(me, pw) {
  if (!me || !Array.isArray(me.gb)) return 0;
  const stats = pw.effects.filter((e) => e.type === 'boon').map((e) => e.stat);
  let left = 0;
  for (const b of me.gb) if (Array.isArray(b) && stats.includes(b[0]) && b[2] > left) left = b[2];
  return left;
}

/** The tooltip of a power button. */
export function powerTitle(pw, st) {
  const how = pw.target === 'none' ? 'Click it, then click anywhere on the map, to call on it.' : 'Click it, then click the map or minimap where it should fall.';
  const area = pw.target === 'point' ? ` Area: ${Math.round(powerRadius(pw))} tiles around the spot.` : '';
  const head = `${pw.name} (${TIER_NAMES[pw.tier - 1]} god power, once per game)`;
  return `${head}\n${pw.description}${area}\n${st.reason || how}`;
}

/** Structured hover-card view model for a God Power medallion (pure). */
export function powerCardModel(pw, st, left = 0, armed = false) {
  const tierName = TIER_NAMES[pw.tier - 1] || `Tier ${pw.tier}`;
  const numeral = TIER_NUMERALS[pw.tier - 1] || String(pw.tier);
  const scope = pw.target === 'point'
    ? `Area · ${Math.round(powerRadius(pw))} tiles`
    : 'Global Blessing';
  let statusKind = st.state;
  let statusText = st.reason || (pw.target === 'none'
    ? 'Ready — click, then click the map to invoke.'
    : 'Ready — click, then cast on the map or minimap.');
  if (armed) {
    statusKind = 'armed';
    statusText = 'Armed — click to unleash (Esc cancels).';
  }
  const runningText = left > 0
    ? `${pw.effects.filter((e) => e.type === 'boon').map((e) => BOON_TEXT[e.stat]).filter(Boolean).join(', ')} · ${left}s left`
    : '';
  return {
    icon: pw.icon,
    name: pw.name,
    tierLabel: `${numeral} · ${tierName}`,
    scope,
    description: pw.description,
    statusKind,
    statusText,
    runningText,
  };
}

export class PowerBar {
  /**
   * @param {object} o
   * @param {(powerId: string) => void} o.onPick
   */
  constructor({ onPick }) {
    this.root = el('div', 'hud-powerpad');
    this.tip = el('div', 'hud-powertip hud-panel');
    this.tip.hidden = true;
    this.onPick = onPick;
    this.pantheon = null;
    this.buttons = [];
    this.sig = '';
    this.hoverIdx = -1;
    this.tipSig = '';
    this.lastState = null;
    this.prevStates = [];
    this.popTimers = [];
    this.held = -1;
    this.touchDown = false;
    this.touchAt = -Infinity;
    this.downStamp = 0;
    this.holdTimer = 0;
  }

  /** Build the three buttons for a pantheon. */
  setPantheon(pantheonId) {
    if (pantheonId === this.pantheon) return;
    this.pantheon = pantheonId;
    for (const tid of this.popTimers) clearTimeout(tid);
    this.popTimers = [];
    this.prevStates = [];
    this.root.textContent = '';
    this.hoverIdx = -1;
    this.renderTip();
    this.buttons = powersFor(pantheonId).map((pw, idx) => {
      const time = el('b', 'hud-powerbtn-time');
      const tier = el('span', 'hud-powerbtn-tier', TIER_NUMERALS[pw.tier - 1] || String(pw.tier));
      const b = el('button', `hud-powerbtn is-tier${pw.tier}`, tier, el('span', 'hud-powerbtn-ico', pw.icon), time);
      b.type = 'button';
      b.tabIndex = -1;
      b.addEventListener('mousedown', (e) => e.preventDefault());
      b.addEventListener('pointerdown', (e) => {
        this.touchDown = e.pointerType === 'touch';
        if (!this.touchDown) return;
        this.touchAt = performance.now();
        this.downStamp = e.timeStamp;
        clearTimeout(this.holdTimer);
        this.held = -1;
        this.holdTimer = setTimeout(() => {
          this.held = idx;
          this.hoverIdx = idx;
          this.renderTip();
        }, 450);
      });
      const release = (e) => {
        clearTimeout(this.holdTimer);
        if (this.touchDown) this.touchAt = performance.now();
        if (this.held === idx && Number.isFinite(e.timeStamp) && e.timeStamp - this.downStamp < 450) this.held = -1;
        if (this.touchDown && this.hoverIdx === idx) {
          this.hoverIdx = -1;
          this.renderTip();
        }
      };
      b.addEventListener('pointerup', release);
      b.addEventListener('pointercancel', release);
      b.addEventListener('click', () => {
        if (this.held === idx) {
          this.held = -1;
          return;
        }
        this.onPick(pw.id);
      });
      const show = () => {
        if (this.touchDown && performance.now() - this.touchAt < 1000) return;
        this.hoverIdx = idx;
        this.renderTip();
      };
      const hide = () => { if (this.hoverIdx === idx) { this.hoverIdx = -1; this.renderTip(); } };
      b.addEventListener('mouseenter', show);
      b.addEventListener('focus', show);
      b.addEventListener('mouseleave', hide);
      b.addEventListener('blur', hide);
      this.root.appendChild(b);
      return { pw, b, time };
    });
    this.sig = '';
  }

  renderTip() {
    const idx = this.hoverIdx;
    const entry = idx >= 0 ? this.buttons[idx] : null;
    const snap = this.lastState;
    if (!entry || !snap) {
      if (this.tipSig) {
        this.tipSig = '';
        this.tip.hidden = true;
      }
      return;
    }
    const st = snap.states[idx];
    const left = snap.lefts[idx] || 0;
    const armed = snap.armedId === entry.pw.id;
    const m = powerCardModel(entry.pw, st, left, armed);
    const sig = `${m.name}|${m.statusKind}|${m.statusText}|${m.runningText}`;
    if (sig === this.tipSig) return;
    this.tipSig = sig;
    this.tip.textContent = '';
    const nodes = [
      el('div', 'hpt-head',
        el('span', 'hpt-ico', m.icon),
        el('div', 'hpt-titles',
          el('div', 'hpt-name', m.name),
          el('div', 'hpt-meta',
            el('span', `hpt-tier is-tier${entry.pw.tier}`, m.tierLabel),
            el('span', 'hpt-scope', m.scope),
            el('span', 'hpt-once', 'Once per game')))),
      el('div', 'hpt-desc', m.description),
    ];
    if (m.runningText) nodes.push(el('div', 'hpt-running', m.runningText));
    nodes.push(el('div', `hpt-status is-${m.statusKind}`, m.statusText));
    this.tip.append(...nodes);
    this.tip.hidden = false;
  }

  /** Refresh the buttons from the view (cheap when nothing changed). */
  update(vs, armedId) {
    const me = vs.me;
    if (!me) return;
    this.setPantheon(me.pantheon);
    const states = this.buttons.map(({ pw }, i) => powerState(vs, pw, i));
    const lefts = this.buttons.map(({ pw }) => boonLeft(me, pw));
    this.lastState = { states, lefts, armedId };
    const sig = `${armedId}|${states.map((s) => s.reason).join('|')}|${lefts.join(',')}`;
    if (sig !== this.sig) {
      this.sig = sig;
      this.buttons.forEach(({ pw, b, time }, i) => {
        const st = states[i];
        const prev = this.prevStates[i];
        for (const k of ['ready', 'locked', 'used', 'peace']) setClass(b, `is-${k}`, st.state === k);
        setClass(b, 'is-armed', armedId === pw.id);
        const left = lefts[i];
        setClass(b, 'is-running', left > 0);
        if ((prev === 'locked' || prev === 'peace') && st.state === 'ready') {
          b.classList.remove('is-unlocked-pop');
          void b.offsetWidth;
          b.classList.add('is-unlocked-pop');
          clearTimeout(this.popTimers[i]);
          this.popTimers[i] = setTimeout(() => b.classList.remove('is-unlocked-pop'), 820);
        }
        this.prevStates[i] = st.state;
        setText(time, left > 0 ? `${left}s` : '');
        const running = left > 0 ? `\n${pw.effects.filter((e) => e.type === 'boon').map((e) => BOON_TEXT[e.stat]).join(', ')} blessing: ${left} s left.` : '';
        b.setAttribute('aria-label', `${pw.name} (${TIER_NAMES[pw.tier - 1] || `Tier ${pw.tier}`} god power)`);
        b.setAttribute('aria-description', (powerTitle(pw, st) + running).replace(/\n/g, ' '));
      });
    }
    if (this.hoverIdx >= 0) this.renderTip();
  }
}
