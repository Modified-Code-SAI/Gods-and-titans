// The command card's tooltip (src/ui/hud-card.js): a train or summon button shows the unit's combat stats
// (command-card.js unitStats) between its cost and its description. Fake DOM.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom } from './fake-dom.js';
import { CardView, shortCosts } from '../../src/ui/hud-card.js';

before(installFakeDom);

test('the tooltip shows a unit\'s stats lines before its description; other buttons have none', () => {
  const tip = document.createElement('div');
  const view = new CardView(document.createElement('div'), tip, {});
  const train = { id: 'train:archer', icon: '🏹', keyLabel: 'A', state: 'ready', title: 'Train Archer', description: 'Ranged soldier.', cost: { gold: 120, wood: 30 }, stats: ['290 HP · 16 ranged damage, range 6 · 0 armor · speed 2.7', 'Hits flyers'] };
  view.card = [train, { id: 'rally', icon: '🚩', keyLabel: 'Y', state: 'ready', title: 'Set Rally Point', description: 'Where new units go.', stats: null }];
  view.hoverSlot = 0;
  view.renderTip();
  const stats = tip.find('ht-stats');
  assert.ok(stats);
  assert.deepEqual(stats.children.map((c) => c.textContent), train.stats);
  const kinds = tip.children.map((c) => c.className);
  assert.ok(kinds.indexOf('ht-stats') < kinds.indexOf('ht-desc'), 'the stats come before the description');
  view.hoverSlot = 1;
  view.renderTip();
  assert.equal(tip.find('ht-stats'), null);
});

test('the tooltip marks in red the parts of a cost the player cannot pay', () => {
  const me = { gold: 200, wood: 10, faith: 0, pop: 12, popCap: 12 };
  assert.deepEqual(shortCosts({ gold: 120, wood: 30, pop: 1 }, me), ['wood', 'pop']);
  assert.deepEqual(shortCosts({ gold: 120 }, me), []);
  assert.deepEqual(shortCosts({ gold: 999 }, null), [], 'no player, nothing marked');
  const tip = document.createElement('div');
  const view = new CardView(document.createElement('div'), tip, {});
  view.card = [{ id: 'train:archer', icon: '🏹', keyLabel: 'A', state: 'unaffordable', title: 'Train Archer', cost: { gold: 120, wood: 30 } }];
  view.me = me;
  view.hoverSlot = 0;
  view.renderTip();
  const parts = tip.find('ht-cost').children.map((c) => c.className);
  assert.deepEqual(parts, ['ht-res is-gold', 'ht-res is-wood is-short']);
  me.wood = 50;
  view.renderTip();
  assert.deepEqual(tip.find('ht-cost').children.map((c) => c.className), ['ht-res is-gold', 'ht-res is-wood'], 'redrawn once the wood is there');
});

test('touch: a finger held on a button shows its tooltip and does not press it; a tap presses it and leaves no tip', async () => {
  const { CARD_HOLD_MS } = await import('../../src/ui/hud-card.js');
  const tip = document.createElement('div');
  const grid = document.createElement('div');
  const pressed = [];
  const view = new CardView(grid, tip, { onActivate: (b) => pressed.push(b.id) });
  view.render([{ id: 'train:archer', icon: '🏹', keyLabel: 'A', state: 'ready', title: 'Train Archer', description: 'Ranged soldier.', cost: { gold: 120 } }]);
  const btn = view.slots[0].btn;
  // a hold
  btn.fire('pointerdown', { pointerType: 'touch' });
  await new Promise((r) => setTimeout(r, CARD_HOLD_MS + 30));
  assert.equal(view.hoverSlot, 0, 'the tip is up while the finger stays down');
  assert.equal(tip.hidden, false);
  btn.fire('pointerup', { pointerType: 'touch' });
  btn.fire('mouseenter');
  btn.fire('click');
  assert.deepEqual(pressed, [], 'the hold was not a press');
  assert.equal(view.hoverSlot, -1, 'and the tip went with the finger');
  // a tap
  btn.fire('pointerdown', { pointerType: 'touch' });
  btn.fire('pointerup', { pointerType: 'touch' });
  btn.fire('mouseenter');
  btn.fire('click');
  assert.deepEqual(pressed, ['train:archer']);
  assert.equal(view.hoverSlot, -1, 'the hover a tap emulates opens no tip');
  // a mouse still hovers
  btn.fire('pointerdown', { pointerType: 'mouse' });
  btn.fire('mouseenter');
  assert.equal(view.hoverSlot, 0);
});

