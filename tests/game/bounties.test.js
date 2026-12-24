// Cycle 2 Phase 2B tests: Mythic Bounties / Contracts rotation, progress tracking,
// Divine Favor + Commander XP payouts, rerolling, and Pantheon Mastery Perks integration.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ACTIVE_BOUNTY_COUNT, MYTHIC_BOUNTIES, MYTHIC_BOUNTY_BY_ID, bountyDelta } from '../../src/data/bounties.js';
import {
  getBounties, resetBounties, recordBountyProgress, claimBounty, rerollBounty, readyBountyCount,
} from '../../src/game/bounties.js';
import {
  PANTHEON_MASTERY_PERKS, pantheonXpForLevel, getBoon,
} from '../../src/data/progression.js';
import {
  getProgression, resetProgression, unlockedMasteryPerks, activeCampaignBoons, grantBonusRewards,
} from '../../src/game/progression.js';
import { computeMods } from '../../src/data/upgrades.js';
import { ICON_MAP } from '../../src/ui/icon-map.js';

const stripVS = (s) => String(s || '').replace(/\uFE0F/g, '');

test('MYTHIC_BOUNTIES catalog is well-formed and uses mapped icons only', () => {
  assert.ok(MYTHIC_BOUNTIES.length >= 10);
  const ids = new Set();
  for (const b of MYTHIC_BOUNTIES) {
    assert.ok(!ids.has(b.id), `unique id ${b.id}`);
    ids.add(b.id);
    assert.ok(b.target > 0 && b.favor > 0 && b.xp > 0);
    assert.ok(Object.hasOwn(ICON_MAP, stripVS(b.icon)), `icon ${b.icon} mapped in icon-map.js`);
  }
  for (const pk of PANTHEON_MASTERY_PERKS) {
    assert.ok(Object.hasOwn(ICON_MAP, stripVS(pk.icon)), `perk icon ${pk.icon} mapped in icon-map.js`);
    assert.ok(getBoon(pk.id), `perk ${pk.id} resolves via getBoon()`);
  }
});

test('Mythic Bounties progress across matches, pay out Favor & XP on claim, and rotate cleanly', () => {
  resetProgression();
  resetBounties();
  const initial = getBounties();
  assert.equal(initial.slots.length, ACTIVE_BOUNTY_COUNT);
  assert.equal(readyBountyCount(), 0);

  // Starter trio: b_slayer_25 (kills:25), b_gods_3 (godsSummoned:3), b_build_15 (buildingsBuilt:15)
  const r1 = recordBountyProgress({ result: 'victory', kills: 30, godsSummoned: 2, buildingsBuilt: 10 });
  assert.equal(r1.completedNow.length, 1);
  assert.equal(r1.completedNow[0].id, 'b_slayer_25');
  assert.equal(readyBountyCount(), 1);

  // Cannot claim an incomplete contract
  assert.equal(claimBounty('b_gods_3').ok, false);

  // Claim completed contract -> awards Favor + XP, increments completedTotal, rotates in new unique contract
  const favorBefore = getProgression().favor;
  const xpBefore = getProgression().xp;
  const claimed = claimBounty('b_slayer_25');
  assert.equal(claimed.ok, true);
  assert.equal(claimed.claimed.id, 'b_slayer_25');
  assert.ok(claimed.replacement && claimed.replacement.id !== 'b_slayer_25');
  assert.ok(getProgression().favor >= favorBefore + MYTHIC_BOUNTY_BY_ID.b_slayer_25.favor);
  assert.equal(getProgression().xp, xpBefore + MYTHIC_BOUNTY_BY_ID.b_slayer_25.xp);
  assert.equal(getBounties().completedTotal, 1);
  assert.equal(readyBountyCount(), 0);

  // Active slots stay unique
  const slotIds = new Set(getBounties().slots.map((s) => s.id));
  assert.equal(slotIds.size, ACTIVE_BOUNTY_COUNT);

  // Reroll an incomplete contract swaps it cleanly
  const beforeReroll = getBounties().slots[1].id;
  const rr = rerollBounty(beforeReroll);
  assert.equal(rr.ok, true);
  assert.notEqual(getBounties().slots[1].id, beforeReroll);

  // Special metrics: heroicWins & unbrokenWins
  assert.equal(bountyDelta(MYTHIC_BOUNTY_BY_ID.b_heroic_1, { result: 'victory', campaign: true, difficulty: 'hard' }), 1);
  assert.equal(bountyDelta(MYTHIC_BOUNTY_BY_ID.b_heroic_1, { result: 'victory', campaign: true, difficulty: 'normal' }), 0);
  assert.equal(bountyDelta(MYTHIC_BOUNTY_BY_ID.b_unbroken_1, { result: 'victory', buildingsLost: 0 }), 1);
  assert.equal(bountyDelta(MYTHIC_BOUNTY_BY_ID.b_unbroken_1, { result: 'victory', buildingsLost: 2 }), 0);
});

test('Pantheon Mastery Perks unlock by level, flow into activeCampaignBoons and computeMods', () => {
  resetProgression({ pantheonXp: { greek: pantheonXpForLevel(8) } });
  const unlocked = unlockedMasteryPerks('greek');
  assert.deepEqual(unlocked, ['pm_lv2', 'pm_lv4', 'pm_lv6', 'pm_lv8']);
  assert.deepEqual(unlockedMasteryPerks('norse'), []);

  const boons = activeCampaignBoons(getProgression(), 'greek');
  assert.ok(boons.includes('pm_lv6'));
  assert.ok(boons.includes('pm_lv8'));

  const mods = computeMods([], 'greek', null, boons);
  assert.ok(mods.perks.cooldown >= 0.08, 'Lv.6 Divine Conduit reduces ability cooldowns');
  assert.ok(mods.buildings.shrine && mods.buildings.shrine.faith >= 0.05, 'Lv.2 Devout Chorus boosts prayer faith');

  // grantBonusRewards crosses Commander Level and awards level-up Favor bonus
  resetProgression({ xp: 0, favor: 0 });
  const g = grantBonusRewards({ xp: 200, favor: 50 });
  assert.ok(g.levelsGained >= 1);
  assert.ok(g.favorGained > 50, 'included level-up Favor bonus');
});
