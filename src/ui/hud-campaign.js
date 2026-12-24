// A campaign mission on the HUD (DESIGN 9.6, 5.16): the objective panel in the top-right corner (where the
// lesson's panel sits), one row per objective the mission has shown, ticked, crossed out or counting, and a pin
// over the current objective's spot (the lesson's GuidePointer, fed by the sim's `cp.at`).
import { el, setClass, setHidden, setText } from './hud-dom.js';
import { formatClock } from './hud-data.js';
import { GuidePointer } from './hud-tutorial.js';
import { chapterOf } from '../data/campaign.js';
import { DIFFICULTY_BY_ID, evaluateMissionStars } from '../data/progression.js';
import { currentObjective } from '../sim/campaign.js';

const UPDATE_MS = 500;
const DONE_FLASH_MS = 1400;

/** The progress words of one objective row ('' for none). */
export function objectiveProgress(o, vs) {
  if (o.state !== 0) return '';
  const words = progressWords(o, vs);
  if (!Number.isFinite(o.limit)) return words;
  // A deadline: the clock left beside the count.
  const left = formatClock(Math.max(0, o.limit - ((vs && vs.time) || 0)));
  return words ? `${words} · ${left}` : left;
}

function progressWords(o, vs) {
  switch (o.kind) {
    case 'build':
    case 'gods':
    case 'army':
      return `${Math.min(o.value, o.count)}/${o.count}`;
    case 'kill':
    case 'destroy':
      return o.value > 0 ? `${o.value} left` : '';
    case 'survive':
      return formatClock(Math.max(0, o.seconds - ((vs && vs.time) || 0)));
    case 'hold':
      return o.value > 0 ? `${formatClock(o.value)} of ${formatClock(o.seconds)}` : '';
    case 'conquer':
      return o.value > 1 ? `${o.value} enemies left` : '';
    default:
      return '';
  }
}

/**
 * The rows of a mission's story beats still to come: each hidden objective the mission's `waitFor` names, still
 * open and not yet revealed, as { id, icon, text (its `waitText`), progress (the clock to the timed event that
 * reveals it, or '') }. Without it a player who has beaten every enemy early sees nothing left to do while the
 * mission waits (Ragnarök's Loki, at 13:00). Derived from the snapshot alone.
 */
export function waitingRows(c, vs) {
  const m = c && c.mission;
  if (!m || !Array.isArray(m.waitFor)) return [];
  const out = [];
  for (const id of m.waitFor) {
    const o = c.objectives.find((x) => x.id === id);
    if (!o || o.shown || o.state !== 0 || !o.waitText) continue;
    const e = m.events.find((x) => x.reveal === id && Number.isFinite(x.at));
    const progress = e ? formatClock(Math.max(0, e.at - ((vs && vs.time) || 0))) : '';
    out.push({ id: `wait:${id}`, icon: o.icon, text: o.waitText, progress });
  }
  return out;
}

export class CampaignView {
  /**
   * @param {HTMLElement} root the HUD root (the panel is appended to it)
   * @param {{ viewState: object }} o
   */
  constructor(root, { viewState, getBuildingsLost = null, onFocus = null }) {
    this.vs = viewState;
    this.getBuildingsLost = typeof getBuildingsLost === 'function' ? getBuildingsLost : () => 0;
    this.onFocus = typeof onFocus === 'function' ? onFocus : null;
    this.last = -Infinity;
    this.sig = '';
    this.masterySig = '';
    this.flashUntil = 0;
    this.doneSig = '';
    const m = viewState.mission();
    this.count = el('span', 'hud-tips-progress');
    this.list = el('ol', 'hud-tips-list hud-mission-list');
    this.starEls = [0, 1, 2].map(() => el('span', 'hud-ms-star', '★'));
    this.paceEl = el('span', 'hud-ms-pace');
    this.diffEl = el('span', 'hud-ms-diff');
    this.masteryEl = el('div', 'hud-mission-mastery',
      el('span', 'hud-ms-stars', ...this.starEls),
      this.diffEl,
      this.paceEl);
    this.el = el('section', 'hud-tips hud-guide hud-mission hud-panel',
      el('header', 'hud-tips-head', el('b', 'hud-tips-title', `${chapterOf(m).chapter} · Mission ${m.n}`), this.count),
      el('div', 'hud-guide-step', el('span', 'hud-guide-icon', '📜'), el('b', 'hud-guide-title', m.title)),
      this.list,
      this.masteryEl,
      el('div', 'hud-tips-foot', 'F10 opens the menu, where you can restart the mission.'));
    this.el.setAttribute('aria-label', `Objectives: ${m.title}`);
    this.el.setAttribute('aria-live', 'polite');
    this.el.addEventListener('mousedown', (e) => e.preventDefault());
    this.el.addEventListener('contextmenu', (e) => e.preventDefault());
    root.appendChild(this.el);
    this.update(performance.now(), true);
  }

