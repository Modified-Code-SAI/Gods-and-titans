// Regression tests for Wave 3 & Wave 6 networking, save-graph, replay, storage, and gzip fixes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { packGraph, unpackGraph } from '../../src/sim/save-graph.js';
import { REPLAY_FORMAT, sanitizeReplay } from '../../src/game/replay.js';
import { safeStorage } from '../../src/storage.js';
import { canGzip, gzipBytes, gunzipBytes } from '../../src/gzip.js';
import { GAME_VERSION } from '../../src/config.js';

test('unpackGraph rejects oversized typed-array allocations and ignores __proto__ keys', () => {
  assert.throws(() => unpackGraph({
    root: { r: 0 },
    objs: [{ t: 'Uint8Array', b: 'AAAA', n: 500_000_000 }],
  }), /size limit/i);

  const safe = unpackGraph(packGraph({ ok: 1 }));
  assert.equal(safe.ok, 1);

  const raw = JSON.parse('{"root":{"r":0},"objs":[{"o":{"__proto__":{"r":1},"good":42}},{"o":{"polluted":true}}]}');
  const unpacked = unpackGraph(raw);
  assert.equal(({}).polluted, undefined, 'Object.prototype not polluted');
  assert.equal(unpacked.polluted, undefined, 'own prototype not overwritten');
  assert.equal(unpacked.good, 42);
});

test('sanitizeReplay validates format, normalizes commands, and rejects bogus commands', () => {
  const base = {
    format: REPLAY_FORMAT,
    version: GAME_VERSION,
    ticks: 2400,
    myIndex: 0,
    setup: {
      version: GAME_VERSION,
      seed: 42,
      mapSize: 'small',
      players: [
        { index: 0, name: 'A', team: 1, pantheon: 'greek', color: '#d63a3a', kind: 'human' },
        { index: 1, name: 'B', team: 2, pantheon: 'norse', color: '#3a78d6', kind: 'ai', difficulty: 'normal' },
      ],
    },
    cmds: [[10, 0, { type: 'stop', units: [1], extraJunk: 'dropme' }]],
    chat: [[10, 0, 'glhf']],
  };
  const clean = sanitizeReplay(base);
  assert.ok(clean, 'valid replay survives sanitizeReplay');
  assert.equal(clean.cmds.length, 1);
  assert.equal(clean.cmds[0][2].type, 'stop');
  assert.equal(clean.cmds[0][2].extraJunk, undefined, 'command payload is normalized');

  const bogus = { ...base, cmds: [[10, 0, { type: 'bogus_cmd' }]] };
  assert.equal(sanitizeReplay(bogus), null, 'unknown command rejects tampered replay');
});

test('safeStorage returns null cleanly when localStorage getter throws', () => {
  const prev = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  try {
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get() { throw new Error('SecurityError'); },
    });
    assert.equal(safeStorage(), null);
  } finally {
    if (prev) Object.defineProperty(globalThis, 'localStorage', prev);
    else delete globalThis.localStorage;
  }
});

test('gzipBytes and gunzipBytes round-trip and enforce maxBytes limit', async () => {
  if (!canGzip()) return;
  const data = new TextEncoder().encode('Mythic War '.repeat(500));
  const gz = await gzipBytes(data);
  assert.ok(gz.byteLength < data.byteLength, 'compressed smaller than input');
  const out = await gunzipBytes(gz, data.byteLength + 64);
  assert.deepEqual(out, data, 'round-trip matches');
  await assert.rejects(() => gunzipBytes(gz, 64), /size limit/i, 'enforces maxBytes cap');
});
