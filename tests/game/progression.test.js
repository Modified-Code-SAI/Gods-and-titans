// Wave 2 persistent progression tests: Commander leveling (1..50), Pantheon mastery (1..10),
// 3-Star campaign mastery, War Council upgrade tree, Chapter Relics, and deterministic sim boon injection.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  COMMANDER_MAX_LEVEL, PANTHEON_MAX_LEVEL, MAX_EQUIPPED_RELICS, CHAPTER_CLEAR_FAVOR,
  WAR_COUNCIL_UPGRADES, CHAPTER_RELICS, ORACLE_BOONS, STAR_MILESTONES, TRIAL_MILESTONES, ASCENSION_MUTATORS,
  commanderXpForLevel, commanderRank, pantheonXpForLevel, pantheonMastery,
  evaluateMissionStars, calculateMatchRewards, boonStartBonus,
} from '../../src/data/progression.js';
import {
  getProgression, resetProgression, purchaseUpgrade, canPurchaseUpgrade,
  toggleEquipRelic, claimMatchRewards, activeCampaignBoons, totalStars, unlockedRelicIds,
} from '../../src/game/progression.js';
import { resetProgress } from '../../src/game/campaign-progress.js';
import { CHAPTERS, MISSION_BY_ID } from '../../src/data/campaign.js';
import { campaignSetup } from '../../src/sim/campaign.js';
import { createWorld } from '../../src/sim/world.js';
import { packMatch, unpackMatch } from '../../src/game/save-game.js';

test('Commander XP (1..50) and Pantheon Mastery XP (1..10) curves are strictly increasing and bounded', () => {
  let prev = -1;
  for (let lv = 1; lv <= COMMANDER_MAX_LEVEL; lv++) {
    const xp = commanderXpForLevel(lv);
    assert.ok(xp > prev, `commander level ${lv} xp ${xp} > ${prev}`);
    assert.equal(commanderRank(xp).level, lv);
    prev = xp;
  }
  assert.equal(commanderRank(1e9).level, COMMANDER_MAX_LEVEL);
  assert.equal(commanderRank(1e9).max, true);

  prev = -1;
  for (let lv = 1; lv <= PANTHEON_MAX_LEVEL; lv++) {
    const xp = pantheonXpForLevel(lv);
    assert.ok(xp > prev, `pantheon level ${lv} xp ${xp} > ${prev}`);
    assert.equal(pantheonMastery('greek', xp).level, lv);
    prev = xp;
  }
  assert.equal(pantheonMastery('greek', 1e9).level, PANTHEON_MAX_LEVEL);
});

test('War Council has 24 upgrades across 4 branches, 10 Chapter Relics, and 12 Oracle Boons', () => {
  assert.equal(WAR_COUNCIL_UPGRADES.length, 24);
  assert.equal(CHAPTER_RELICS.length, 10);
  assert.equal(ORACLE_BOONS.length, 12);
  assert.ok(STAR_MILESTONES.length >= 6);
});

test('claimMatchRewards grants stars, XP, level-ups, milestone favor, and auto-equips first Chapter Relic', () => {
  resetProgress();
  resetProgression();
  const m1 = MISSION_BY_ID.shore;
  const r = claimMatchRewards({
    result: 'victory',
    campaign: true,
    mission: m1,
    pantheon: 'greek',
    time: 420,
    kills: 45,
    buildingsLost: 0,
    bonusDone: true,
    difficulty: 'hard',
  });
  assert.equal(r.stars.stars, 3, 'all 3 stars earned on Heroic fast win');
  assert.equal(r.newStars, 3);
  assert.equal(totalStars(), 3);
  assert.ok(r.xpGained > 400);
  assert.ok(r.levelsGained >= 1, 'leveled up on first heroic 3-star win');
  assert.equal(r.unlockedMilestones.length, 1, 'claimed First Light 3-star milestone');
  assert.equal(r.newlyUnlockedRelics.length, 1, 'unlocked Aegis of Thera after Mission 1');
  assert.equal(r.newlyUnlockedRelics[0].id, 'crelic_aegis_thera');
  assert.ok(getProgression().equippedRelics.includes('crelic_aegis_thera'));
  assert.ok(unlockedRelicIds().includes('crelic_aegis_thera'));
});

