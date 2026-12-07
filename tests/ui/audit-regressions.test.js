// Regression tests for Wave 5 UI & Audio fixes and Wave 6 FakeElement upgrades.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom, FakeElement } from './fake-dom.js';
import { CardView } from '../../src/ui/hud-card.js';
import { chronicleView } from '../../src/ui/hud-chronicle.js';
import { finalScore } from '../../src/data/score.js';
import { AmbienceEngine } from '../../src/audio/ambience.js';
import { IMPACT_RECIPES } from '../../src/audio/sfx-impacts.js';
import { ALERT_RECIPES } from '../../src/audio/sfx-alerts.js';
import { MusicEngine } from '../../src/audio/music.js';
import { sfx } from '../../src/audio/sfx.js';

before(() => {
  installFakeDom();
});

test('FakeElement syncs classList and className, handles 1-arg toggle and contains()', () => {
  const parent = new FakeElement('div');
  const child = new FakeElement('span');
  parent.appendChild(child);
  parent.className = 'a b';
  assert.equal(parent.classList.contains('a'), true);
  parent.classList.add('c', 'd');
  assert.equal(parent.className, 'a b c d');
  assert.equal(parent.classList.toggle('b'), false);
  assert.equal(parent.classList.contains('b'), false);
  assert.equal(parent.classList.toggle('b'), true);
  assert.equal(parent.classList.contains('b'), true);
  assert.equal(parent.contains(child), true);
  assert.equal(child.contains(parent), false);
});

test('CardView renders toggle as sibling button inside .hc-slot and updates when title changes', () => {
  const grid = new FakeElement('div');
  const tip = new FakeElement('div');
  const toggled = [];
  const view = new CardView(grid, tip, { onActivate() {}, onToggle: (b) => toggled.push(b.id) });
  const baseBtn = { id: 'train_w', label: 'Warrior', title: 'Train Warrior', toggle: { on: true, title: 'Repeat', kind: 'repeat' } };
  view.render([baseBtn]);
  const slot = view.slots[0];
  assert.equal(slot.wrap.classList.contains('hc-slot'), true);
  assert.equal(slot.toggle.tagName, 'BUTTON');
  assert.equal(slot.toggle.parentNode, slot.wrap, 'toggle is sibling inside .hc-slot, not nested in main button');
  slot.toggle.click();
  assert.deepEqual(toggled, ['train_w']);
  view.render([{ ...baseBtn, title: 'Train Veteran Warrior' }]);
  assert.equal(slot.btn.getAttribute('aria-label'), 'Train Veteran Warrior', 'shape diff updates changed title');
  view.dispose();
});

test('chronicleView Summary tab displays finalScore including victory and speed bonus', () => {
  const p0 = {
    index: 0, name: 'Zeus', team: 1, pantheon: 'greek', color: '#d63a3a', tier: 2, up: ['u1'],
    stats: { gathered: 1000, gold: 600, wood: 400, faith: 200, unitsTrained: 5, kills: 3, losses: 1, buildings: 4, razed: 2, killValue: 500, lostValue: 100 },
  };
  const p1 = {
    index: 1, name: 'Odin', team: 2, pantheon: 'norse', color: '#3a78d6', tier: 1, up: [],
    stats: { gathered: 500, gold: 300, wood: 200, faith: 50, unitsTrained: 2, kills: 1, losses: 3, buildings: 2, razed: 0, killValue: 100, lostValue: 500 },
  };
  const vs = { myIndex: 0, time: 600, players: [p0, p1], setup: { players: [p0, p1] } };
  const panel = chronicleView(vs, 1, null);
  const expectedWinnerScore = finalScore(p0, true, 600).total.toLocaleString();
  assert.ok(panel.textContent.includes(expectedWinnerScore), `expected winner finalScore ${expectedWinnerScore} in chronicle summary`);
});

