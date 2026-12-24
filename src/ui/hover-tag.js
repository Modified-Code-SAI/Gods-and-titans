// The name tag beside the cursor over a unit, building or gold mine on the map (DESIGN 9, "Hover tag"). The hover
// ring says something is there; the tag says what it is and whose: "Hoplite", "Tlaloc · Enemy" in the owner's
// colour, and a thin health bar (gold left for a mine). It shows after the pointer rests a moment, follows it,
// and stays out of the way while a building is placed, a box is dragged or a wall's tip is up.
//
//   hoverTagInfo(e, vs)   → { name, who, color, rel, frac, note } | null   (pure)
//   HoverTag              the DOM tag the input controller drives (show / hide / dispose)
import { nameOf, modsOf } from './hud-data.js';
import { safeColor, fmt } from './hud-dom.js';
import { sanitizeName } from '../net/protocol.js';
import { displayColor } from '../team-colors.js';
import { UNITS, BUILDINGS } from '../data/index.js';
import { unitMods, buildingMods } from '../data/upgrades.js';
import { rankName, rankBonus } from '../data/ranks.js';
import { RELICS } from '../data/relics.js';
import { SITE_FAITH, GOD_LEVEL_DAMAGE, GOD_LEVEL_ARMOR } from '../config.js';

/** How long the pointer rests on a thing before its tag shows, in ms. */
export const HOVER_TAG_DELAY = 350;

const REL_TEXT = { ally: 'Ally', enemy: 'Enemy' };

/** What the tag says about an entity, or null when there is nothing to name. */
export function hoverTagInfo(e, vs) {
  if (!e || !vs) return null;
  const name = nameOf(e);
  if (!name) return null;
  const rel = typeof vs.relation === 'function' ? vs.relation(e.o) : 'neutral';
  let who = '';
  let color = '';
  if (rel === 'ally' || rel === 'enemy') {
    const p = (vs.players && vs.players[e.o]) || (vs.setup && vs.setup.players && vs.setup.players[e.o]) || null;
    who = `${sanitizeName(p && p.name, `Player ${e.o + 1}`)} · ${REL_TEXT[rel]}`;
    color = displayColor(safeColor(p && p.color, '#888888'));
  } else if (rel === 'neutral' && e.k === 'u') who = 'Neutral creature';
  let frac = null;
  let shFrac = 0;
  let note = '';
  let stats = '';
  if (e.k === 'm') {
    const left = typeof vs.mineGold === 'function' ? vs.mineGold(e) : null;
    if (Number.isFinite(left)) note = `💰 ${fmt(left)} gold left`;
  } else if (e.mhp > 0) {
    frac = Math.max(0, Math.min(1, (e.hp || 0) / e.mhp));
    if (e.sh > 0) shFrac = Math.max(0, Math.min(1, e.sh / e.mhp));
    const hpText = `${fmt(Math.ceil(e.hp || 0))} / ${fmt(Math.ceil(e.mhp))} HP`;
    const udef = e.k === 'u' ? UNITS[e.t] : null;
    const bdef = e.k === 'b' ? BUILDINGS[e.t] : null;
    if (e.k === 'u' && e.lv > 0) note = `Level ${e.lv}${e.lv >= 4 ? ' · Ultimate' : ''} · ${hpText}`;
    else if (udef && udef.class === 'titan') note = `Titan · ${hpText}`;
    else if (e.k === 'u' && e.rk > 0) note = `${rankName(e.rk)} · ${hpText}`;
    else if (e.k === 'b' && Number.isFinite(e.bp) && e.bp < 1) note = `Building ${Math.round(e.bp * 100)}% · ${hpText}`;
    else note = hpText;
    const def = udef || bdef;
    const parts = [];
    if (e.sh > 0) parts.push(`✨ +${fmt(Math.ceil(e.sh))} shield`);
    let dmg = Number.isFinite(e.atk) ? e.atk : 0;
    let arm = Number.isFinite(e.arm) ? e.arm : 0;
    if (udef && (!Number.isFinite(e.atk) || !Number.isFinite(e.arm))) {
      const pMods = modsOf(vs, e.o);
      const um = unitMods(pMods, udef);
      const rb = rankBonus(e.rk || 0);
      const lv = e.lv || 1;
      const isGod = udef.class === 'god';
      if (!Number.isFinite(e.atk) && udef.attack && udef.attack.damage > 0) {
        const base = udef.attack.damage * (isGod ? 1 + GOD_LEVEL_DAMAGE * (lv - 1) : 1);
        dmg = base * (1 + um.damage) * (1 + rb.damage) * (e.wd > 0 ? e.wd : 1);
      }
      if (!Number.isFinite(e.arm)) {
        const baseArm = (udef.armor || 0) + (isGod ? GOD_LEVEL_ARMOR * (lv - 1) : 0);
        arm = baseArm + um.armor + rb.armor;
      }
    } else if (bdef && (!Number.isFinite(e.atk) || !Number.isFinite(e.arm))) {
      const bm = buildingMods(modsOf(vs, e.o), e.t);
      if (!Number.isFinite(e.atk) && bdef.attack && bdef.attack.damage > 0) dmg = bdef.attack.damage * (1 + bm.damage);
      if (!Number.isFinite(e.arm)) arm = (bdef.armor || 0) + bm.armor;
    } else if (def) {
      if (!Number.isFinite(e.atk) && def.attack && def.attack.damage > 0) dmg = def.attack.damage;
      if (!Number.isFinite(e.arm) && def.armor > 0) arm = def.armor;
    }
    if (dmg > 0) parts.push(`⚔️ ${Math.round(dmg)}`);
    if (arm > 0) parts.push(`🛡️ ${Math.round(arm * 10) / 10}`);
    if (parts.length) stats = parts.join(' · ');
  }
  return { name, who, color, rel, frac, shFrac, note, stats };
}

