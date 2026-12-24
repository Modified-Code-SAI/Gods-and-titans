import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom } from './fake-dom.js';
import { arrivalSpec, ageSpec, powerSpec, ArrivalCard } from '../../src/ui/hud-arrival.js';
import { PANTHEON_LIST, UNITS, POWERS } from '../../src/data/index.js';

before(() => installFakeDom());

const gods = Object.values(UNITS).filter((u) => u.class === 'god');
const titans = Object.values(UNITS).filter((u) => u.class === 'titan');

test('every god and every Titan has an arrival card with a name, a title, an icon and its powers', () => {
  assert.ok(gods.length && titans.length);
  for (const u of [...gods, ...titans]) {
    const s = arrivalSpec(u);
    assert.ok(s, u.id);
    assert.equal(s.kind, u.class === 'titan' ? 'titan' : 'god');
    assert.ok(s.name && s.title && s.icon && s.pantheon, u.id);
    assert.ok(s.powers.length >= 1 && s.powers.length <= 4, u.id);
    assert.ok(s.powers.every((p) => p.name && p.icon), u.id);
  }
});

test('no card for soldiers, workers or nothing', () => {
  const soldier = Object.values(UNITS).find((u) => u.class !== 'god' && u.class !== 'titan');
  assert.equal(arrivalSpec(soldier), null);
  assert.equal(arrivalSpec(null), null);
});

test('the card shows the god and hides again', () => {
  const card = new ArrivalCard();
  assert.equal(card.show(gods[0]), true);
  assert.equal(card.el.hidden, false);
  assert.ok(card.el.className.includes('is-god'));
  assert.equal(card.el.find('hud-arrival-name').textContent, gods[0].name);
  assert.equal(card.show(titans[0]), true);
  assert.ok(card.el.className.includes('is-titan'));
  assert.equal(card.el.findAll('hud-arrival-name').length, 1, 'a second arrival replaces the first');
  card.cleanup();
});

test('growing into a Town or a City shows what the new age opens, for every pantheon', () => {
  for (const p of PANTHEON_LIST) {
    const town = ageSpec(2, p.id);
    assert.equal(town.kind, 'age');
    assert.equal(town.name, 'A Town');
    assert.match(town.kicker, /Village/);
    assert.ok(town.powers.length >= 2 && town.powers.length <= 5, p.id);
    const city = ageSpec(3, p.id);
    assert.equal(city.name, 'A City');
    assert.ok(city.powers.some((x) => x.name === Object.values(UNITS).find((u) => u.class === 'titan' && u.pantheon === p.id).name), `${p.id}: the City opens the Titan`);
    const others = Object.values(UNITS).filter((u) => u.pantheon && u.pantheon !== p.id).map((u) => u.name);
    assert.ok(!city.powers.some((x) => others.includes(x.name) && !Object.values(UNITS).some((u) => u.pantheon === p.id && u.name === x.name)), `${p.id}: nothing of another pantheon`);
  }
  assert.equal(ageSpec(1, 'greek'), null);
  assert.equal(ageSpec(undefined, 'greek'), null);
});

test('the age card says Now open over the list', () => {
  const card = new ArrivalCard();
  card.showSpec(ageSpec(2, 'greek'));
  assert.ok(card.el.className.includes('is-age'));
  assert.ok(card.el.find('hud-arrival-opens'));
  card.cleanup();
});

test("an enemy's Titan and a wave's boss get the red card, with the powers to watch for", () => {
  const foe = arrivalSpec(titans[0], { foe: 'Ishtar' });
  assert.equal(foe.kind, 'foe');
  assert.equal(foe.kicker, "Ishtar's Titan has risen");
  assert.ok(foe.powers.length);
  const monster = Object.values(UNITS).find((u) => u.class === 'creature');
  const boss = arrivalSpec(monster, { wave: 7 });
  assert.equal(boss.kind, 'foe');
  assert.match(boss.kicker, /^Wave 7/);
  assert.equal(boss.name, monster.name);
  assert.equal(arrivalSpec(monster, { wave: 9, count: 7 }).kicker, 'Wave 9 · It leads 6 monsters');
  assert.equal(arrivalSpec(monster), null, 'a monster outside a wave gets no card');
});

test('powerSpec formats Town Strikes, City Cataclysms, and enemy cataclysms across all 30 God Powers', () => {
  const allPowers = Object.values(POWERS);
  assert.ok(allPowers.length >= 30);
  for (const pw of allPowers) {
    const own = powerSpec(pw);
    assert.ok(own && own.name === pw.name && own.pantheon && own.icon, pw.id);
    assert.equal(own.kind, pw.tier >= 3 ? 'titan' : 'god');
    const enemy = powerSpec(pw, { foe: 'Loki' });
    assert.equal(enemy.kind, 'foe');
    assert.match(enemy.kicker, /^Loki unleashes/);
  }
  assert.equal(powerSpec(null), null);
});