  update(now = performance.now(), force = false) {
    if (!force && now - this.last < UPDATE_MS) {
      setClass(this.el, 'is-done-flash', now < this.flashUntil);
      return;
    }
    this.last = now;
    const vs = this.vs;
    const c = vs.campaign();
    setHidden(this.el, !c || !vs.me || vs.myIndex < 0 || !!vs.gameOver);
    if (!c) return;
    const done = c.objectives.map((o) => o.state).join('');
    if (this.doneSig && done !== this.doneSig) this.flashUntil = now + DONE_FLASH_MS;
    this.doneSig = done;
    setClass(this.el, 'is-done-flash', now < this.flashUntil);
    const rows = c.objectives.filter((o) => o.shown);
    const main = rows.filter((o) => !o.optional && o.kind !== 'protect');
    setText(this.count, `${main.filter((o) => o.state === 1).length}/${main.length}`);
    this.updateMastery(c, vs);
    const waits = waitingRows(c, vs);
    const curIdx = currentObjective(c.objectives, c.objectives.map((x) => x.state), c.objectives.map((x) => x.shown));
    const curId = curIdx >= 0 ? c.objectives[curIdx].id : '';
    const hasAt = !!(c.at && Number.isFinite(c.at.x) && Number.isFinite(c.at.y));
    const sig = `${curId}:${hasAt ? 1 : 0}|` + rows.map((o) => `${o.id}:${o.state}:${objectiveProgress(o, vs)}`).concat(waits.map((w) => `${w.id}:${w.progress}`)).join('|');
    if (sig === this.sig) return;
    this.sig = sig;
    this.list.textContent = '';
    const HOME_KINDS = new Set(['protect', 'build', 'gods', 'army']);
    for (const o of rows) {
      const mark = o.state === 1 ? '✓' : o.state === 2 ? '✕' : '';
      const progress = objectiveProgress(o, vs);
      const isCurrent = o.state === 0 && o.id === curId;
      const focusKind = !this.onFocus || o.state !== 0
        ? null
        : isCurrent && hasAt
          ? 'point'
          : HOME_KINDS.has(o.kind)
            ? 'home'
            : null;
      const li = el('li', 'hud-tips-step',
        el('span', 'hud-tips-check', mark),
        el('span', 'hud-tips-icon', o.icon || '•'),
        el('span', 'hud-tips-text', o.text, progress ? el('span', 'hud-mission-progress', progress) : null));
      setClass(li, 'is-done', o.state === 1);
      setClass(li, 'is-failed', o.state === 2);
      setClass(li, 'is-optional', !!o.optional);
      setClass(li, 'is-protect', o.kind === 'protect');
      setClass(li, 'is-active-obj', isCurrent);
      if (focusKind) {
        setClass(li, 'is-focusable', true);
        li.setAttribute('role', 'button');
        li.tabIndex = 0;
        li.title = focusKind === 'point' ? 'Click to jump camera to this objective' : 'Click to jump camera to your base';
        const trigger = (e) => {
          if (e) e.stopPropagation();
          const cur = this.vs.campaign();
          const pt = focusKind === 'point' && cur && cur.at && Number.isFinite(cur.at.x) && Number.isFinite(cur.at.y) ? cur.at : null;
          this.onFocus({ kind: pt ? 'point' : 'home', at: pt, id: o.id });
        };
        li.addEventListener('click', trigger);
        li.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            trigger(e);
          }
        });
      }
      this.list.appendChild(li);
    }
    // A story beat still to come (a waitFor objective not yet revealed): a row of words and its clock.
    for (const w of waits) {
      const li = el('li', 'hud-tips-step is-waiting',
        el('span', 'hud-tips-check', ''),
        el('span', 'hud-tips-icon', w.icon || '•'),
        el('span', 'hud-tips-text', w.text, w.progress ? el('span', 'hud-mission-progress', w.progress) : null));
      this.list.appendChild(li);
    }
  }

  /** Live 3-Star Mastery pace bar (par countdown, unbroken/bonus status, and active difficulty). */
  updateMastery(c, vs) {
    const m = c.mission;
    if (!m) return;
    const diffId = (vs.setup && vs.setup.campaignDiff) || 'normal';
    const diff = DIFFICULTY_BY_ID[diffId] || DIFFICULTY_BY_ID.normal;
    const bonusDone = c.objectives.some((o) => o.optional && o.state === 1);
    const buildingsLost = Math.max(0, Number(this.getBuildingsLost()) || 0);
    const t = Math.max(1, Math.floor((vs && vs.time) || 0));
    const ev = evaluateMissionStars(m, { time: t, buildingsLost, bonusDone, difficulty: diff.id });
    const left = Math.max(0, ev.par - Math.floor((vs && vs.time) || 0));
    const autoStar3 = diff.id === 'hard' || diff.id === 'mythic';
    const paceText = autoStar3 ? `${diff.name} ✓` : left > 0 ? `Par ${formatClock(left)}` : 'Par passed';
    const showDiff = diff.id !== 'normal';
    const diffText = showDiff ? `${diff.name} ${diff.mult.toFixed(1)}×` : '';
    const sig = `${ev.criteria.map((x) => (x.earned ? 1 : 0)).join('')}|${paceText}|${diffText}|${left <= 120 && left > 0 ? 1 : 0}`;
    if (sig === this.masterySig) return;
    this.masterySig = sig;
    for (let i = 0; i < 3; i++) {
      const cr = ev.criteria[i];
      const st = this.starEls[i];
      setClass(st, 'is-on', !!(cr && cr.earned));
      st.textContent = cr && cr.earned ? '★' : '☆';
      st.title = cr ? `${cr.label}: ${cr.detail}` : '';
    }
    setHidden(this.diffEl, !showDiff);
    setText(this.diffEl, diffText);
    setClass(this.diffEl, 'is-hard', diff.id === 'hard' || diff.id === 'mythic');
    setText(this.paceEl, paceText);
    setClass(this.paceEl, 'is-tight', !autoStar3 && left > 0 && left <= 120);
    setClass(this.paceEl, 'is-missed', !autoStar3 && left <= 0);
    this.masteryEl.title = ev.criteria.map((cr) => `${cr.earned ? '★' : '☆'} ${cr.label}: ${cr.detail}`).join('\n');
  }

  dispose() {
    this.el.remove();
  }
}

/** The pin over the current objective: the lesson's pointer, reading the mission's spot from the snapshot. */
export function missionPointer({ root, viewState, getRenderer, getInsets }) {
  const director = {
    get finished() {
      return !!viewState.gameOver;
    },
    get current() {
      const c = viewState.campaign();
      if (!c) return null;
      const os = c.objectives;
      const o = os[currentObjective(os, os.map((x) => x.state), os.map((x) => x.shown))];
      return o ? { id: o.id, icon: o.icon || '★' } : null;
    },
    target() {
      const c = viewState.campaign();
      return c ? c.at : null;
    },
  };
  return new GuidePointer({ root, director, viewState, getRenderer, getInsets });
}
