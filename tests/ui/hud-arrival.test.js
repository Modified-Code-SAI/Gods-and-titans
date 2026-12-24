import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom } from './fake-dom.js';
import { ArrivalCard } from '../../src/ui/hud-arrival.js';
import { UNITS } from '../../src/data/index.js';

before(installFakeDom);

test('ArrivalCard becomes clickable when onFocus is supplied and stays non-clickable when fog-hidden', () => {
  const card = new ArrivalCard();
  let focused = 0;
  assert.equal(card.show(UNITS.greek_zeus, { onFocus: () => focused++ }), true);
  assert.ok(card.el.className.includes('is-clickable'), 'own god arrival is clickable');
  assert.match(card.el.textContent, /Click to view/);
  card.el.click();
  assert.equal(focused, 1, 'clicking ArrivalCard triggers camera focus callback');

  // Fog-hidden enemy Titan without focus target remains non-clickable (never leaks enemy coordinates)
  assert.equal(card.show(UNITS.greek_kronos, { foe: 'AI' }), true);
  assert.ok(!card.el.className.includes('is-clickable'), 'enemy arrival without onFocus stays non-clickable');
  card.el.click();
  assert.equal(focused, 1, 'stale onFocus callback cleared');
  card.cleanup();
});
