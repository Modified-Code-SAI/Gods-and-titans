// Persistent player progression store (localStorage under 'mythicwar-progression',
// device-local like career.js and campaign-progress.js, safe in private mode & Node):
// Commander XP & Level (1..50), Pantheon Mastery XP (1..10 per pantheon), Divine Favor
// currency, War Council persistent upgrades, Chapter Relics (up to 3 equipped),
// 3-Star Campaign Mission Mastery, Star Milestone chests, and preferred campaign difficulty.
import { PANTHEON_LIST } from '../data/pantheon-list.js';
import { CHAPTERS, MISSIONS, chapterOf } from '../data/campaign.js';
import {
  MAX_EQUIPPED_RELICS, LEVEL_UP_FAVOR, MASTERY_UP_FAVOR, CHAPTER_CLEAR_FAVOR,
  DIFFICULTY_BY_ID, WAR_COUNCIL_BY_ID, CHAPTER_RELICS, CHAPTER_RELIC_BY_ID,
  STAR_MILESTONES, TRIAL_MILESTONES, PANTHEON_MASTERY_PERKS, commanderRank, pantheonMastery, calculateMatchRewards,
} from '../data/progression.js';
import { CODEX_ENTRIES, missionDispatch } from '../data/saga-lore.js';
import { getProgress, wonCount, chaptersDone } from './campaign-progress.js';
import { safeStorage as storage } from '../storage.js';

const STORAGE_KEY = 'mythicwar-progression';

let current = null;
const listeners = new Set();

export function emptyProgression() {
  return {
    xp: 0,
    favor: 0,
    favorEarned: 0,
    pantheonXp: {},
    upgrades: {},
    equippedRelics: [],
    missionStars: {}, // missionId -> { stars: 1..3, diff: string, best: seconds }
    claimedMilestones: {}, // milestoneId -> true
    claimedChapters: {}, // chapterId -> true (awards +250 Favor epilogue chest once per chapter)
    bestTrialWave: 0, // highest Trial of the Titans wave survived
    claimedTrialMilestones: {}, // trialMilestoneId -> true
    preferredDiff: 'normal',
  };
}

const num = (v) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0);

export function sanitizeProgression(raw) {
  const out = emptyProgression();
  if (!raw || typeof raw !== 'object') return out;
  out.xp = num(raw.xp);
  out.favor = num(raw.favor);
  out.favorEarned = Math.max(out.favor, num(raw.favorEarned));
  if (raw.pantheonXp && typeof raw.pantheonXp === 'object') {
    for (const p of PANTHEON_LIST) {
      const v = num(raw.pantheonXp[p.id]);
      if (v > 0) out.pantheonXp[p.id] = v;
    }
  }
  if (raw.upgrades && typeof raw.upgrades === 'object') {
    for (const id of Object.keys(raw.upgrades)) {
      if (raw.upgrades[id] && Object.hasOwn(WAR_COUNCIL_BY_ID, id)) out.upgrades[id] = true;
    }
  }
  if (Array.isArray(raw.equippedRelics)) {
    const seen = new Set();
    for (const id of raw.equippedRelics) {
      if (seen.size >= MAX_EQUIPPED_RELICS) break;
      if (typeof id === 'string' && Object.hasOwn(CHAPTER_RELIC_BY_ID, id) && !seen.has(id)) {
        seen.add(id);
        out.equippedRelics.push(id);
      }
    }
  }
  if (raw.missionStars && typeof raw.missionStars === 'object') {
    for (const m of MISSIONS) {
      const r = raw.missionStars[m.id];
      if (!r || typeof r !== 'object') continue;
      const stars = Math.min(3, Math.max(0, num(r.stars)));
      if (stars > 0) {
        out.missionStars[m.id] = {
          stars,
          diff: DIFFICULTY_BY_ID[r.diff] ? r.diff : 'normal',
          best: num(r.best),
        };
      }
    }
  }
  if (raw.claimedMilestones && typeof raw.claimedMilestones === 'object') {
    for (const ms of STAR_MILESTONES) if (raw.claimedMilestones[ms.id]) out.claimedMilestones[ms.id] = true;
  }
  if (raw.claimedChapters && typeof raw.claimedChapters === 'object') {
    for (const ch of CHAPTERS) if (raw.claimedChapters[ch.id]) out.claimedChapters[ch.id] = true;
  }
  out.bestTrialWave = num(raw.bestTrialWave);
  if (raw.claimedTrialMilestones && typeof raw.claimedTrialMilestones === 'object') {
    for (const tm of TRIAL_MILESTONES) if (raw.claimedTrialMilestones[tm.id]) out.claimedTrialMilestones[tm.id] = true;
  }
  if (typeof raw.preferredDiff === 'string' && DIFFICULTY_BY_ID[raw.preferredDiff]) out.preferredDiff = raw.preferredDiff;
  return out;
}

