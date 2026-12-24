// Cycle 4B tests: In-match Active Blessings Ledger grouping for Oracle Boons, Chapter Relics,
// Pantheon Mastery Perks, War Council upgrades, and solo Ascension Mutators.
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupActiveBlessings } from '../../src/ui/hud.js';
import { boonsOf, modsOf } from '../../src/ui/hud-data.js';
import { unitMods, buildingMods } from '../../src/data/upgrades.js';
import { UNITS } from '../../src/data/index.js';

test('groupActiveBlessings groups mutator, oracle boons, relics, mastery perks, and war council cleanly', () => {
  const groups = groupActiveBlessings(
    ['wc_forged_bronze', 'crelic_aegis_thera', 'pm_lv2', 'pm_lv6', 'ob_thunder_steel'],
    'blood_moon',
  );
  assert.deepEqual(groups.map((g) => g.id), ['mutator', 'oracle', 'relic', 'mastery', 'council']);
  assert.equal(groups[0].items[0].name, 'Blood Moon');
  assert.equal(groups[1].items[0].id, 'ob_thunder_steel');
  assert.equal(groups[2].items[0].id, 'crelic_aegis_thera');
  assert.equal(groups[3].items.length, 2);
  assert.equal(groups[4].items[0].id, 'wc_forged_bronze');

  // Empty & 'none' mutator yields zero groups
  assert.deepEqual(groupActiveBlessings([], 'none'), []);
  assert.deepEqual(groupActiveBlessings([], null), []);
});

test('modsOf includes active War Council, Chapter Relic, Mastery Perk, and Oracle boons matching sim stats', () => {
  const vs = {
    players: [
      {
        pantheon: 'greek',
        up: [],
        rl: [],
        bn: ['wc_forged_bronze', 'crelic_aegis_thera', 'pm_lv2', 'ob_thunder_steel'],
      },
    ],
  };
  assert.equal(boonsOf(vs, 0).length, 4);
  const m = modsOf(vs, 0);
  const um = unitMods(m, UNITS.warrior);
  // Forged Bronze (+6%) + Thunderforged Steel (+14%) = +20% warrior damage
  assert.ok(Math.abs(um.damage - 0.2) < 1e-6, `expected +20% damage, got ${um.damage}`);
  // Greek Hoplite Drill (+1) + Aegis of Thera (+1) = +2 warrior armor
  assert.equal(um.armor, 2);
  // Devout Chorus Lv.2 (+5% prayer faith)
  const sm = buildingMods(m, 'shrine');
  assert.ok(sm.faith >= 0.05);
});
