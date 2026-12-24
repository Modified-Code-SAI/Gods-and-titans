import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom } from './fake-dom.js';
import { activeRites, RitesView } from '../../src/ui/hud-rites.js';

function fakeVs(entities, myIndex = 0) {
  const map = new Map();
  for (const e of entities) map.set(e.id, e);
  return { myIndex, entities: map };
}

test('activeRites prioritizes Titan/Gate, Age-up, God summon, Tech research, and Manor while skipping routine soldiers and enemies', () => {
  const vs = fakeVs([
    { id: 1, k: 'b', o: 0, t: 'barracks', bp: 1, q: [{ u: 'warrior', p: 0.5 }] },
    { id: 2, k: 'b', o: 0, t: 'barracks', bp: 1, q: [{ u: 'barracks_bronze_weapons', p: 0.42 }] },
    { id: 3, k: 'b', o: 0, t: 'temple', bp: 1, q: [{ u: 'greek_zeus', p: 0.65 }] },
    { id: 4, k: 'b', o: 0, t: 'town_center', bp: 1, tr: 1, q: [{ u: 'tier_up', p: 0.3 }] },
    { id: 5, k: 'b', o: 0, t: 'titan_gate', bp: 0.55, st: 'build' },
    { id: 6, k: 'b', o: 0, t: 'house', bp: 1, q: [{ u: 'manor', p: 0.8 }] },
    { id: 7, k: 'b', o: 1, t: 'town_center', bp: 1, tr: 1, q: [{ u: 'tier_up', p: 0.9 }] }, // enemy ignored
  ]);
  const list = activeRites(vs);
  assert.deepEqual(list.map((r) => r.kind), ['titan', 'age', 'god', 'tech', 'manor']);
  assert.equal(list[0].label, 'Titan Gate');
  assert.equal(list[0].pctText, '55%');
  assert.equal(list[1].label, 'Town Age');
  assert.equal(list[2].label, 'Zeus');
  assert.equal(list[3].label, 'Bronze Weapons');
  assert.equal(list[4].label, 'Manor');
});

test('RitesView hides when idle, updates progress fills, and focuses the clicked building', () => {
  installFakeDom();
  const entities = [{ id: 10, k: 'b', o: 0, t: 'town_center', bp: 1, tr: 1, q: [{ u: 'tier_up', p: 0.25 }] }];
  const vs = fakeVs(entities);
  const focused = [];
  const view = new RitesView(vs, (id) => focused.push(id));
  view.update(1000, true);
  assert.equal(view.root.hidden, false);
  const btn = view.root.find('hud-rite');
  assert.ok(btn);
  assert.equal(btn.find('hud-rite-pct').textContent, '25%');
  btn.click();
  assert.deepEqual(focused, [10]);

  entities[0].q[0].p = 0.72;
  view.update(1500, true);
  assert.equal(btn.find('hud-rite-pct').textContent, '72%');

  entities[0].q = [];
  view.update(2000, true);
  assert.equal(view.root.hidden, true);
});