test('a repeat toggle says how right-click repeats a unit, an ability toggle keeps the autocast line', async () => {
  const { toggleNote } = await import('../../src/ui/hud-card.js');
  assert.match(toggleNote({ toggle: { kind: 'repeat' }, autocast: false }), /Right-click to repeat/);
  assert.match(toggleNote({ toggle: { kind: 'repeat' }, autocast: true }), /Right-click to stop/);
  assert.match(toggleNote({ toggle: { kind: 'autocast' }, autocast: true }), /Casts automatically/);
});

test('boosted train or research time renders in emerald buffed style in the tooltip', () => {
  const tip = document.createElement('div');
  const view = new CardView(document.createElement('div'), tip, {});
  view.card = [{
    id: 'train:warrior', icon: '⚔️', keyLabel: 'W', state: 'ready', title: 'Train Warrior',
    cost: { gold: 100, wood: 0, pop: 2, time: 20 }, fastTime: 14.5,
  }];
  view.hoverSlot = 0;
  view.renderTip();
  const timeEl = tip.find('is-time');
  assert.ok(timeEl && timeEl.className.includes('is-buffed'), 'fastTime gets emerald buffed highlight');
  assert.match(timeEl.textContent, /15s/);
});

test('god/titan R ultimate buttons get is-ultimate class and clear it when slot empties', () => {
  const tip = document.createElement('div');
  const grid = document.createElement('div');
  const view = new CardView(grid, tip, {});
  const card = new Array(12).fill(null);
  card[11] = { id: 'ability:wrath', icon: '⚡', keyLabel: 'R', state: 'ready', title: 'Wrath of Olympus', ultimate: true };
  view.render(card);
  assert.ok(view.slots[11].btn.classList.contains('is-ultimate'), 'ready R ultimate marked is-ultimate');
  assert.ok(view.slots[11].btn.classList.contains('is-ready'));
  card[11] = null;
  view.render(card);
  assert.ok(!view.slots[11].btn.classList.contains('is-ultimate'), 'empty slot clears is-ultimate');
});

test('command card triggers is-ready-pop shimmer when a cooling ability finishes cooldown on the same slot', () => {
  const tip = document.createElement('div');
  const grid = document.createElement('div');
  const view = new CardView(grid, tip, {});
  const card = new Array(12).fill(null);

  // Initial ready render must not falsely pop
  card[0] = { id: 'ability:bolt', icon: '⚡', keyLabel: 'Q', state: 'ready', title: 'Thunderbolt', cooldown: 0, cooldownLeft: 0 };
  view.render(card);
  assert.equal(view.slots[0].btn.classList.contains('is-ready-pop'), false);

  // Enters cooldown
  card[0] = { id: 'ability:bolt', icon: '⚡', keyLabel: 'Q', state: 'cooldown', title: 'Thunderbolt', cooldown: 0.65, cooldownLeft: 7.8 };
  view.render(card);
  assert.equal(view.slots[0].btn.classList.contains('is-ready-pop'), false);

  // Same ability comes off cooldown -> golden ready pop
  card[0] = { id: 'ability:bolt', icon: '⚡', keyLabel: 'Q', state: 'ready', title: 'Thunderbolt', cooldown: 0, cooldownLeft: 0 };
  view.render(card);
  assert.equal(view.slots[0].btn.classList.contains('is-ready-pop'), true, 'finishing cooldown triggers is-ready-pop');

  // Switching to a different button clears any active ready pop immediately
  card[0] = { id: 'ability:aegis', icon: '🛡️', keyLabel: 'Q', state: 'ready', title: 'Aegis', cooldown: 0, cooldownLeft: 0 };
  view.render(card);
  assert.equal(view.slots[0].btn.classList.contains('is-ready-pop'), false, 'changing slot ability clears stale ready pop');
  clearTimeout(view.slots[0].readyTimer);
});
