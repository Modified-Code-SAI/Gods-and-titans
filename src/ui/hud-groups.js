// The control-group bar (DESIGN 9, "Control groups"): one chip per saved group (Ctrl+1 to 9) in a
// row over the selection panel, as in StarCraft II: the group's digit, the icon of its leading
// unit type (gods first, as in the selection's subgroups), and how many are left in it. A chip
// turns red while the group fights (a member attacks or casts, or has lost health in the last
// FIGHT_MS), and lights up while the group is what is selected. Clicking a chip selects the group,
// as its digit does; a second click soon after brings the camera there, as a double tap does.
// Dead members drop out of a group (Selection.groupIds), and an emptied group's chip goes away.
// On a phone or tablet, which has no Ctrl+digit, a "+" chip after them saves the selection as the
// next free group (`saveSlot`), shown while own units are selected that are not already a group.
import { subgroups, iconOf, typeName } from './hud-data.js';
import { UNITS } from '../data/index.js';
import { el, setText, setClass, setHidden, setStyle, hpColor, pct } from './hud-dom.js';

export const GROUPS_REFRESH_MS = 200;
export const FIGHT_MS = 3000; // a group stays "fighting" this long after a member was hurt

/**
 * The chips to draw: [{ n, count, type, icon, name, fighting, active }] for each non-empty group.
 * `hurt` maps a member id to the time it was last seen losing health (kept up to date here).
 * @param {object} sel Selection (groups, groupIds, ids)
 * @param {object} vs ViewState
 * @param {Map<number, {hp: number, t: number}>} seen last health of each member, and when it last fell
 * @param {number} now ms
 */
export function groupChips(sel, vs, seen, now) {
  const out = [];
  const live = new Set();
  const selected = new Set(sel.ids);
  for (let n = 1; n <= 9; n++) {
    if (!sel.groups.has(n)) continue;
    const ids = sel.groupIds(n);
    if (!ids.length) continue;
    const lead = subgroups(ids, vs)[0];
    const e = lead ? vs.entities.get(lead.ids[0]) : null;
    let fighting = false;
    let hero = false;
    let hpSum = 0;
    let mhpSum = 0;
    for (const id of ids) {
      const m = vs.entities.get(id);
      if (!m) continue;
      live.add(id);
      const udef = m.k === 'u' ? UNITS[m.t] : null;
      if (udef && (udef.class === 'god' || udef.class === 'titan')) hero = true;
      if (m.mhp > 0) {
        hpSum += Math.max(0, m.hp || 0);
        mhpSum += m.mhp;
      }
      const was = seen.get(id);
      let t = was ? was.t : -Infinity;
      if (was && m.hp < was.hp) t = now;
      seen.set(id, { hp: m.hp, t });
      if (m.st === 'attack' || m.st === 'cast' || now - t < FIGHT_MS) fighting = true;
    }
    const hpFrac = mhpSum > 0 ? Math.max(0, Math.min(1, hpSum / mhpSum)) : 1;
    out.push({
      n,
      count: ids.length,
      type: lead ? lead.type : null,
      icon: e ? iconOf(e, vs) : '❔',
      name: lead ? typeName(lead.type) : '',
      fighting,
      hero,
      hpFrac,
      active: ids.length === selected.size && ids.every((id) => selected.has(id)),
    });
  }
  for (const id of seen.keys()) if (!live.has(id)) seen.delete(id);
  return out;
}

/**
 * The group a touch player's "+" chip would save the selection into: the lowest free digit, or 0 when
 * no own unit is selected, the selection already is a group, or all nine are taken.
 */
export function saveSlot(sel, vs, chips) {
  const own = sel.ids.filter((id) => {
    const e = vs.entities.get(id);
    return e && e.o === vs.myIndex;
  });
  if (!own.length || chips.some((c) => c.active)) return 0;
  const taken = new Set(chips.map((c) => c.n));
  for (let n = 1; n <= 9; n++) if (!taken.has(n)) return n;
  return 0;
}

/** The tooltip of a chip. */
export function chipTitle(c, touch = false) {
  const what = c.count === 1 ? c.name : `${c.count} units, led by ${c.name}`;
  const hpNote = c.hpFrac < 0.99 ? ` · ${Math.round(c.hpFrac * 100)}% HP` : '';
  const how = touch ? 'Tap to select it; twice to jump there. Keep holding to add the selection to it.'
    : `Click or press ${c.n} to select it; twice to jump there.`;
  return `Group ${c.n}: ${what}${hpNote}${c.fighting ? ' (fighting)' : ''}\n${how}`;
}

/** How long a finger rests on a group chip to add the selection to that group: past the tooltip's TIP_HOLD, so
 * the tip that says so shows first. */
export const HOLD_ADD_MS = 700;

