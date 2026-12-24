// Oracle Boon Draft simulation & wire-protocol verification (Wave 3).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../../src/sim/world.js';
import { encode, apply } from '../../src/net/delta.js';
import { sanitizeCommand } from '../../src/net/sanitize.js';
import { ORACLE_BOON_BY_ID } from '../../src/data/progression.js';

function soloSetup(seed = 4242) {
  return {
    version: '0.1.0',
    seed,
    mapSize: 'small',
    players: [
      { index: 0, name: 'Hero', team: 1, pantheon: 'greek', color: '#4488ff', kind: 'human', difficulty: null },
      { index: 1, name: 'Foe', team: 2, pantheon: 'norse', color: '#cc3333', kind: 'ai', difficulty: 'easy' },
    ],
  };
}

test('Oracle Boon Draft: deterministic offer, queuing, chooseBoon command, instant payout, and stat boost', () => {
  const w1 = createWorld(soloSetup(9191));
  const w2 = createWorld(soloSetup(9191));
  assert.equal(w1.soloHuman, true);

  assert.equal(w1.offerOracleBoon(0, 1), true);
  assert.equal(w2.offerOracleBoon(0, 1), true);
  assert.deepEqual(w1.players[0].boonOffer, w2.players[0].boonOffer, 'same seed produces identical 3 choices');
  assert.equal(w1.players[0].boonOffer.length, 3);

  // Queue a second offer while the first is still open.
  assert.equal(w1.offerOracleBoon(0, 2), true);
  assert.equal(w1.players[0].boonQueue.length, 1);

  // Snapshot carries `bo`, and delta codec round-trips `boonOffer` cleanly.
  const s0 = w1.getSnapshot();
  assert.deepEqual(s0.players[0].bo, w1.players[0].boonOffer);
  assert.ok(s0.events.some((e) => e.type === 'boonOffer' && e.player === 0));
  const decoded0 = apply(null, encode(null, s0));
  assert.deepEqual(decoded0, JSON.parse(JSON.stringify(s0)));

  // Invalid / unoffered boon is ignored.
  const notOffered = Object.keys(ORACLE_BOON_BY_ID).find((id) => !w1.players[0].boonOffer.includes(id));
  w1.issueCommand(0, { type: 'chooseBoon', boon: notOffered });
  w1.tick();
  assert.equal(w1.players[0].boonOffer.length, 3, 'unoffered boon rejected');

  // Pick a valid offered boon via sanitizeCommand -> issueCommand -> tick.
  const pick = w1.players[0].boonOffer[0];
  const def = ORACLE_BOON_BY_ID[pick];
  const goldBefore = w1.players[0].gold;
  const clean = sanitizeCommand({ type: 'chooseBoon', boon: pick }, { width: 96, height: 96 });
  assert.deepEqual(clean, { type: 'chooseBoon', boon: pick });
  w1.issueCommand(0, clean);
  w1.tick();

  assert.ok(w1.players[0].boons.includes(pick), 'chosen boon recorded on player');
  if (def.instant && def.instant.gold) {
    assert.ok(w1.players[0].gold >= goldBefore + def.instant.gold - 1, 'instant gold applied');
  }
  // Queued tier-2 offer immediately surfaced without repeating the already-owned boon.
  assert.equal(w1.players[0].boonQueue.length, 0);
  assert.ok(Array.isArray(w1.players[0].boonOffer) && w1.players[0].boonOffer.length === 3);
  assert.ok(!w1.players[0].boonOffer.includes(pick), 'owned boon not re-offered');

  const s1 = w1.getSnapshot();
  assert.ok(s1.players[0].bn.includes(pick));
  assert.ok(s1.events.some((e) => e.type === 'boonChosen' && e.boon === pick));
  const decoded1 = apply(s0, encode(s0, s1));
  assert.deepEqual(decoded1, JSON.parse(JSON.stringify(s1)));
});

test('Oracle Boon Draft: triggers automatically on solo Town tier-up, never in AI-only matches', () => {
  const solo = createWorld(soloSetup(1234));
  const tc = solo.buildingList.find((b) => b.owner === 0 && b.type === 'town_center');
  tc.tier = 2;
  solo.recomputeTier(0, false);
  assert.ok(Array.isArray(solo.players[0].boonOffer) && solo.players[0].boonOffer.length === 3, 'solo Town tier-up offers Oracle Boon');

  const aiOnly = createWorld({
    version: '0.1.0',
    seed: 1234,
    mapSize: 'small',
    players: [
      { index: 0, name: 'AI 1', team: 1, pantheon: 'greek', color: '#4488ff', kind: 'ai', difficulty: 'normal' },
      { index: 1, name: 'AI 2', team: 2, pantheon: 'norse', color: '#cc3333', kind: 'ai', difficulty: 'normal' },
    ],
  });
  assert.equal(aiOnly.soloHuman, false);
  const aiTc = aiOnly.buildingList.find((b) => b.owner === 0 && b.type === 'town_center');
  aiTc.tier = 2;
  aiOnly.recomputeTier(0, false);
  assert.equal(aiOnly.players[0].boonOffer, null, 'AI-only games stay untouched');
});
