import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom } from './fake-dom.js';
import { playEnding } from '../../src/ui/hud-ending.js';

before(installFakeDom);

test('playEnding renders result crest ornament, carved title, and skip continue cue', () => {
  const root = document.createElement('div');
  let finished = 0;
  const end = playEnding(root, { title: 'Victory', line: 'Mount Olympus stands unbroken.' }, 'victory', 60000, () => finished++);
  const crest = end.el.querySelector('.hud-ending-crest');
  const skip = end.el.querySelector('.hud-ending-skip');
  assert.ok(crest, 'ending crest ornament rendered');
  assert.equal(crest.textContent, '👑');
  assert.ok(skip, 'ending continue cue rendered on bottom letterbox');
  assert.match(skip.textContent, /continue/i);
  end.skip();
  assert.equal(finished, 1);
});
