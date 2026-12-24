// Cycle 4B tests: In-match Active Blessings Ledger grouping for Oracle Boons, Chapter Relics,
// Pantheon Mastery Perks, War Council upgrades, and solo Ascension Mutators.
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupActiveBlessings } from '../../src/ui/hud.js';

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