/** The tag of a relic lying on the ground: its name, and what it gives once brought to a Temple. */
export function relicTagInfo(r) {
  const def = r && RELICS[r.t];
  if (!def) return null;
  return { name: def.name, who: 'Relic · carry it to your Temple', color: '', rel: 'neutral', frac: null, note: def.description };
}

/** The tag of a sacred site: who holds it, and the faith it gives. */
export function siteTagInfo(site, vs) {
  if (!site || !vs) return null;
  const o = Number.isInteger(site.o) ? site.o : -1;
  const rel = o >= 0 && typeof vs.relation === 'function' ? vs.relation(o) : 'neutral';
  let who = 'Unclaimed · send a Worshipper or Priest';
  let color = '';
  if (o >= 0) {
    const p = (vs.players && vs.players[o]) || (vs.setup && vs.setup.players && vs.setup.players[o]) || null;
    who = rel === 'own' ? 'Held by you' : `${sanitizeName(p && p.name, `Player ${o + 1}`)} · ${REL_TEXT[rel] || 'Held'}`;
    color = displayColor(safeColor(p && p.color, '#888888'));
  }
  const note = site.p > 0
    ? `Capturing ${Math.round(Math.min(1, site.p) * 100)}%${site.cn ? ' (Contested)' : ''} · +${SITE_FAITH} faith/s`
    : `+${SITE_FAITH} faith/s to holder`;
  return { name: 'Sacred site', who, color, rel, frac: null, note };
}

export class HoverTag {
  constructor(root) {
    const doc = root.ownerDocument || document;
    this.node = doc.createElement('div');
    this.node.className = 'hud-hovertag';
    this.node.hidden = true;
    this.nameEl = doc.createElement('b');
    this.whoEl = doc.createElement('span');
    this.whoEl.className = 'hud-hovertag-who';
    this.noteEl = doc.createElement('span');
    this.noteEl.className = 'hud-hovertag-note';
    this.statsEl = doc.createElement('span');
    this.statsEl.className = 'hud-hovertag-stats';
    this.bar = doc.createElement('i');
    this.bar.className = 'hud-hovertag-bar';
    this.fill = doc.createElement('i');
    this.shFill = doc.createElement('i');
    this.shFill.className = 'hud-hovertag-sh';
    this.bar.append(this.fill, this.shFill);
    this.node.append(this.nameEl, this.whoEl, this.noteEl, this.statsEl, this.bar);
    root.appendChild(this.node);
    this.sig = '';
  }

  /** Show (or refresh) the tag for `info` at window point x, y. */
  show(info, x, y) {
    if (!info) return this.hide();
    const shPct = Math.round((info.shFrac || 0) * 100);
    const sig = `${info.name}|${info.who}|${info.color}|${info.note}|${info.stats || ''}|${info.frac === null ? '' : Math.round(info.frac * 100)}|${shPct}`;
    if (sig !== this.sig) {
      this.sig = sig;
      this.nameEl.textContent = info.name;
      this.whoEl.textContent = info.who;
      this.whoEl.hidden = !info.who;
      this.whoEl.style.color = info.color || '';
      this.noteEl.textContent = info.note;
      this.noteEl.hidden = !info.note;
      this.statsEl.textContent = info.stats || '';
      this.statsEl.hidden = !info.stats;
      this.bar.hidden = info.frac === null;
      if (info.frac !== null) {
        this.fill.style.width = `${Math.round(info.frac * 100)}%`;
        this.fill.className = info.frac > 0.6 ? 'is-high' : info.frac > 0.3 ? 'is-mid' : 'is-low';
        this.shFill.hidden = shPct <= 0;
        this.shFill.style.width = `${shPct}%`;
      }
      this.node.className = `hud-hovertag is-${info.rel}`;
    }
    this.node.hidden = false;
    const winW = typeof window !== 'undefined' && window.innerWidth ? window.innerWidth : 1280;
    const winH = typeof window !== 'undefined' && window.innerHeight ? window.innerHeight : 720;
    const w = this.node.offsetWidth || 180;
    const h = this.node.offsetHeight || 64;
    let tx = Math.round(x + 16);
    let ty = Math.round(y + 20);
    if (tx + w > winW - 8) tx = Math.max(8, Math.round(x - w - 12));
    if (ty + h > winH - 8) ty = Math.max(8, Math.round(y - h - 12));
    this.node.style.transform = `translate(${tx}px, ${ty}px)`;
  }

  hide() {
    this.node.hidden = true;
  }

  dispose() {
    this.node.remove();
  }
}
