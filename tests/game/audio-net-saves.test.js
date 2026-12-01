// Tests for PR 4 audio, multiplayer hardening, save validation, replay keyframes, and GameAudio extraction.
import test from 'node:test';
import assert from 'node:assert/strict';
import { FakeAudioContext } from '../audio/fake-audio.js';
import { sfx } from '../../src/audio/sfx.js';
import { MusicEngine } from '../../src/audio/music.js';
import { AmbienceEngine } from '../../src/audio/ambience.js';
import { RecordedSpeech } from '../../src/intro/voiceover.js';
import { MAX_CLIENT_MESSAGE_CHARS, HANDOFF_EVERY_MS } from '../../src/net/protocol.js';
import { inviteLink } from '../../src/ui/menu-model.js';
import { createLoopbackPair } from '../../src/net/transport.js';
import { HostSession, ClientSession } from '../../src/net/session.js';
import { createWorld } from '../../src/sim/world.js';
import { createAI } from '../../src/ai/ai.js';
import { buildSetup } from '../../src/net/lobby.js';
import { packMatch, unpackMatch, SAVE_SCHEMA_VERSION } from '../../src/game/save-game.js';
import { ReplayRecorder, worldChecksum } from '../../src/game/replay.js';
import { ReplaySession } from '../../src/game/replay-session.js';
import { GameAudio, hearingScale, effectSound } from '../../src/game/game-audio.js';

function fakeVoiceAudio() {
  const started = [];
  const ctx = {
    currentTime: 5,
    decodeAudioData: (data) => Promise.resolve({ duration: 1, data }),
    createBufferSource() {
      const src = {
        connect() {},
        start(at) {
          src.at = at;
          started.push(src);
        },
        stop() {},
      };
      return src;
    },
    createGain() {
      return { gain: { value: 1 }, connect() {} };
    },
  };
  return { audio: { ready: true, shared: { ctx, master: {}, reverb: {} } }, started };
}

test('RecordedSpeech lazy mode preloads only requested keys, loads others on demand, and enforces LRU cap', async () => {
  const fetched = [];
  const { audio, started } = fakeVoiceAudio();
  const clips = { a: 'a.mp3', b: 'b.mp3', c: 'c.mp3', d: 'd.mp3' };
  const speech = new RecordedSpeech({
    audio,
    clips,
    lazy: true,
    preload: ['a'],
    maxBuffers: 2,
    fallback: null,
    fetchClip: async (f) => {
      fetched.push(f);
      return f;
    },
    later: () => {},
  });
  await speech.loaded;
  assert.deepEqual(fetched, ['a.mp3'], 'only preloaded clip fetched at construction');

  speech.synth.speak(new speech.Utterance('b'));
  await speech.loaded;
  assert.deepEqual(fetched, ['a.mp3', 'b.mp3'], 'fetched on demand');
  assert.equal(started.length, 1);

  speech.synth.speak(new speech.Utterance('c'));
  await speech.loaded;
  assert.equal(speech.buffers.size, 2, 'LRU cap evicts oldest decoded buffer');
  assert.equal(speech.buffers.has('a'), false, 'oldest key evicted');
  assert.equal(speech.buffers.has('b'), true);
  assert.equal(speech.buffers.has('c'), true);
});

test('sfx and MusicEngine share a single ConvolverNode hall on the shared AudioContext', () => {
  const ctx = new FakeAudioContext({ state: 'running', sampleRate: 8000 });
  const origCreate = ctx.createConvolver.bind(ctx);
  let convolvers = 0;
  ctx.createConvolver = () => {
    convolvers++;
    return origCreate();
  };
  sfx.init({ context: ctx });
  assert.equal(convolvers, 1, 'sfx creates one shared hall convolver');
  assert.ok(sfx.shared.hall, 'sfx.shared exposes hall');

  const engine = new MusicEngine();
  engine._startTimer = () => {};
  engine.init({ volume: 0.5 });
  engine.play('greek', { seed: 3 });
  engine.tick();
  assert.equal(convolvers, 1, 'music reuses sfx.shared.hall instead of allocating a second convolver');
});