test('War Council purchase flow enforces prerequisites, Favor cost, and max 3 equipped relics', () => {
  resetProgress();
  resetProgression({ favor: 500, missionStars: { shore: { stars: 3, diff: 'normal', best: 300 } } });
  // Tier 2 requires Tier 1
  assert.equal(canPurchaseUpgrade('wc_quiver_of_dawn').ok, false);
  const buy1 = purchaseUpgrade('wc_forged_bronze');
  assert.equal(buy1.ok, true);
  assert.equal(getProgression().favor, 420);
  assert.equal(canPurchaseUpgrade('wc_quiver_of_dawn').ok, true);
  const buy2 = purchaseUpgrade('wc_royal_treasury');
  assert.equal(buy2.ok, true);
  assert.equal(purchaseUpgrade('wc_royal_treasury').ok, false, 'no double purchase');

  // Toggle relic unequip / re-equip
  const t1 = toggleEquipRelic('crelic_aegis_thera');
  assert.equal(t1.ok, true);
  assert.equal(t1.equipped, true);
  assert.ok(activeCampaignBoons().includes('wc_forged_bronze'));
  assert.ok(activeCampaignBoons().includes('crelic_aegis_thera'));
  assert.equal(MAX_EQUIPPED_RELICS, 3);
});

test('Campaign boons apply deterministically to starting resources, unit stats, and survive save/load', () => {
  const boons = ['wc_royal_treasury', 'wc_sacred_incense', 'wc_forged_bronze', 'crelic_aegis_thera'];
  const sb = boonStartBonus(boons);
  assert.deepEqual(sb, { gold: 150, wood: 100, faith: 50 });

  const plainSetup = campaignSetup('shore', { difficulty: 'normal' });
  const boonSetup = campaignSetup('shore', { difficulty: 'normal', boons });
  const wPlain = createWorld(plainSetup);
  const wBoon = createWorld(boonSetup);

  assert.equal(wBoon.players[0].gold, wPlain.players[0].gold + 150);
  assert.equal(wBoon.players[0].wood, wPlain.players[0].wood + 100);
  assert.equal(wBoon.players[0].faith, wPlain.players[0].faith + 50);

  const uPlain = wPlain.unitList.find((u) => u.owner === 0 && u.type === 'warrior');
  const uBoon = wBoon.unitList.find((u) => u.owner === 0 && u.type === 'warrior');
  assert.ok(uBoon.maxHp > uPlain.maxHp, 'Aegis of Thera raised infantry HP');
  assert.ok(uBoon.baseDamage > uPlain.baseDamage, 'Forged Bronze raised warrior damage');
  assert.equal(uBoon.baseArmor, uPlain.baseArmor + 1, 'Aegis of Thera added +1 armor');

  // Save/load round-trip preserves boons & determinism
  const packed = packMatch(wBoon, new Map(), { myIndex: 0 });
  const { world: restored } = unpackMatch(packed);
  assert.deepEqual(restored.players[0].boons, wBoon.players[0].boons);
  restored.tick();
  wBoon.tick();
  assert.equal(restored.players[0].gold, wBoon.players[0].gold);

  // Mythic difficulty scales enemy AI to brutal
  const mythicSetup = campaignSetup('longhouses', { difficulty: 'mythic' });
  assert.equal(mythicSetup.players[1].difficulty, 'brutal');
  const ev = evaluateMissionStars(MISSION_BY_ID.shore, { time: 500, buildingsLost: 0, bonusDone: false, difficulty: 'mythic' });
  assert.equal(ev.stars, 3);
  assert.ok(calculateMatchRewards({ result: 'victory', campaign: true, mission: MISSION_BY_ID.shore, difficulty: 'mythic', kills: 20 }).favor > 200);
});

