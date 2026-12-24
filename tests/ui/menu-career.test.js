// The Career screen's body (src/ui/menu-career.js): the profile numbers, every pantheon, the last
// games, and the gallery with the unlocked, locked, new and in-progress achievements. Fake DOM.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom, FakeElement } from './fake-dom.js';
import { sanitizeCareer } from '../../src/game/career.js';
import { ACHIEVEMENTS } from '../../src/data/achievements.js';

before(() => {
  installFakeDom();
  if (typeof globalThis.Node === 'undefined') globalThis.Node = FakeElement; // menu-dom's h() checks instanceof Node
});

test('the career screen lists the profile, the pantheons, the last games and every achievement', async () => {
  const { renderCareerContent, formatPlayTime } = await import('../../src/ui/menu-career.js');
  const c = sanitizeCareer({
    games: 5, wins: 3, losses: 2, seconds: 3725, kills: 140,
    pantheons: { norse: { games: 4, wins: 3 }, greek: { games: 1, wins: 0 } },
    best: { kills: 60 },
    unlocked: { first_victory: 1, win_norse: 2 },
    history: [{ r: 'victory', p: 'norse', t: 900 }, { r: 'defeat', p: 'greek', t: 400 }],
  });
  const root = document.createElement('div');
  for (const n of renderCareerContent(c, new Set(['win_norse']))) root.appendChild(n);
  const text = root.textContent;
  assert.match(text, /60%/);
  assert.match(text, /Norse/);
  assert.match(text, /1 h 2 min/);
  assert.match(text, new RegExp(`2 / ${ACHIEVEMENTS.length}`));
  for (const a of ACHIEVEMENTS) assert.ok(text.includes(a.name), a.name);
  assert.match(text, /New/);
  assert.match(text, /3 \/ 10/, 'Warlord shows its progress');
  assert.equal(formatPlayTime(125), '2 min');
});

test('the renown banner names the title, the renown and the next title', async () => {
  const { renownBanner } = await import('../../src/ui/menu-career.js');
  const c = sanitizeCareer({ games: 5, wins: 3, kills: 140, pantheons: { norse: { games: 4, wins: 3 } }, unlocked: { first_victory: 1 } });
  const b = renownBanner(c);
  // 5 games, 3 wins, 1 achievement, 140 slain: 25 + 60 + 25 + 2 = 112, a Warrior on the way to Captain
  assert.equal(b.find('mw-renown-title').textContent, 'Warrior');
  assert.match(b.find('mw-renown-line').textContent, /112 renown · 88 more to Captain/);
  assert.equal(b.find('mw-renown-level').textContent, '2');
  assert.equal(b.find('mw-renown-bar').getAttribute('aria-valuenow'), String(Math.round(((112 - 60) / 140) * 100)));
});

test('career achievement filter pills filter unlocked, in-progress, and locked cards cleanly', async () => {
  const { renderCareerContent, achievementCounts } = await import('../../src/ui/menu-career.js');
  const c = sanitizeCareer({
    games: 5, wins: 3, losses: 2, kills: 140,
    pantheons: { norse: { games: 4, wins: 3 } },
    unlocked: { first_victory: 1, win_norse: 2 },
  });
  const counts = achievementCounts(c);
  assert.equal(counts.total, ACHIEVEMENTS.length);
  assert.equal(counts.unlocked, 2);
  assert.equal(counts.locked, ACHIEVEMENTS.length - 2);
  assert.ok(counts.inProgress >= 1);

  const root = document.createElement('div');
  for (const n of renderCareerContent(c)) root.appendChild(n);
  const filters = root.findAll('mw-ach-filter');
  assert.equal(filters.length, 4);
  const cards = root.findAll('mw-ach');
  const unlockedBtn = filters.find((b) => b.getAttribute('data-filter') === 'unlocked');
  unlockedBtn.click();
  assert.equal(cards.filter((el) => !el.hidden).length, 2);
  const progressBtn = filters.find((b) => b.getAttribute('data-filter') === 'progress');
  progressBtn.click();
  assert.equal(cards.filter((el) => !el.hidden).length, counts.inProgress);
  const allBtn = filters.find((b) => b.getAttribute('data-filter') === 'all');
  allBtn.click();
  assert.equal(cards.filter((el) => !el.hidden).length, ACHIEVEMENTS.length);
});

test('career pantheon mastery cards render 5 perk pips and invoke onInspectPantheon when clicked', async () => {
  const { renderCareerContent } = await import('../../src/ui/menu-career.js');
  const c = sanitizeCareer({ games: 3, wins: 2, pantheons: { greek: { games: 3, wins: 2 } } });
  const inspected = [];
  const root = document.createElement('div');
  for (const n of renderCareerContent(c, new Set(), null, { onInspectPantheon: (id) => inspected.push(id) })) root.appendChild(n);
  const pans = root.findAll('mw-car-pan');
  assert.equal(pans.length, 10);
  const pips = pans[0].findAll('mw-car-perk-pip');
  assert.equal(pips.length, 5, 'each pantheon card displays 5 mastery perk diamond pips');
  pans[0].click();
  assert.equal(inspected.length, 1, 'clicking a career pantheon card opens its codex inspection');
});
