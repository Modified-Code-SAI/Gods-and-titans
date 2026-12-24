// Persistent Mythic Bounties / Contracts store (localStorage under 'mythicwar-bounties',
// safe in private browsing & Node): keeps 3 active repeatable contracts, updates them on
// match completion, and pays out Divine Favor + Commander XP into progression.js when claimed.
import { ACTIVE_BOUNTY_COUNT, MYTHIC_BOUNTIES, MYTHIC_BOUNTY_BY_ID, bountyDelta } from '../data/bounties.js';
import { grantBonusRewards } from './progression.js';
import { safeStorage as storage } from '../storage.js';

const STORAGE_KEY = 'mythicwar-bounties';

let current = null;
const listeners = new Set();

const num = (v) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0);

function pickNextId(usedIds, startCursor) {
  const len = MYTHIC_BOUNTIES.length;
  for (let i = 0; i < len; i++) {
    const idx = (startCursor + i) % len;
    const cand = MYTHIC_BOUNTIES[idx];
    if (!usedIds.has(cand.id)) return { id: cand.id, nextCursor: (idx + 1) % len };
  }
  return { id: MYTHIC_BOUNTIES[0].id, nextCursor: 1 % len };
}

export function defaultBounties() {
  return {
    slots: MYTHIC_BOUNTIES.slice(0, ACTIVE_BOUNTY_COUNT).map((b) => ({ id: b.id, progress: 0 })),
    completedTotal: 0,
    cursor: ACTIVE_BOUNTY_COUNT % MYTHIC_BOUNTIES.length,
  };
}

export function sanitizeBounties(raw) {
  if (!raw || typeof raw !== 'object') return defaultBounties();
  const out = {
    slots: [],
    completedTotal: num(raw.completedTotal),
    cursor: num(raw.cursor) % MYTHIC_BOUNTIES.length,
  };
  const used = new Set();
  if (Array.isArray(raw.slots)) {
    for (const s of raw.slots) {
      if (out.slots.length >= ACTIVE_BOUNTY_COUNT) break;
      if (!s || typeof s.id !== 'string' || !Object.hasOwn(MYTHIC_BOUNTY_BY_ID, s.id) || used.has(s.id)) continue;
      const def = MYTHIC_BOUNTY_BY_ID[s.id];
      used.add(s.id);
      out.slots.push({ id: s.id, progress: Math.min(def.target, num(s.progress)) });
    }
  }
  while (out.slots.length < ACTIVE_BOUNTY_COUNT) {
    const pick = pickNextId(used, out.cursor);
    used.add(pick.id);
    out.cursor = pick.nextCursor;
    out.slots.push({ id: pick.id, progress: 0 });
  }
  return out;
}

function persist() {
  try {
    const s = storage();
    if (s) s.setItem(STORAGE_KEY, JSON.stringify(current));
  } catch {
    // ignore storage quota/privacy block
  }
  for (const fn of [...listeners]) {
    try { fn(current); } catch (err) { console.warn('[bounties] listener failed', err); }
  }
}

export function getBounties() {
  if (!current) {
    let raw = null;
    try {
      const s = storage();
      raw = s ? JSON.parse(s.getItem(STORAGE_KEY) || 'null') : null;
    } catch {
      raw = null;
    }
    current = sanitizeBounties(raw);
  }
  return current;
}

export function onBountiesChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Number of active Mythic Contracts currently complete and ready to claim. */
export function readyBountyCount(b = getBounties()) {
  let n = 0;
  for (const s of b.slots) {
    const def = MYTHIC_BOUNTY_BY_ID[s.id];
    if (def && s.progress >= def.target) n++;
  }
  return n;
}

/**
 * Update all 3 active contracts with telemetry from a finished match.
 * Returns { completedNow: def[], progressed: { def, before, after, done }[], readyCount }.
 */
export function recordBountyProgress(telemetry) {
  const b = getBounties();
  const completedNow = [];
  const progressed = [];
  let changed = false;
  for (const slot of b.slots) {
    const def = MYTHIC_BOUNTY_BY_ID[slot.id];
    if (!def || slot.progress >= def.target) continue;
    const add = bountyDelta(def, telemetry);
    if (add <= 0) continue;
    const before = slot.progress;
    const after = Math.min(def.target, before + add);
    if (after !== before) {
      slot.progress = after;
      changed = true;
      const done = after >= def.target;
      progressed.push({ def, before, after, done });
      if (done) completedNow.push(def);
    }
  }
  if (changed) persist();
  return { completedNow, progressed, readyCount: readyBountyCount(b) };
}

/** Claim a completed contract, grant its Favor + Commander XP, and rotate in a fresh contract. */
export function claimBounty(id) {
  const b = getBounties();
  const idx = b.slots.findIndex((s) => s.id === id);
  if (idx < 0) return { ok: false, reason: 'Contract not active.' };
  const slot = b.slots[idx];
  const def = MYTHIC_BOUNTY_BY_ID[slot.id];
  if (!def) return { ok: false, reason: 'Unknown contract.' };
  if (slot.progress < def.target) return { ok: false, reason: 'Contract not yet complete.' };

  const grant = grantBonusRewards({ xp: def.xp, favor: def.favor });
  b.completedTotal += 1;
  const used = new Set(b.slots.map((s) => s.id));
  const next = pickNextId(used, b.cursor);
  b.cursor = next.nextCursor;
  b.slots[idx] = { id: next.id, progress: 0 };
  persist();
  return { ok: true, claimed: def, replacement: MYTHIC_BOUNTY_BY_ID[next.id], grant };
}

/** Swap an incomplete active contract for a fresh one from the pool. */
export function rerollBounty(id) {
  const b = getBounties();
  const idx = b.slots.findIndex((s) => s.id === id);
  if (idx < 0) return { ok: false, reason: 'Contract not active.' };
  const slot = b.slots[idx];
  const def = MYTHIC_BOUNTY_BY_ID[slot.id];
  if (def && slot.progress >= def.target) return { ok: false, reason: 'Claim completed contract instead.' };
  const used = new Set(b.slots.map((s) => s.id));
  const next = pickNextId(used, b.cursor);
  b.cursor = next.nextCursor;
  b.slots[idx] = { id: next.id, progress: 0 };
  persist();
  return { ok: true, replacement: MYTHIC_BOUNTY_BY_ID[next.id] };
}

/** Reset cached state (for tests). */
export function resetBounties() {
  current = defaultBounties();
  try {
    const s = storage();
    if (s) s.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
}