test('AmbienceEngine defaults missing mix fields and deduplicates repeated unchanged gain calls', () => {
  const calls = [];
  const mkParam = (v = 0) => ({
    value: v,
    setTargetAtTime(target) {
      assert.equal(Number.isFinite(target), true, 'gain target must never be NaN');
      calls.push(target);
    },
  });
  const mkNode = () => ({ gain: mkParam(0), frequency: mkParam(500), Q: mkParam(1), connect() {}, disconnect() {}, start() {}, stop() {}, buffer: null, loop: false, type: '' });
  const ctx = {
    currentTime: 0,
    createGain: mkNode,
    createBiquadFilter: mkNode,
    createBufferSource: mkNode,
  };
  const amb = new AmbienceEngine();
  amb.start({ ctx, master: mkNode(), noise: {} });
  amb.update({ wind: 0.5 }); // partial mix: shore/birds/insects/rain omitted
  const afterFirst = calls.length;
  assert.ok(afterFirst > 0);
  amb.update({ wind: 0.5 }); // identical mix should not re-schedule gain targets
  assert.equal(calls.length, afterFirst, 'unchanged mix skips redundant setTargetAtTime calls');
  amb.stop(0.1);
});

test('SFX impact and alert recipes return end >= every scheduled dry and reverb voice end', () => {
  let maxEnd = 0;
  const k = {
    filter: () => ({ frequency: { setValueAtTime() {}, exponentialRampToValueAtTime() {} } }),
    osc: (_d, t, o) => {
      const e = t + (o.a || 0) + (o.h || 0) + (o.r || 0.2);
      if (e > maxEnd) maxEnd = e;
      return e;
    },
    noise: (_d, t, o) => {
      const e = t + (o.a || 0) + (o.h || 0) + (o.r || 0.2);
      if (e > maxEnd) maxEnd = e;
      return e;
    },
    bell: (_d, t, _f, o = {}) => {
      const e = t + 0.002 + (o.r || 1.2);
      if (e > maxEnd) maxEnd = e;
      return e;
    },
    brass: (_d, t, _f, o = {}) => {
      const e = t + (o.a ?? 0.04) + (o.h ?? 0.2) + (o.r ?? 0.3);
      if (e > maxEnd) maxEnd = e;
      return e;
    },
    boom: (_d, t, _f, o = {}) => {
      const e = t + (o.r ?? 0.45);
      if (e > maxEnd) maxEnd = e;
      return e;
    },
  };
  for (const [name, fn] of [...Object.entries(IMPACT_RECIPES), ...Object.entries(ALERT_RECIPES)]) {
    maxEnd = 0;
    const ret = fn(k, 1.0, {}, {}, 1.0);
    assert.ok(ret + 1e-6 >= maxEnd, `${name} returned end ${ret} < max scheduled voice end ${maxEnd}`);
  }
});

test('MusicEngine ramps reverb send on start and cleans up listeners on dispose()', () => {
  const ramps = [];
  const mkParam = (v = 1) => ({
    value: v,
    setValueAtTime() {},
    linearRampToValueAtTime(val, at) { ramps.push([val, at]); },
    setTargetAtTime() {},
    cancelScheduledValues() {},
    exponentialRampToValueAtTime() {},
    setValueCurveAtTime() {},
  });
  const mkNode = () => ({ gain: mkParam(1), pan: mkParam(0), frequency: mkParam(440), Q: mkParam(1), detune: mkParam(0), connect() {}, disconnect() {}, start() {}, stop() {}, setPeriodicWave() {} });
  const ctx = {
    state: 'running',
    currentTime: 2,
    sampleRate: 44100,
    destination: mkNode(),
    createGain: mkNode,
    createBiquadFilter: mkNode,
    createDynamicsCompressor: () => ({ threshold: mkParam(), knee: mkParam(), ratio: mkParam(), attack: mkParam(), release: mkParam(), connect() {} }),
    createConvolver: () => ({ buffer: null, connect() {}, disconnect() {} }),
    createBuffer: (ch, len) => ({ getChannelData: () => new Float32Array(len) }),
    createBufferSource: mkNode,
    createOscillator: mkNode,
    createStereoPanner: mkNode,
    createPeriodicWave: () => ({}),
  };
  sfx.init({ context: ctx });
  const hooksBefore = sfx.playHooks.length;
  const eng = new MusicEngine();
  eng.init({ volume: 0.6 });
  assert.equal(sfx.playHooks.length, hooksBefore + 1);
  eng.play('greek', { fade: 2 });
  eng.tick();
  assert.ok(eng.run, 'run started');
  assert.ok(ramps.length >= 2, 'both dry mix and reverb send ramped on start');
  eng.dispose();
  assert.equal(sfx.playHooks.length, hooksBefore, 'dispose unsubscribes from sfx.onPlay');
  assert.equal(eng.inited, false);
});
