// Regression tests for balance, combat, economy, campaign, daily, and AI bug fixes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PANTHEONS, POWERS, UNITS } from '../../src/data/index.js';
import { CANCEL_BUILD_REFUND } from '../../src/config.js';
import { KARMA_MAX_RATE, accrueBlessedFaith } from '../../src/sim/spoils.js';
import { campaignSetup } from '../../src/sim/campaign.js';
import { MISSIONS } from '../../src/data/campaign.js';
import { TWISTS } from '../../src/data/twists.js';
import { dailyChallenge, dailyLobbyState } from '../../src/game/daily.js';
import { finalScore } from '../../src/data/score.js';
import { generateMap } from '../../src/sim/mapgen.js';
import { makeWorld, run, runUntil, place, spawn, clearUnits } from './helpers.js';

test('onHitDot stacks up to 3 distinct attackers on the same target', () => {
  const w = makeWorld({ pantheons: ['west_african', 'greek'] });
  clearUnits(w, 0);
  clearUnits(w, 1);
  const target = spawn(w, 1, 'warrior', 24, 24);
  target.hp = target.maxHp = 5000;
  const hunters = [0, 1, 2, 3].map((i) => spawn(w, 0, 'west_african_dart_hunter', 20, 22 + i * 1.2));
  w.issueCommand(0, { type: 'attack', units: hunters.map((u) => u.id), target: target.id });
  run(w, 2.5);
  const dots = target.statuses.filter((e) => e.type === 'dot' && String(e.key).startsWith('hit:west_african_dart_hunter:'));
  assert.equal(dots.length, 3, 'capped at 3 independent Dart Hunter poison stacks');
});

test('ranged units deal +25% bonus damage to air units compared to identical ground armor', () => {
  const w = makeWorld();
  clearUnits(w, 0);
  clearUnits(w, 1);
  const a1 = spawn(w, 0, 'archer', 20, 20);
  const a2 = spawn(w, 0, 'archer', 20, 32);
  const airTarget = spawn(w, 1, 'greek_pegasus', 24, 20);
  const groundTarget = spawn(w, 1, 'warrior', 24, 32);
  airTarget.armor = groundTarget.armor = 2;
  airTarget.hp = airTarget.maxHp = 1000;
  groundTarget.hp = groundTarget.maxHp = 1000;
  w.issueCommand(0, { type: 'attack', units: [a1.id], target: airTarget.id });
  w.issueCommand(0, { type: 'attack', units: [a2.id], target: groundTarget.id });
  run(w, 2.0);
  const airDmg = 1000 - airTarget.hp;
  const groundDmg = 1000 - groundTarget.hp;
  assert.ok(airDmg > groundDmg * 1.18, `expected +25% anti-air damage (air=${airDmg}, ground=${groundDmg})`);
});

test('Hindu Karma faith trickle is capped at KARMA_MAX_RATE and scales by player handicap', () => {
  const w = makeWorld({ pantheons: ['hindu', 'greek'] });
  const wHalf = makeWorld({ pantheons: ['hindu', 'greek'] });
  wHalf.players[0].handicap = 0.5;
  for (const world of [w, wHalf]) {
    clearUnits(world, 0);
    world.players[0].faith = 0;
    for (let i = 0; i < 40; i++) {
      const u = spawn(world, 0, 'worshipper', 10 + (i % 10), 14 + Math.floor(i / 10));
      u.state = 'gather';
    }
    for (let t = 0; t < 200; t++) accrueBlessedFaith(world); // 10 game seconds
  }
  assert.ok(Math.abs(w.players[0].faith - KARMA_MAX_RATE * 10) < 0.05, `full handicap faith ${w.players[0].faith} capped at ${KARMA_MAX_RATE * 10}`);
  assert.ok(Math.abs(wHalf.players[0].faith - w.players[0].faith * 0.5) < 0.05, `half handicap gets half Karma (${wHalf.players[0].faith} vs ${w.players[0].faith})`);
});