/** Sync retroactively with campaign-progress so any pre-existing mission win grants at least 1 Star. */
function syncCampaignStars(p) {
  const cp = getProgress();
  let changed = false;
  for (const m of MISSIONS) {
    const won = cp.won[m.id];
    if (!won) continue;
    if (!p.missionStars[m.id]) {
      p.missionStars[m.id] = { stars: 1, diff: 'normal', best: num(won.best) };
      changed = true;
    }
  }
  return changed;
}

function persist() {
  try {
    const s = storage();
    if (s) s.setItem(STORAGE_KEY, JSON.stringify(current));
  } catch {
    // ignore storage quota/privacy block
  }
  for (const fn of [...listeners]) {
    try { fn(current); } catch (err) { console.warn('[progression] listener failed', err); }
  }
}

export function getProgression() {
  if (!current) {
    let raw = null;
    try {
      const s = storage();
      raw = s ? JSON.parse(s.getItem(STORAGE_KEY) || 'null') : null;
    } catch {
      raw = null;
    }
    current = sanitizeProgression(raw);
    if (syncCampaignStars(current)) persist();
  }
  return current;
}

export function onProgressionChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Total campaign stars earned (0..150). */
export function totalStars(p = getProgression()) {
  let n = 0;
  for (const m of MISSIONS) if (p.missionStars[m.id]) n += p.missionStars[m.id].stars;
  return n;
}

/** Stars earned in one chapter (0..15). */
export function chapterStars(chapterId, p = getProgression()) {
  const ch = CHAPTERS.find((c) => c.id === chapterId);
  if (!ch) return 0;
  let n = 0;
  for (const m of ch.missions) if (p.missionStars[m.id]) n += p.missionStars[m.id].stars;
  return n;
}

/** Which Legendary Chapter Relics are currently unlocked on this device. */
export function unlockedRelicIds(p = getProgression()) {
  const cp = getProgress();
  const totalWon = Math.max(wonCount(cp), Object.keys(p.missionStars).length);
  const doneCh = new Set(chaptersDone(cp));
  for (const ch of CHAPTERS) {
    if (ch.missions.every((m) => p.missionStars[m.id])) doneCh.add(ch.id);
  }
  const out = [];
  for (const r of CHAPTER_RELICS) {
    const byMissionCount = r.unlockMissions && totalWon >= r.unlockMissions;
    const byChapter = r.unlockChapter && doneCh.has(r.unlockChapter);
    const byMastery = pantheonMastery(r.pantheon, p.pantheonXp[r.pantheon] || 0).level >= 4;
    if (byMissionCount || byChapter || byMastery) out.push(r.id);
  }
  return out;
}

/** Can this War Council upgrade be purchased right now? */
export function canPurchaseUpgrade(id, p = getProgression()) {
  const up = WAR_COUNCIL_BY_ID[id];
  if (!up) return { ok: false, reason: 'Unknown upgrade.' };
  if (p.upgrades[id]) return { ok: false, reason: 'Already forged.' };
  if (up.requires && !p.upgrades[up.requires]) {
    const req = WAR_COUNCIL_BY_ID[up.requires];
    return { ok: false, reason: `Requires ${req ? req.name : up.requires} first.` };
  }
  if (p.favor < up.cost) return { ok: false, reason: `Need ${up.cost - p.favor} more Divine Favor.` };
  return { ok: true, reason: '' };
}

/** Spend Divine Favor to permanently forge a War Council upgrade. */
export function purchaseUpgrade(id) {
  const p = getProgression();
  const check = canPurchaseUpgrade(id, p);
  if (!check.ok) return { ok: false, reason: check.reason };
  const up = WAR_COUNCIL_BY_ID[id];
  p.favor -= up.cost;
  p.upgrades[id] = true;
  persist();
  return { ok: true, upgrade: up, favor: p.favor };
}