export class GroupBar {
  /**
   * @param {object} o
   * @param {object} o.selection
   * @param {object} o.viewState
   * @param {(n: number) => void} o.onPick a chip was clicked
   * @param {(n: number) => void} [o.onSave] the "+" chip was tapped: save the selection as group n
   * @param {(n: number) => void} [o.onAdd] a chip was held down (touch): add the selection to group n (Shift+digit)
   * @param {boolean} [o.touch] a touch-only device: show the "+" chip
   */
  constructor({ selection, viewState, onPick, onSave = null, onAdd = null, touch = false }) {
    this.sel = selection;
    this.vs = viewState;
    this.onPick = onPick;
    this.onSave = onSave;
    this.onAdd = onAdd;
    this.touch = touch;
    this.saveN = 0;
    this.saveChip = null;
    this.seen = new Map();
    this.chips = new Map(); // n → { b, icon, count }
    this.last = -Infinity;
    this.root = el('div', 'hud-groups');
    this.root.hidden = true;
  }

  update(now = performance.now(), force = false) {
    if (!force && now - this.last < GROUPS_REFRESH_MS) return;
    this.last = now;
    const chips = groupChips(this.sel, this.vs, this.seen, now);
    this.saveN = this.touch && this.onSave ? saveSlot(this.sel, this.vs, chips) : 0;
    setHidden(this.root, !chips.length && !this.saveN);
    const keep = new Set(chips.map((c) => c.n));
    for (const [n, c] of this.chips) {
      if (keep.has(n)) continue;
      if (c.stop) c.stop();
      c.b.remove();
      this.chips.delete(n);
    }
    let added = false;
    for (const c of chips) {
      let v = this.chips.get(c.n);
      if (!v) {
        v = this.chip(c.n);
        this.chips.set(c.n, v);
        added = true;
      }
      setText(v.icon, c.icon);
      setText(v.count, String(c.count));
      setClass(v.b, 'is-fighting', c.fighting);
      setClass(v.b, 'is-hero', !!c.hero);
      setClass(v.b, 'is-active', c.active);
      if (v.hpFill) {
        setStyle(v.hpFill, 'width', pct(c.hpFrac));
        setStyle(v.hpFill, 'background', hpColor(c.hpFrac));
      }
      const title = chipTitle(c, this.touch && !!this.onAdd);
      if (v.b.title !== title) v.b.title = title;
    }
    // A new group's chip takes its place in digit order (chips come in that order).
    if (added) for (const c of chips) this.root.appendChild(this.chips.get(c.n).b);
    if (this.saveN && !this.saveChip) this.saveChip = this.newChip();
    if (this.saveChip) {
      setHidden(this.saveChip, !this.saveN);
      const title = `Save the selection as group ${this.saveN}`;
      if (this.saveN && this.saveChip.title !== title) this.saveChip.title = title;
      const kids = this.root.children;
      if (kids[kids.length - 1] !== this.saveChip) this.root.appendChild(this.saveChip); // always after the groups
    }
  }

  /** The touch player's "+" chip. */
  newChip() {
    const b = el('button', 'hud-group is-new', el('span', 'hud-group-plus', '+'), el('span', 'hud-group-icon', '👥'));
    b.type = 'button';
    b.tabIndex = -1;
    b.addEventListener('contextmenu', (e) => e.preventDefault());
    b.addEventListener('click', () => {
      if (this.saveN && this.onSave) this.onSave(this.saveN);
      this.update(performance.now(), true);
    });
    this.root.appendChild(b);
    return b;
  }

  chip(n) {
    const icon = el('span', 'hud-group-icon');
    const count = el('b', 'hud-group-n');
    const hpFill = el('i', 'hud-group-hp-fill');
    const hpBar = el('span', 'hud-group-hp', hpFill);
    const b = el('button', 'hud-group', el('kbd', 'hud-group-key', String(n)), icon, count, hpBar);
    b.type = 'button';
    b.tabIndex = -1;
    b.dataset.group = String(n);
    b.addEventListener('mousedown', (e) => e.preventDefault());
    b.addEventListener('contextmenu', (e) => e.preventDefault());
    // A finger held on a chip for HOLD_ADD_MS adds the selection to that group (a phone has no Shift+digit);
    // the click that ends the hold does not then recall the group.
    let timer = null;
    let held = false;
    const stop = () => {
      if (timer) clearTimeout(timer);
      timer = null;
    };
    b.addEventListener('pointerdown', (e) => {
      held = false;
      stop();
      if (e.pointerType !== 'touch' || !this.onAdd) return;
      timer = setTimeout(() => {
        timer = null;
        held = true;
        this.onAdd(n);
        this.update(performance.now(), true);
      }, HOLD_ADD_MS);
    });
    for (const t of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(t, stop);
    b.addEventListener('click', () => {
      stop();
      if (held) {
        held = false;
        return;
      }
      if (this.onPick) this.onPick(n);
      this.update(performance.now(), true);
    });
    return { b, icon, count, hpFill, stop };
  }

  dispose() {
    for (const c of this.chips.values()) if (c.stop) c.stop();
    this.chips.clear();
  }
}
