// Combat momentum & killstreak tracker tests (Wave 3).
import test from 'node:test';
import assert from 'node:assert/strict';
import { MomentumTracker, STREAK_WINDOW_S } from '../../src/game/momentum.js';

function fakeViewState() {
  const listeners = new Map();
  const vs = {
    time: 0,
    myIndex: 0,
    gameOver: null,
    me: { defeated: false, stats: { kills: 0, razed: 0 } },
    isEnemy: (o) => o === 1,
    isVisibleAt: () => true,
    on(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
      return () => listeners.get(type).delete(fn);
    },
    emit(type, payload) {
      for (const fn of listeners.get(type) || []) fn(payload);
    },
  };
  return vs;
}

test('MomentumTracker emits First Blood, killstreaks, Godslayer, Titanbreaker, and resets after window', () => {
  const vs = fakeViewState();
  const seen = [];
  const mt = new MomentumTracker({ viewState: vs, onCallout: (c) => seen.push(c) }).attach();

  // Seed initial snapshot at t=10
  vs.time = 10;
  vs.emit('snapshot');
  assert.equal(seen.length, 0);

  // First kill -> First Blood
  vs.time = 12;
  vs.me.stats.kills = 1;
  vs.emit('snapshot');
  assert.equal(seen[0].id, 'first_blood');

  // 2 more kills within window -> Battle Frenzy (3)
  vs.time = 16;
  vs.me.stats.kills = 3;
  vs.emit('snapshot');
  assert.equal(seen[1].id, 'frenzy');

  // 3 more -> Warpath (6)
  vs.time = 22;
  vs.me.stats.kills = 6;
  vs.emit('snapshot');
  assert.equal(seen[2].id, 'warpath');
  assert.equal(mt.bestStreak, 6);

  // Enemy god dies -> Godslayer!
  vs.time = 25;
  vs.emit('*', { type: 'death', k: 'u', o: 1, t: 'greek_zeus', x: 10, y: 10 });
  assert.equal(seen[3].id, 'godslayer');

  // Enemy titan dies -> Titanbreaker!
  vs.time = 28;
  vs.emit('*', { type: 'death', k: 'u', o: 1, t: 'greek_kronos', x: 10, y: 10 });
  assert.equal(seen[4].id, 'titanbreaker');

  // Relic housed -> Relic Enshrined
  vs.time = 30;
  vs.emit('*', { type: 'relic', ev: 'house', player: 0 });
  assert.equal(seen[5].id, 'relic_housed');

  // Quiet past STREAK_WINDOW_S resets streak without re-firing First Blood
  vs.time = 30 + STREAK_WINDOW_S + 5;
  vs.me.stats.kills = 7;
  vs.emit('snapshot');
  assert.equal(mt.streakKills, 1);
  assert.equal(seen.length, 6, 'First Blood never repeats');

  mt.dispose();
});
