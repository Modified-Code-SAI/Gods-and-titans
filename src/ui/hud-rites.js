// Global Active Rites & Research tracker (bottom-right above the command card):
// Surfaces high-priority ongoing empire milestones across all own buildings — Titan Gate
// construction, Titan awakening, Settlement Age-ups, God summons/revivals, tech research,
// and Manor merges — so players keep full visibility while microing armies across the map.
// Click any pill to select that building and center the camera on it.
import { UNITS, BUILDINGS, UPGRADES } from '../data/index.js';
import { MANOR } from '../data/houses.js';
import { el, setText, setStyle, setHidden, pct } from './hud-dom.js';
import { isComplete, tierName } from './hud-data.js';

const PRIORITY = { titan: 0, age: 1, god: 2, tech: 3, manor: 4 };
const MAX_RITES = 5;
const REFRESH_MS = 200;

/**
 * Pure list of active high-priority empire milestones for the local player.
 * Excludes routine unit training and enemy buildings.
 * @param {object} vs ViewState
 * @returns {Array<{ id: number, key: string, kind: string, icon: string, label: string, progress: number, pctText: string, title: string }>}
 */
export function activeRites(vs) {
  if (!vs || !vs.entities || vs.myIndex < 0) return [];
  const out = [];
  for (const e of vs.entities.values()) {
    if (e.k !== 'b' || e.o !== vs.myIndex) continue;
    if (e.t === 'titan_gate' && !isComplete(e)) {
      const p = Math.max(0, Math.min(1, e.bp || 0));
      const pctText = `${Math.floor(p * 100)}%`;
      out.push({
        id: e.id,
        key: `${e.id}:gate`,
        kind: 'titan',
        icon: (BUILDINGS.titan_gate && BUILDINGS.titan_gate.icon) || '🌀',
        label: 'Titan Gate',
        progress: p,
        pctText,
        title: `Building Titan Gate (${pctText}) — click to focus`,
      });
      continue;
    }
    if (!isComplete(e) || !e.q || !e.q.length) continue;
    const first = e.q[0];
    if (!first || !first.u) continue;
    const u = first.u;
    const p = Math.max(0, Math.min(1, first.p || 0));
    const pctText = `${Math.floor(p * 100)}%`;
    if (u === 'tier_up') {
      const nextTier = Math.min(3, (e.tr || 1) + 1);
      const tu = BUILDINGS.town_center && BUILDINGS.town_center.tierUpgrades && BUILDINGS.town_center.tierUpgrades[nextTier - 1];
      const name = tierName(nextTier);
      out.push({
        id: e.id,
        key: `${e.id}:tier:${nextTier}`,
        kind: 'age',
        icon: (tu && tu.icon) || '🏛️',
        label: `${name} Age`,
        progress: p,
        pctText,
        title: `Growing into a ${name} (${pctText}) — click to focus`,
      });
    } else if (UNITS[u] && (UNITS[u].class === 'titan' || UNITS[u].class === 'god')) {
      const def = UNITS[u];
      const kind = def.class === 'titan' ? 'titan' : 'god';
      out.push({
        id: e.id,
        key: `${e.id}:${u}`,
        kind,
        icon: def.icon || '⚡',
        label: def.name,
        progress: p,
        pctText,
        title: `${kind === 'titan' ? 'Awakening' : 'Summoning'} ${def.name} (${pctText}) — click to focus`,
      });
    } else if (UPGRADES[u]) {
      const up = UPGRADES[u];
      out.push({
        id: e.id,
        key: `${e.id}:${u}`,
        kind: 'tech',
        icon: up.icon || '📜',
        label: up.name,
        progress: p,
        pctText,
        title: `Researching ${up.name} (${pctText}) — click to focus`,
      });
    } else if (u === MANOR) {
      out.push({
        id: e.id,
        key: `${e.id}:manor`,
        kind: 'manor',
        icon: (BUILDINGS.manor && BUILDINGS.manor.icon) || '🏡',
        label: 'Manor',
        progress: p,
        pctText,
        title: `Combining Houses into a Manor (${pctText}) — click to focus`,
      });
    }
  }
  out.sort((a, b) => (PRIORITY[a.kind] - PRIORITY[b.kind]) || (b.progress - a.progress) || (a.id - b.id));
  return out.slice(0, MAX_RITES);
}

export class RitesView {
  /**
   * @param {object} vs ViewState
   * @param {(buildingId: number) => void} onFocus
   */
  constructor(vs, onFocus) {
    this.vs = vs;
    this.onFocus = onFocus;
    this.root = el('aside', 'hud-rites');
    this.root.setAttribute('role', 'region');
    this.root.setAttribute('aria-label', 'Active rites and research');
    this.root.hidden = true;
    this.rows = new Map();
    this.sig = '';
    this.last = 0;
  }

  update(now = performance.now(), force = false) {
    if (!force && now - this.last < REFRESH_MS) return;
    this.last = now;
    const list = activeRites(this.vs);
    setHidden(this.root, list.length === 0);
    if (!list.length) {
      if (this.sig) {
        this.sig = '';
        this.root.textContent = '';
        this.rows.clear();
      }
      return;
    }
    const sig = list.map((r) => r.key).join('|');
    if (sig !== this.sig) {
      this.sig = sig;
      this.root.textContent = '';
      this.rows.clear();
      for (const r of list) {
        const ico = el('span', 'hud-rite-ico', r.icon);
        const name = el('span', 'hud-rite-name', r.label);
        const pc = el('span', 'hud-rite-pct', r.pctText);
        const fill = el('i', 'hud-rite-fill');
        const bar = el('span', 'hud-rite-bar', fill);
        const btn = el('button', `hud-rite is-${r.kind}`, ico, el('span', 'hud-rite-main', el('span', 'hud-rite-top', name, pc), bar));
        btn.type = 'button';
        btn.tabIndex = -1;
        btn.title = r.title;
        btn.addEventListener('click', () => this.onFocus && this.onFocus(r.id));
        this.root.appendChild(btn);
        this.rows.set(r.key, { btn, pc, fill });
      }
    }
    for (const r of list) {
      const row = this.rows.get(r.key);
      if (!row) continue;
      setText(row.pc, r.pctText);
      setStyle(row.fill, 'width', pct(r.progress));
      if (row.btn.title !== r.title) row.btn.title = r.title;
    }
  }
}
