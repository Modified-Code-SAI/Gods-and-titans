// Regression tests for core simulation, data, and game-mode fixes from the game-wide audit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SURVIVAL_FIRST_WAVE } from '../../src/config.js';
import { getUnitType } from '../../src/data/index.js';
import { validateUnit } from '../../src/data/schema.js';
import { addStatus } from '../../src/sim/status.js';
import { dealDamage } from '../../src/sim/combat.js';
import { generateMap, mapOptions, validateMap } from '../../src/sim/mapgen.js';
import { World } from '../../src/sim/world.js';
import { packMatch, unpackMatch } from '../../src/game/save-game.js';
import { makeWorld, makeSetup, run, place, spawn, clearUnits } from './helpers.js';

test('invuln blocks harmful status effects (stun, slow, debuff, dot) alongside damage', () => {
  const w = makeWorld({ map: { width: 48, height: 48 } });
  clearUnits(w, 0);
  clearUnits(w, 1);
  const a = spawn(w, 0, 'warrior', 10, 10);
  const b = spawn(w, 1, 'warrior', 12, 10);
  addStatus(a, { type: 'invuln', key: 'test_inv', rem: 5 });
  addStatus(a, { type: 'stun', key: 'test_stun', rem: 3 });
  addStatus(a, { type: 'slow', key: 'test_slow', pct: 0.4, rem: 3 });
  addStatus(a, { type: 'buff', key: 'test_debuff', stat: 'armor', amount: -3, rem: 3 });
  addStatus(a, { type: 'dot', key: 'test_dot', dps: 20, rem: 3, src: b.id });
  assert.equal(a.statuses.some((s) => s.type === 'stun' || s.type === 'slow' || s.type === 'dot' || (s.type === 'buff' && s.amount < 0)), false);
  const hpBefore = a.hp;
  dealDamage(w, b, a, 50, 'magic');
  assert.equal(a.hp, hpBefore, 'invuln blocks damage');
  // Helpful buffs are still allowed while invulnerable.
  addStatus(a, { type: 'buff', key: 'test_buff', stat: 'damage', amount: 5, rem: 3 });
  assert.equal(a.statuses.some((s) => s.type === 'buff' && s.amount > 0), true);
});

test('dash save/load round-trip preserves hit set without re-hitting struck units', () => {
  const setup = makeSetup(2, { seed: 41 });
  const map = generateMap(mapOptions(setup));
  const w = new World(setup, map);
  clearUnits(w, 0);
  clearUnits(w, 1);
  const tc = w.buildingList.find((b) => b.owner === 0 && b.type === 'town_center');
  const caster = spawn(w, 0, 'warrior', tc.tx + 2, tc.ty - 2);
  const foe = spawn(w, 1, 'warrior', tc.tx + 3, tc.ty - 2);
  caster.dash = { tx: tc.tx + 6, ty: tc.ty - 2, speed: 20, amount: 30, width: 2, element: 'physical', owner: 0, hit: new Set([foe.id]) };
  const packed = packMatch(w, new Map());
  const { world: restored } = unpackMatch(packed);
  const rCaster = restored.entities.get(caster.id);
  const rFoe = restored.entities.get(foe.id);
  assert.ok(rCaster.dash && rCaster.dash.hit instanceof Set);
  assert.equal(rCaster.dash.hit.has(rFoe.id), true);
  const hpBefore = rFoe.hp;
  restored.tick();
  restored.tick();
  assert.equal(rFoe.hp, hpBefore, 'already-hit foe is not damaged again during dash after reload');
});

test('Town Center rally onto own Shrine sends newly trained Worshipper straight to pray', () => {
  const w = makeWorld({ map: { width: 48, height: 48 } });
  const tc = w.buildingList.find((b) => b.owner === 0 && b.type === 'town_center');
  const shrine = place(w, 0, 'shrine', tc.tx + 6, tc.ty, true);
  w.players[0].gold = 500;
  w.players[0].wood = 500;
  w.issueCommand(0, { type: 'rally', building: tc.id, x: shrine.x, y: shrine.y, target: shrine.id });
  const beforeIds = new Set(w.unitList.map((u) => u.id));
  w.issueCommand(0, { type: 'train', building: tc.id, unit: 'worshipper' });
  run(w, 25);
  const trained = w.unitList.find((u) => u.owner === 0 && u.type === 'worshipper' && !beforeIds.has(u.id));
  assert.ok(trained, 'worshipper trained');
  assert.equal(trained.order && trained.order.type, 'pray', 'worshipper rallied onto shrine prays');
  assert.equal(trained.order.building, shrine.id);
});

test('Loki evasion and Hanuman regen passives are wired and schema rejects malformed passive keys', () => {
  const loki = getUnitType('norse_loki');
  const hanuman = getUnitType('hindu_hanuman');
  assert.ok(loki.passives.some((p) => p.type === 'evasion' && p.pct > 0), 'Loki uses evasion.pct');
  assert.ok(hanuman.passives.some((p) => p.type === 'regen' && p.hps > 0), 'Hanuman uses regen.hps');

  const errors = [];
  const badUnit = structuredClone(loki);
  badUnit.passives = [{ type: 'evasion', chance: 0.25 }];
  validateUnit(badUnit, errors, new Set([badUnit.id]));
  assert.ok(errors.some((e) => e.includes('evasion') && e.includes('pct')), 'schema rejects evasion without pct');

  const regenErrors = [];
  const badRegen = structuredClone(hanuman);
  badRegen.passives = [{ type: 'regen', amount: 8 }];
  validateUnit(badRegen, regenErrors, new Set([badRegen.id]));
  assert.ok(regenErrors.some((e) => e.includes('regen') && e.includes('hps')), 'schema rejects regen without hps');
});

test('fractional repair never drives player resources negative', () => {
  const w = makeWorld({ map: { width: 48, height: 48 } });
  const tc = w.buildingList.find((b) => b.owner === 0 && b.type === 'town_center');
  const house = place(w, 0, 'house', tc.tx + 6, tc.ty, true);
  house.hp = Math.floor(house.maxHp * 0.4);
  const worker = w.unitList.find((u) => u.owner === 0 && u.type === 'worshipper');
  w.players[0].gold = 1;
  w.players[0].wood = 1;
  w.issueCommand(0, { type: 'repair', units: [worker.id], target: house.id });
  run(w, 8);
  assert.ok(w.players[0].gold >= 0, 'gold never negative during repair');
  assert.ok(w.players[0].wood >= 0, 'wood never negative during repair');
});

test('validateMap succeeds on Decade of Peace maps with scaled gold mines', () => {
  const map = generateMap({ seed: 17, mapSize: 'small', playerCount: 2, landscape: 'classic', peaceMinutes: 30 });
  const errs = validateMap(map);
  assert.deepEqual(errs, [], 'peace map passes validateMap');
});

test('Trial of the Titans on islands landscape spawns raiders on passable tiles', () => {
  const setup = makeSetup(1, { seed: 7, survival: true });
  setup.landscape = 'islands';
  const map = generateMap(mapOptions(setup));
  const w = new World(setup, map);
  assert.ok(w.survival, 'survival state created');
  // Fast-forward world clock to first wave spawn time.
  w.time = SURVIVAL_FIRST_WAVE;
  run(w, 0.5);
  const raiders = w.survival.monsters.filter((u) => !u.dead);
  assert.ok(raiders.length > 0, 'wave spawned');
  for (const r of raiders) {
    if (r.air) continue;
    assert.equal(w.map.isPassable(Math.floor(r.x), Math.floor(r.y)), true, `raider ${r.type} landed on passable tile`);
  }
});