test('Chapter completion awards +250 Favor epilogue chest and unsealed Secret Chronicle once', () => {
  resetProgress();
  const ch1 = CHAPTERS[0];
  const fourWon = Object.fromEntries(ch1.missions.slice(0, 4).map((m) => [m.id, { stars: 2, diff: 'normal', best: 400 }]));
  resetProgression({ missionStars: fourWon });
  const r = claimMatchRewards({
    result: 'victory',
    campaign: true,
    mission: ch1.missions[4],
    pantheon: 'greek',
    time: 480,
    kills: 50,
    buildingsLost: 0,
    difficulty: 'normal',
  });
  assert.ok(r.chapterCleared, 'chapter epilogue returned on 5th mission win');
  assert.equal(r.chapterCleared.chapter.id, ch1.id);
  assert.equal(r.chapterCleared.bonusFavor, CHAPTER_CLEAR_FAVOR);
  assert.ok(r.chapterCleared.chronicle && r.chapterCleared.chronicle.kind === 'chronicle');

  // Replaying mission 5 does NOT double-award the one-time chapter chest
  const r2 = claimMatchRewards({
    result: 'victory',
    campaign: true,
    mission: ch1.missions[4],
    pantheon: 'greek',
    time: 450,
    kills: 50,
    buildingsLost: 0,
    difficulty: 'normal',
  });
  assert.equal(r2.chapterCleared, null);
});

test('Solo Ascension Mutators apply opening boon, enemy scaling, and reward multiplier deterministically', () => {
  assert.ok(ASCENSION_MUTATORS.length >= 5);
  const baseSetup = {
    seed: 9123,
    mapSize: 'small',
    landscape: 'meadows',
    players: [
      { index: 0, name: 'Hero', kind: 'human', pantheon: 'greek', team: 1, color: '#d04040' },
      { index: 1, name: 'AI', kind: 'ai', difficulty: 'normal', pantheon: 'norse', team: 2, color: '#4060d0' },
    ],
  };
  const wOracle = createWorld({ ...baseSetup, mutator: 'oracle_storm' });
  assert.ok(Array.isArray(wOracle.players[0].boonOffer) && wOracle.players[0].boonOffer.length === 3, 'Oracle Crucible offers opening boon');
  assert.ok(wOracle.players[1].boons.includes('mut_iron_foes'), 'enemy AI receives mutator toughness');

  const wWrath = createWorld({ ...baseSetup, mutator: 'wrath_titans' });
  assert.equal(wWrath.players[0].faith, createWorld(baseSetup).players[0].faith + 100, 'Wrath of Titans grants +100 starting faith');
  assert.ok(wWrath.players[1].mods.work >= 0.25, 'enemy AI gathers faster');

  const plainRw = calculateMatchRewards({ result: 'victory', kills: 30, pantheon: 'greek' });
  const wrathRw = calculateMatchRewards({ result: 'victory', kills: 30, pantheon: 'greek', mutator: 'wrath_titans' });
  assert.ok(wrathRw.favor > plainRw.favor * 1.35, 'Wrath of Titans multiplies Favor payout');
  assert.ok(wrathRw.xp > plainRw.xp * 1.35, 'Wrath of Titans multiplies XP payout');
});

test('Trial of the Titans wave milestones award one-time Favor chests and persist best wave', () => {
  assert.equal(TRIAL_MILESTONES.length, 5);
  resetProgress();
  resetProgression();
  const r1 = claimMatchRewards({ result: 'survival', wave: 6, kills: 70, pantheon: 'norse' });
  assert.equal(r1.bestTrialWave, 6);
  assert.deepEqual(r1.unlockedTrialMilestones.map((m) => m.id), ['trial_w3', 'trial_w5']);
  assert.equal(getProgression().bestTrialWave, 6);

  // Repeating wave 6 does not re-claim Wave 3 or Wave 5 chests; reaching Wave 10 claims trial_w10 only
  const r2 = claimMatchRewards({ result: 'survival', wave: 6, kills: 40, pantheon: 'norse' });
  assert.equal(r2.unlockedTrialMilestones.length, 0);
  const r3 = claimMatchRewards({ result: 'survival', wave: 10, kills: 120, pantheon: 'norse' });
  assert.deepEqual(r3.unlockedTrialMilestones.map((m) => m.id), ['trial_w10']);
  assert.equal(getProgression().bestTrialWave, 10);
});
