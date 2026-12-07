// Regression tests for Wave 2 AI fixes (Guardian wall stone cost, research, save/load determinism).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAI } from '../../src/ai/ai.js';
import { generateMap, mapOptions } from '../../src/sim/mapgen.js';
import { World } from '../../src/sim/world.js';
import { packMatch, unpackMatch } from '../../src/game/save-game.js';
import { makeSetup, place } from '../sim/helpers.js';

function realWorld(seed) {
  const setup = makeSetup(2, { seed });
  return new World(setup, generateMap(mapOptions(setup)));
}

test('Guardian wall upgrade checks wood and gold stone cost before issuing upgrade command', () => {
  const w = realWorld(11);
  const tc = w.buildingList.find((b) => b.owner === 1 && b.type === 'town_center');
  w.players[1].tier = 3;
  // Place a completed wooden wall segment for player 1.
  place(w, 1, 'wooden_wall', tc.tx - 2, tc.ty, true);
  // Give plenty of gold but zero wood — stone upgrade requires wood as well.
  w.players[1].gold = 5000;
  w.players[1].wood = 0;
  const ai = createAI(w, 1, 'hard', { style: 'guardian' });
  const cmds = [];
  const origIssue = w.issueCommand.bind(w);
  w.issueCommand = (p, cmd) => {
    if (p === 1 && cmd.type === 'upgradeWall') cmds.push(cmd);
    return origIssue(p, cmd);
  };
  for (let i = 0; i < 60; i++) {
    w.tick();
    ai.tick();
  }
  assert.equal(cmds.length, 0, 'Guardian does not spam upgradeWall without wood');
});

test('AI save/load preserves deterministic state including teamTarget', () => {
  const w = realWorld(23);
  const ai0 = createAI(w, 0, 'brutal');
  const ai1 = createAI(w, 1, 'brutal');
  for (let i = 0; i < 200; i++) {
    w.tick();
    ai0.tick();
    ai1.tick();
  }
  const packed = packMatch(w, new Map([[0, ai0], [1, ai1]]));
  const { world: w2, ais: ais2 } = unpackMatch(packed);
  for (let i = 0; i < 120; i++) {
    w.tick();
    ai0.tick();
    ai1.tick();
    w2.tick();
    for (const a of ais2.values()) a.tick();
  }
  assert.equal(w.tickCount, w2.tickCount);
  assert.equal(w.players[0].gold, w2.players[0].gold);
  assert.equal(w.players[1].gold, w2.players[1].gold);
  assert.equal(w.unitList.length, w2.unitList.length);
  assert.equal(w.buildingList.length, w2.buildingList.length);
});

test('Brutal AI researches building upgrades when resources allow', () => {
  const w = realWorld(31);
  const tc = w.buildingList.find((b) => b.owner === 0 && b.type === 'town_center');
  place(w, 0, 'storehouse', tc.tx - 2, tc.ty, true);
  w.tickCount = 320 * 20;
  w.time = 320;
  w.players[0].gold = 4000;
  w.players[0].wood = 4000;
  w.players[0].faith = 1000;
  w.players[0].tier = 2;
  w.players[0].upgrades.tc_iron_picks = true;
  const ai = createAI(w, 0, 'brutal');
  let researched = false;
  const origIssue = w.issueCommand.bind(w);
  w.issueCommand = (p, cmd) => {
    if (p === 0 && cmd.type === 'research') researched = true;
    return origIssue(p, cmd);
  };
  for (let i = 0; i < 120 && !researched; i++) {
    w.tick();
    ai.tick();
  }
  assert.equal(researched, true, 'Brutal AI issues research commands');
});
