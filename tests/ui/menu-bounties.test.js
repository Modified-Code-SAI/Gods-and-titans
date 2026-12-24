import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom } from './fake-dom.js';
import { renderBountiesAndMastery } from '../../src/ui/menu-bounties.js';

before(() => {
  installFakeDom();
  if (typeof globalThis.Node === 'undefined') {
    globalThis.Node = Object.getPrototypeOf(document.createElement('div')).constructor;
  }
});

test('Pantheon Mastery cards highlight the next upcoming perk and jump to unlocked Campaign chapters', () => {
  const jumped = [];
  const root = renderBountiesAndMastery({
    progress: { won: {} },
    onOpenChapter: (ch) => jumped.push(ch.id),
  });
  const nextChips = root.findAll('is-next');
  assert.equal(nextChips.length, 10, 'each of the 10 pantheons highlights its next mastery perk');
  const chBtns = root.findAll('mw-mastery-ch');
  assert.equal(chBtns.length, 10, 'each pantheon card displays its campaign chapter');
  // Chapter 1 (Greek) is unlocked from the start and clickable
  const greekBtn = chBtns[0];
  assert.equal(greekBtn.tagName, 'BUTTON');
  greekBtn.click();
  assert.equal(jumped.length, 1);
  assert.equal(jumped[0], 'long_winter');
});