test('AmbienceEngine starts shore/rain loops disconnected, connects when active, and disconnects after settling idle', () => {
  const ctx = new FakeAudioContext({ state: 'running', sampleRate: 8000 });
  const eng = new AmbienceEngine();
  eng.start({ ctx, master: ctx.createGain(), noise: ctx.createBuffer(1, 8000, 8000) });
  assert.equal(eng.layers.shore.connected, false, 'shore starts disconnected');
  assert.equal(eng.layers.hiss.connected, false, 'rain hiss starts disconnected');
  assert.equal(eng.layers.roar.connected, false, 'rain roar starts disconnected');

  eng.update({ wind: 0.5, shore: 0.6, birds: 0.5, insects: 0, rain: 0.8 });
  assert.equal(eng.layers.shore.connected, true, 'shore connects when >= 0.01');
  assert.equal(eng.layers.hiss.connected, true, 'rain hiss connects when >= 0.01');
  assert.equal(eng.layers.roar.connected, true, 'rain roar connects when >= 0.01');

  ctx.currentTime += 0.5;
  eng.update({ wind: 0.5, shore: 0, birds: 0.5, insects: 0, rain: 0 });
  assert.equal(eng.layers.shore.connected, true, 'stays connected while fading out');

  ctx.currentTime += 5.0;
  eng.update({ wind: 0.5, shore: 0, birds: 0.5, insects: 0, rain: 0 });
  assert.equal(eng.layers.shore.connected, false, 'shore disconnects once fade-out settles');
  assert.equal(eng.layers.hiss.connected, false, 'rain hiss disconnects once fade-out settles');
  assert.equal(eng.layers.roar.connected, false, 'rain roar disconnects once fade-out settles');
  eng.stop();
});

test('protocol hardening constants and inviteLink strips turnPass credentials', () => {
  assert.equal(MAX_CLIENT_MESSAGE_CHARS, 32 * 1024);
  assert.equal(HANDOFF_EVERY_MS, 20000);
  const link = inviteLink('https://game.example/?turn=turn:a:3478&turnUser=alice&turnPass=SECRET123&relay=1', 'K7QX2');
  assert.ok(link.includes('join=K7QX2'));
  assert.ok(link.includes('turn=turn'));
  assert.ok(link.includes('turnUser=alice'));
  assert.ok(link.includes('relay=1'));
  assert.ok(!link.includes('turnPass') && !link.includes('SECRET123'), 'turnPass credential must never appear in invite links');
});

test('rejoin replays recent visible chat and active team marks without leaking enemy team chat', async () => {
  const { setup } = buildSetup({
    roomCode: 'ABCD', mapSize: 'small', peace: 0, sacred: false, started: true,
    slots: [
      { kind: 'host', name: 'Host', pantheon: 'greek', team: 1, color: 0 },
      { kind: 'human', name: 'Ally', pantheon: 'norse', team: 1, color: 1 },
      { kind: 'human', name: 'Enemy', pantheon: 'egyptian', team: 2, color: 2 },
      { kind: 'closed', team: 4, color: 3 },
    ],
  }, 7);
  const [h1, c1] = createLoopbackPair('p1');
  const [h2, c2] = createLoopbackPair('p2');
  const host = new HostSession({ setup, myIndex: 0, conns: new Map([[1, h1], [2, h2]]), createWorld, createAI, autoTick: false, useWorker: false });
  const ally = new ClientSession({ setup, myIndex: 1, conn: c1, mapData: host.mapData });
  const enemy = new ClientSession({ setup, myIndex: 2, conn: c2, mapData: host.mapData });
  host.start();
  ally.start();
  enemy.start();
  await Promise.all([ally.ready, enemy.ready]);

  host.sendChat('hello all');
  host.sendChat('team 1 secret', { team: true });
  host.sendMark({ kind: 'attack', x: 10, y: 12 });

  // Enemy rejoins: should see public chat, NEVER team 1's chat or team 1's mark.
  const [hrE, crE] = createLoopbackPair('rejoin-e');
  const seenE = [];
  crE.onMessage((m) => seenE.push(m));
  assert.equal(host.rejoin(2, hrE), null);
  await new Promise((r) => setTimeout(r, 40));
  assert.ok(seenE.some((m) => m.t === 'chat' && m.text === 'hello all'), 'enemy sees public chat');
  assert.ok(!seenE.some((m) => m.t === 'chat' && m.text === 'team 1 secret'), 'enemy must not see team 1 chat');
  assert.ok(!seenE.some((m) => m.t === 'mark'), 'enemy must not see team 1 mark');

  // Ally rejoins: should see public chat, team 1 chat, and active team 1 mark.
  const [hrA, crA] = createLoopbackPair('rejoin-a');
  const seenA = [];
  crA.onMessage((m) => seenA.push(m));
  assert.equal(host.rejoin(1, hrA), null);
  await new Promise((r) => setTimeout(r, 40));
  assert.ok(seenA.some((m) => m.t === 'chat' && m.text === 'hello all'), 'ally sees public chat');
  assert.ok(seenA.some((m) => m.t === 'chat' && m.text === 'team 1 secret' && m.team === true), 'ally sees team 1 chat');
  assert.ok(seenA.some((m) => m.t === 'mark' && m.kind === 'attack'), 'ally sees active team 1 mark');

  host.stop();
  ally.stop();
  enemy.stop();
  crE.close();
  crA.close();
});

