import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom } from './fake-dom.js';
import { BoonBar, boonCategoryKey } from '../../src/ui/hud-boon.js';
import { ORACLE_BOONS } from '../../src/data/progression.js';

before(installFakeDom);

test('every Oracle Boon tag maps to a semantic visual category', () => {
  const valid = new Set(['offense', 'defense', 'economy', 'divinity', 'tempo']);
  for (const boon of ORACLE_BOONS) {
    const key = boonCategoryKey(boon.tag);
    assert.ok(valid.has(key), `${boon.id} tag "${boon.tag}" mapped to ${key}`);
  }
  assert.equal(boonCategoryKey('Offense'), 'offense');
  assert.equal(boonCategoryKey('Siege'), 'offense');
  assert.equal(boonCategoryKey('Defense'), 'defense');
  assert.equal(boonCategoryKey('Economy'), 'economy');
  assert.equal(boonCategoryKey('Sustain'), 'economy');
  assert.equal(boonCategoryKey('Faith'), 'divinity');
  assert.equal(boonCategoryKey('Divinity'), 'divinity');
  assert.equal(boonCategoryKey('Tempo'), 'tempo');
  assert.equal(boonCategoryKey('Creatures'), 'tempo');
});

test('BoonBar renders category classes, tier-2 mythic badges, and dispatches Alt+1..3 picks', () => {
  const picked = [];
  const bar = new BoonBar({ onPick: (id) => picked.push(id) });
  bar.update({ bo: ['ob_thunder_steel', 'ob_aegis_blessing', 'ob_sacred_fury'] });

  assert.equal(bar.showing, true);
  const cards = bar.cards.children;
  assert.equal(cards.length, 3);
  assert.ok(cards[0].className.includes('is-cat-offense'), 'Offense boon gets crimson offense accent');
  assert.ok(cards[1].className.includes('is-cat-defense'), 'Defense boon gets sapphire defense accent');
  assert.ok(cards[2].className.includes('is-cat-divinity'), 'Divinity boon gets amethyst divinity accent');
  assert.ok(cards[2].className.includes('is-tier2'), 'Tier-2 boon keeps mythic gold prestige class');
  assert.equal(cards[0].dataset.cat, 'offense');

  assert.equal(bar.pickIndex(1), true);
  assert.deepEqual(picked, ['ob_aegis_blessing']);
  bar.dispose();
});