/** Toggle/equip a Legendary Chapter Relic into the 3-slot active campaign loadout. */
export function toggleEquipRelic(id) {
  const p = getProgression();
  if (!Object.hasOwn(CHAPTER_RELIC_BY_ID, id)) return { ok: false, reason: 'Unknown relic.' };
  const idx = p.equippedRelics.indexOf(id);
  if (idx >= 0) {
    p.equippedRelics.splice(idx, 1);
    persist();
    return { ok: true, equipped: false, list: p.equippedRelics.slice() };
  }
  const unlocked = unlockedRelicIds(p);
  if (!unlocked.includes(id)) return { ok: false, reason: 'Relic is still locked.' };
  if (p.equippedRelics.length >= MAX_EQUIPPED_RELICS) {
    return { ok: false, reason: `All ${MAX_EQUIPPED_RELICS} relic slots are full. Unequip one first.` };
  }
  p.equippedRelics.push(id);
  persist();
  return { ok: true, equipped: true, list: p.equippedRelics.slice() };
}

/** Set the player's preferred Campaign difficulty ('story' | 'normal' | 'hard' | 'mythic'). */
export function setPreferredDifficulty(diff) {
  if (!DIFFICULTY_BY_ID[diff]) return getProgression().preferredDiff;
  const p = getProgression();
  if (p.preferredDiff !== diff) {
    p.preferredDiff = diff;
    persist();
  }
  return p.preferredDiff;
}

/** Unlocked Pantheon Mastery Perk IDs for a given pantheon on this device. */
export function unlockedMasteryPerks(pantheonId, p = getProgression()) {
  if (!pantheonId) return [];
  const lv = pantheonMastery(pantheonId, (p.pantheonXp && p.pantheonXp[pantheonId]) || 0).level;
  return PANTHEON_MASTERY_PERKS.filter((pk) => lv >= pk.level).map((pk) => pk.id);
}

/** Active boon IDs to apply to a solo Campaign / Trial match (upgrades + equipped relics + pantheon mastery perks). */
export function activeCampaignBoons(p = getProgression(), pantheonId = null) {
  const unlocked = new Set(unlockedRelicIds(p));
  const out = Object.keys(p.upgrades).filter((id) => p.upgrades[id] && Object.hasOwn(WAR_COUNCIL_BY_ID, id));
  for (const rid of p.equippedRelics) if (unlocked.has(rid)) out.push(rid);
  if (pantheonId) {
    for (const pid of unlockedMasteryPerks(pantheonId, p)) out.push(pid);
  }
  return out;
}

/**
 * Grant bonus Commander XP and Divine Favor (e.g. claiming a Mythic Bounty contract).
 * Automatically awards level-up Favor bonuses if the XP crosses one or more Commander Levels!
 */
export function grantBonusRewards({ xp = 0, favor = 0 } = {}) {
  const p = getProgression();
  const addXp = num(xp);
  const baseFavor = num(favor);
  const prevRank = commanderRank(p.xp);
  p.xp += addXp;
  const nextRank = commanderRank(p.xp);
  const levelsGained = Math.max(0, nextRank.level - prevRank.level);
  const levelBonus = levelsGained * LEVEL_UP_FAVOR;
  const favorGained = baseFavor + levelBonus;
  p.favor += favorGained;
  p.favorEarned += favorGained;
  persist();
  return {
    xpGained: addXp,
    favorGained,
    baseFavor,
    levelBonus,
    favorBalance: p.favor,
    prevRank,
    nextRank,
    levelsGained,
  };
}

/**
 * Award XP, Pantheon Mastery XP, Divine Favor, Mission Stars, Star Milestone chests,
 * and newly unlocked relics at the end of a match. Returns a rich reward-ceremony payload!
 */