test('destroying a building refunds 100% of waiting queue items and 75% of the active item', () => {
  const w = makeWorld();
  const bar = place(w, 0, 'barracks', 18, 18);
  w.players[0].gold = 1000;
  w.players[0].wood = 1000;
  const cost = UNITS.warrior.cost;
  w.issueCommand(0, { type: 'train', building: bar.id, unit: 'warrior' });
  w.issueCommand(0, { type: 'train', building: bar.id, unit: 'warrior' });
  w.tick();
  assert.equal(bar.queue.length, 2);
  const afterQueueGold = w.players[0].gold;
  const afterQueueWood = w.players[0].wood;
  w.killEntity(bar, null);
  w.tick();
  const expectedGold = afterQueueGold + cost.gold + Math.round(cost.gold * CANCEL_BUILD_REFUND);
  const expectedWood = afterQueueWood + cost.wood + Math.round(cost.wood * CANCEL_BUILD_REFUND);
  assert.equal(w.players[0].gold, expectedGold);
  assert.equal(w.players[0].wood, expectedWood);
});

test('a gatherer stuck returning cargo with no drop-off clears its order instead of stalling forever', () => {
  const w = makeWorld();
  clearUnits(w, 0);
  const tc = w.buildingsOf(0).find((b) => b.type === 'town_center');
  place(w, 0, 'barracks', 18, 18);
  w.killEntity(tc, null);
  w.tick();
  const u = spawn(w, 0, 'worshipper', 24, 24);
  u.carry = 'g';
  u.carryAmount = 10;
  u.order = { type: 'gather', mine: 99999, phase: 'return' };
  run(w, 6);
  assert.equal(u.order, null, 'unreachable return gatherer is released to idle');
});

test('Decade of Peace doubles gold mines at 30m and protects rival Sacred Sites during peace', () => {
  const normal = generateMap({ seed: 42, mapSize: 'small', playerCount: 2, peaceMinutes: 0 });
  const peace30 = generateMap({ seed: 42, mapSize: 'small', playerCount: 2, peaceMinutes: 30 });
  assert.equal(peace30.mines[0].amount, normal.mines[0].amount * 2, '30m peace doubles gold mine capacity');

  const w = makeWorld({ peaceMinutes: 30 });
  clearUnits(w, 0);
  clearUnits(w, 1);
  const site = { x: 24, y: 24, owner: 1, prog: 0, by: -1 };
  w.sites = [site];
  spawn(w, 0, 'worshipper', site.x + 1, site.y);
  run(w, 5);
  assert.equal(site.owner, 1, 'rival-held Sacred Site stays owned during peace');
  assert.equal(site.prog, 0, 'rival worshipper cannot neutralize a held site during peace');
});

test('rallying Worshippers to an own Shrine prays automatically, and combat units rallied to ground attack-move', () => {
  const w = makeWorld();
  const tc = w.buildingsOf(0).find((b) => b.type === 'town_center');
  const shrine = place(w, 0, 'shrine', 16, 12);
  w.players[0].gold = 1000;
  w.players[0].wood = 1000;
  w.issueCommand(0, { type: 'rally', building: tc.id, x: shrine.x, y: shrine.y, target: shrine.id });
  w.issueCommand(0, { type: 'train', building: tc.id, unit: 'worshipper' });
  const beforeCount = w.unitsOf(0).length;
  assert.ok(runUntil(w, () => w.unitsOf(0).length > beforeCount, 30) > 0);
  const newest = w.unitsOf(0).at(-1);
  assert.equal(newest.order?.type, 'pray', 'worshipper rallied to own shrine starts praying');

  const bar = place(w, 0, 'barracks', 18, 18);
  w.issueCommand(0, { type: 'rally', building: bar.id, x: 30, y: 30 });
  w.issueCommand(0, { type: 'train', building: bar.id, unit: 'warrior' });
  const beforeWar = w.unitsOf(0).filter((u) => u.type === 'warrior').length;
  assert.ok(runUntil(w, () => w.unitsOf(0).filter((u) => u.type === 'warrior').length > beforeWar, 30) > 0);
  const war = w.unitsOf(0).filter((u) => u.type === 'warrior').at(-1);
  assert.equal(war.order?.type, 'attackMove', 'combat unit rallied to ground attack-moves');
});

