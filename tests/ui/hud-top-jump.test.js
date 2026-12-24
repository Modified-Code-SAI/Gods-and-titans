import { test } from 'node:test';
import assert from 'node:assert/strict';
import { orderedSites, knownRelicTargets } from '../../src/ui/hud-sites.js';

test('orderedSites prioritizes contested/capturing sites before neutral/enemy and own sites', () => {
  const vs = {
    myTeam: 1,
    players: [{ i: 0, team: 1 }, { i: 1, team: 2 }],
    sites: [
      { x: 10, y: 10, o: 0, p: 0, cn: false }, // own
      { x: 20, y: 20, o: -1, p: 0, cn: false }, // neutral
      { x: 30, y: 30, o: 0, p: 0.4, cn: true }, // contested
      { x: 40, y: 40, o: 1, p: 0.2, cn: false }, // capturing
    ],
  };
  const out = orderedSites(vs);
  assert.deepEqual(out.map((s) => s.x), [30, 40, 20, 10]);
});

test('knownRelicTargets strictly respects fog of war and orders free relics before carried, guarded, and housed', () => {
  const entities = new Map([
    [5, { id: 5, x: 15, y: 15, visible: true }],
    [6, { id: 6, x: 60, y: 60, visible: false }],
    [9, { id: 9, x: 25, y: 25, visible: true }],
  ]);
  const vs = {
    entities,
    relicKnown: (r) => r.known === true,
    isEntityVisible: (e) => !!e.visible,
    relics: [
      { i: 0, s: 'k', x: 50, y: 50, known: false }, // unexplored -> MUST be omitted
      { i: 1, s: 'h', b: 9 }, // housed in visible temple
      { i: 2, s: 'k', x: 40, y: 40, known: true }, // known guarded
      { i: 3, s: 'c', c: 5 }, // carried by visible unit
      { i: 4, s: 'c', c: 6 }, // carried by fogged enemy -> MUST be omitted
      { i: 5, s: 'g', x: 32, y: 32, known: true }, // free unclaimed ground relic -> highest priority!
    ],
  };
  const out = knownRelicTargets(vs);
  assert.deepEqual(out.map((r) => r.i), [5, 3, 2, 1], 'unexplored and fogged relics excluded; priority free -> carried -> guarded -> housed');
});
