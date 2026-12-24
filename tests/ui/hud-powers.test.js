import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom } from './fake-dom.js';
import { PowerBar, powerCardModel, powerState } from '../../src/ui/hud-powers.js';
import { powersFor } from '../../src/data/powers.js';

test('powerCardModel formats tier, scope, running boon, armed, and locked states cleanly', () => {
  const powers = powersFor('greek');
  const [p1, p2, p3] = powers;
  const vs = { me: { pantheon: 'greek', tier: 2, gp: 0, gb: [['gather', 0.4, 18]] } };

  const m1 = powerCardModel(p1, powerState(vs, p1, 0), 18, false);
  assert.equal(m1.tierLabel, 'I · Village');
  assert.match(m1.runningText, /18s left/);
  assert.equal(m1.statusKind, 'ready');

  const m2 = powerCardModel(p2, powerState(vs, p2, 1), 0, true);
  assert.equal(m2.tierLabel, 'II · Town');
  assert.equal(m2.statusKind, 'armed');
  assert.match(m2.statusText, /Esc cancels/);

  const m3 = powerCardModel(p3, powerState(vs, p3, 2), 0, false);
  assert.equal(m3.tierLabel, 'III · City');
  assert.equal(m3.statusKind, 'locked');
  assert.match(m3.statusText, /Requires City/);
});

test('PowerBar opens carved hover card on mouseenter and closes on mouseleave', () => {
  installFakeDom();
  const picked = [];
  const bar = new PowerBar({ onPick: (id) => picked.push(id) });
  const vs = { me: { pantheon: 'greek', tier: 3, gp: 0, gb: [] } };
  bar.update(vs, null);
  assert.equal(bar.tip.hidden, true);
  const btns = bar.root.findAll('hud-powerbtn');
  assert.equal(btns.length, 3);

  btns[2].fire('mouseenter');
  assert.equal(bar.tip.hidden, false);
  assert.match(bar.tip.textContent, /III · City/);
  assert.match(bar.tip.textContent, /Once per game/);
  assert.doesNotMatch(bar.tip.textContent, /\bnull\b/);
  assert.equal(btns[2].getAttribute('title'), null, 'uses carved hover card instead of duplicate native title tip');

  btns[2].fire('mouseleave');
  assert.equal(bar.tip.hidden, true);
});

test('PowerBar triggers is-unlocked-pop on age-up tier unlock and marks active blessings is-running', () => {
  installFakeDom();
  const bar = new PowerBar({ onPick: () => {} });
  const vs = { me: { pantheon: 'greek', tier: 1, gp: 0, gb: [] } };
  bar.update(vs, null);
  const btns = bar.root.findAll('hud-powerbtn');
  assert.equal(btns[1].classList.contains('is-locked'), true);
  assert.equal(btns[1].classList.contains('is-unlocked-pop'), false);

  // Age up to Town (tier 2) + cast Village blessing (gp bit 0 set, active gather boon 22s left)
  vs.me = { pantheon: 'greek', tier: 2, gp: 1, gb: [['gather', 0.4, 22]] };
  bar.update(vs, null);
  assert.equal(btns[1].classList.contains('is-ready'), true);
  assert.equal(btns[1].classList.contains('is-unlocked-pop'), true, 'newly unlocked Tier II medallion fires golden burst');
  assert.equal(btns[0].classList.contains('is-running'), true, 'active Global Blessing medallion gets is-running emerald aura');

  // Blessing expires -> is-running clears cleanly
  vs.me = { pantheon: 'greek', tier: 2, gp: 1, gb: [] };
  bar.update(vs, null);
  assert.equal(btns[0].classList.contains('is-running'), false, 'expired blessing clears is-running');
  for (const tid of bar.popTimers) clearTimeout(tid);
});