test('campaign missions use thematic landscapes and scale enemy difficulty for story/hard', () => {
  const landscapes = new Set(MISSIONS.map((m) => campaignSetup(m.id).landscape || 'classic'));
  assert.ok(landscapes.size >= 4, `expected diverse campaign landscapes, got ${[...landscapes].join(', ')}`);
  const m = MISSIONS[1];
  const story = campaignSetup(m.id, { difficulty: 'story' });
  const normal = campaignSetup(m.id, { difficulty: 'normal' });
  const hard = campaignSetup(m.id, { difficulty: 'hard' });
  const diffRank = { tutorial: -1, easy: 0, normal: 1, hard: 2, brutal: 3 };
  const sDiff = story.players.find((p) => p.team !== 1).difficulty;
  const nDiff = normal.players.find((p) => p.team !== 1).difficulty;
  const hDiff = hard.players.find((p) => p.team !== 1).difficulty;
  assert.ok(diffRank[sDiff] <= diffRank[nDiff], `story (${sDiff}) <= normal (${nDiff})`);
  assert.ok(diffRank[hDiff] >= diffRank[nDiff], `hard (${hDiff}) >= normal (${nDiff})`);
  assert.ok(diffRank[hDiff] > diffRank[sDiff], `hard (${hDiff}) > story (${sDiff})`);
});

test('daily challenge includes undaunted twist, rotating landscape, and victory/speed finalScore', () => {
  assert.ok(TWISTS.some((t) => t.id === 'undaunted'), '10th daily twist undaunted exists');
  const seenLandscapes = new Set();
  for (let d = 1; d <= 20; d++) {
    const ch = dailyChallenge(`2026-06-${String(d).padStart(2, '0')}`);
    seenLandscapes.add(ch.landscape);
  }
  assert.ok(seenLandscapes.size >= 3, 'daily challenge rotates landscapes');
  const lobby = dailyLobbyState(dailyChallenge('2026-06-15'));
  assert.ok(lobby.landscape);
  const mockPlayer = { stats: { gathered: 6000, faith: 1000, killValue: 2500 }, tier: 3, up: ['a'] };
  const winFast = finalScore(mockPlayer, true, 600);
  const winSlow = finalScore(mockPlayer, true, 2400);
  const loss = finalScore(mockPlayer, false, 600);
  assert.ok(winFast.total > winSlow.total, 'faster victory scores higher');
  assert.ok(winSlow.total > loss.total, 'winning scores higher than losing');
});

test('every god across all 10 pantheons has a passive and City Cataclysms have telegraph delay', () => {
  for (const [id, pan] of Object.entries(PANTHEONS)) {
    for (const g of pan.gods) {
      assert.ok(Array.isArray(g.passives) && g.passives.length >= 1 && g.passives[0].type, `${id}:${g.id} should have a passive`);
    }
  }
  for (const p of Object.values(POWERS).filter((pw) => pw.tier === 3)) {
    assert.ok(p.effects.some((e) => (e.delay || 0) >= 1.5), `cataclysm ${p.id} should have >=1.5s counterplay delay`);
  }
});

test('Islands level-1 camps avoid edge sea spits and camp ruins respect Sacred Site clearance', () => {
  for (let seed = 1; seed <= 25; seed++) {
    const m = generateMap({ seed, mapSize: 'medium', playerCount: 2, landscape: 'islands' });
    const W = m.width;
    for (const c of m.camps) {
      if (c.level !== 1) continue;
      const edgeDist = Math.min(c.x, c.y, W - c.x, W - c.y);
      assert.ok(edgeDist >= 11.5, `seed ${seed}: lvl-1 camp too close to map edge (${c.x}, ${c.y})`);
    }
    for (const s of m.sacred || []) {
      for (const d of m.decor || []) {
        assert.ok(Math.hypot(d.x - s.x, d.y - s.y) >= 3.0, `seed ${seed}: decor ${d.kind} encroached on sacred site (${s.x}, ${s.y})`);
      }
    }
  }
});