export function claimMatchRewards(match) {
  const p = getProgression();
  const prevRank = commanderRank(p.xp);
  const prevMastery = match.pantheon ? pantheonMastery(match.pantheon, p.pantheonXp[match.pantheon] || 0) : null;
  const prevRelics = new Set(unlockedRelicIds(p));
  const prevStarRec = match.campaign && match.mission ? p.missionStars[match.mission.id] : null;
  const calc = calculateMatchRewards({ ...match, prevStars: prevStarRec ? prevStarRec.stars : 0 });

  // Update mission stars before checking milestones & relic unlocks
  if (match.campaign && match.result === 'victory' && match.mission && calc.stars) {
    const id = match.mission.id;
    const prev = p.missionStars[id];
    const t = Math.max(1, Math.floor(match.time || 1));
    p.missionStars[id] = {
      stars: Math.max(prev ? prev.stars : 0, calc.stars.stars),
      diff: calc.difficulty,
      best: prev && prev.best > 0 ? Math.min(prev.best, t) : t,
    };
  }

  p.xp += calc.xp;
  let bonusFavor = 0;
  const nextRank = commanderRank(p.xp);
  const levelsGained = Math.max(0, nextRank.level - prevRank.level);
  if (levelsGained > 0) bonusFavor += levelsGained * LEVEL_UP_FAVOR;

  let nextMastery = prevMastery;
  let masteryGained = 0;
  if (match.pantheon && calc.pantheonXp > 0) {
    p.pantheonXp[match.pantheon] = (p.pantheonXp[match.pantheon] || 0) + calc.pantheonXp;
    nextMastery = pantheonMastery(match.pantheon, p.pantheonXp[match.pantheon]);
    masteryGained = Math.max(0, nextMastery.level - prevMastery.level);
    if (masteryGained > 0) bonusFavor += masteryGained * MASTERY_UP_FAVOR;
  }

  // Check Star Milestone Chests
  const starsNow = totalStars(p);
  const unlockedMilestones = [];
  for (const ms of STAR_MILESTONES) {
    if (starsNow >= ms.stars && !p.claimedMilestones[ms.id]) {
      p.claimedMilestones[ms.id] = true;
      bonusFavor += ms.favor;
      unlockedMilestones.push(ms);
    }
  }

  // Check Trial of the Titans Endless Wave Milestone Chests
  const unlockedTrialMilestones = [];
  if (match.result === 'survival' && Number(match.wave) > 0) {
    const waveNow = Math.floor(match.wave);
    if (waveNow > (p.bestTrialWave || 0)) p.bestTrialWave = waveNow;
    for (const tm of TRIAL_MILESTONES) {
      if (p.bestTrialWave >= tm.wave && !p.claimedTrialMilestones[tm.id]) {
        p.claimedTrialMilestones[tm.id] = true;
        bonusFavor += tm.favor;
        unlockedTrialMilestones.push(tm);
      }
    }
  }

  // Check Chapter Conquered Epilogue Chest (+250 Favor + Newly Unsealed Secret Chronicle!)
  let chapterCleared = null;
  if (match.campaign && match.result === 'victory' && match.mission) {
    const ch = chapterOf(match.mission);
    if (ch && !p.claimedChapters[ch.id] && ch.missions.every((m) => !!p.missionStars[m.id])) {
      p.claimedChapters[ch.id] = true;
      bonusFavor += CHAPTER_CLEAR_FAVOR;
      const chronicle = CODEX_ENTRIES.find((e) => e.chapter === ch.id && e.kind === 'chronicle') || null;
      chapterCleared = { chapter: ch, bonusFavor: CHAPTER_CLEAR_FAVOR, chronicle };
    }
  }

  const totalFavorGain = calc.favor + bonusFavor;
  p.favor += totalFavorGain;
  p.favorEarned += totalFavorGain;

  // Check newly unlocked Legendary Chapter Relics (auto-equip if a free slot is open!)
  const nowRelics = unlockedRelicIds(p);
  const newlyUnlockedRelics = [];
  for (const rid of nowRelics) {
    if (prevRelics.has(rid)) continue;
    const rel = CHAPTER_RELIC_BY_ID[rid];
    if (rel) {
      newlyUnlockedRelics.push(rel);
      if (p.equippedRelics.length < MAX_EQUIPPED_RELICS && !p.equippedRelics.includes(rid)) {
        p.equippedRelics.push(rid);
      }
    }
  }

  const dispatch = match.campaign && match.mission
    ? missionDispatch(match.mission, { won: match.result === 'victory', stars: calc.stars ? calc.stars.stars : 0 })
    : null;

  persist();
  return {
    xpGained: calc.xp,
    pantheonXpGained: calc.pantheonXp,
    favorGained: totalFavorGain,
    baseFavor: calc.favor,
    bonusFavor,
    favorBalance: p.favor,
    lines: calc.lines,
    stars: calc.stars,
    newStars: calc.newStars,
    totalStars: starsNow,
    prevRank,
    nextRank,
    levelsGained,
    pantheon: match.pantheon || null,
    prevMastery,
    nextMastery,
    masteryGained,
    unlockedMilestones,
    unlockedTrialMilestones,
    bestTrialWave: p.bestTrialWave || 0,
    chapterCleared,
    dispatch,
    newlyUnlockedRelics,
  };
}

/** Reset progression (tests or user reset). */
export function resetProgression(raw = undefined) {
  current = raw === undefined ? emptyProgression() : sanitizeProgression(raw);
  persist();
}