test('save-game validates schemaVersion and mapHash on unpackMatch', () => {
  const { setup } = buildSetup({
    roomCode: 'ABCD', mapSize: 'small', peace: 0, sacred: false, started: true,
    slots: [
      { kind: 'host', name: 'Me', pantheon: 'greek', team: 1, color: 0 },
      { kind: 'ai', name: '', pantheon: 'norse', team: 2, color: 1, difficulty: 'normal' },
    ],
  }, 5);
  const world = createWorld(setup);
  const save = packMatch(world, new Map());
  assert.equal(save.schemaVersion, SAVE_SCHEMA_VERSION);
  assert.ok(typeof save.mapHash === 'string' && save.mapHash.length > 0);
  assert.doesNotThrow(() => unpackMatch(save));
  assert.throws(() => unpackMatch({ ...save, schemaVersion: 999 }), /another version/);
  assert.throws(() => unpackMatch({ ...save, mapHash: 'deadbeef' }), /map no longer matches/);
});

test('ReplaySession captures keyframes and restores nearest keyframe on backward seek and startAt', async () => {
  const { setup } = buildSetup({
    roomCode: 'ABCD', mapSize: 'small', peace: 0, sacred: false, started: true,
    slots: [
      { kind: 'host', name: 'Me', pantheon: 'greek', team: 1, color: 0 },
      { kind: 'ai', name: '', pantheon: 'norse', team: 2, color: 1, difficulty: 'normal' },
    ],
  }, 9);
  const host = new HostSession({ setup, myIndex: 0, createWorld, createAI, autoTick: false, useWorker: false });
  const rec = new ReplayRecorder({ world: host.world, setup, myIndex: 0 }).attach();
  host.start();
  host.step(700);
  const record = rec.finish({ result: null });
  assert.ok(record, '700 ticks >= MIN_REPLAY_TICKS produces a replay record');

  const ref = new ReplaySession({ record, createWorld, autoTick: false, useWorker: false, keyframeInterval: 0 });
  ref.start();
  ref.step(460);
  const checksumAt460 = worldChecksum(ref.world);

  const session = new ReplaySession({ record, createWorld, autoTick: false, useWorker: false, keyframeInterval: 200 });
  session.start();
  session.step(650);
  assert.deepEqual(session.keyframes.map((k) => k.tick), [200, 400, 600]);

  // Backward seek to 460 restores keyframe 400 and steps only 60 ticks.
  session.seek(460);
  while (session.seeking) await new Promise((r) => setTimeout(r, 5));
  assert.equal(session.restoredFromKeyframe, 400);
  assert.equal(session.world.tickCount, 460);
  assert.equal(worldChecksum(session.world), checksumAt460);

  // Passing keyframes to a fresh session (Game.replayFrom) also starts at keyframe 400.
  const fresh = new ReplaySession({ record, createWorld, startAt: 460, autoTick: false, useWorker: false, keyframes: session.keyframes, keyframeInterval: 200 });
  assert.equal(fresh.restoredFromKeyframe, 400);
  fresh.start();
  while (fresh.seeking) await new Promise((r) => setTimeout(r, 5));
  assert.equal(fresh.world.tickCount, 460);
  assert.equal(worldChecksum(fresh.world), checksumAt460);
});

test('GameAudio exports hearingScale, effectSound, and instantiates cleanly', () => {
  assert.equal(hearingScale(null), 1);
  assert.deepEqual(effectSound({ shape: 'heal', el: 'holy' }), ['heal', 1]);
  const ga = new GameAudio({ viewState: null, setup: null });
  assert.ok(ga.taunts);
  ga.dispose();
});
