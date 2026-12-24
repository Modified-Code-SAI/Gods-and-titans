// Unit tests for minimap hero star insignias and gilded Town Center framing (src/ui/minimap.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom } from './fake-dom.js';

installFakeDom();
const { Minimap, drawStar } = await import('../../src/ui/minimap.js');
const { makeWorld } = await import('../sim/helpers.js');
const { ViewState } = await import('../../src/game/view-state.js');

test('drawStar traces a closed 5-pointed star with its top point pointing north', () => {
  const pts = [];
  let began = 0;
  let closed = 0;
  const ctx = {
    beginPath: () => { began++; },
    moveTo: (x, y) => pts.push([x, y]),
    lineTo: (x, y) => pts.push([x, y]),
    closePath: () => { closed++; },
  };
  drawStar(ctx, 50, 60, 10, 4.8, 5);
  assert.equal(began, 1);
  assert.equal(closed, 1);
  assert.equal(pts.length, 10);
  // First point is due north: (50, 50)
  assert.ok(Math.abs(pts[0][0] - 50) < 1e-9);
  assert.ok(Math.abs(pts[0][1] - 50) < 1e-9);
});

test('Minimap frames Town Centers in gold and renders Gods & Titans as gold-rimmed stars', () => {
  const world = makeWorld();
  world.spawnUnit(0, 'greek_zeus', 16, 16, { silent: true });
  world.spawnUnit(0, 'greek_kronos', 20, 20, { silent: true });
  world.tick();

  const vs = new ViewState({ setup: world.setup, mapData: world.mapData, myIndex: 0 });
  vs.pushSnapshot(world.getSnapshot(), 50);
  vs.update(50);

  const canvas = document.createElement('canvas');
  canvas.width = 160;
  canvas.height = 160;
  canvas.isConnected = true;
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 160, height: 160 });
  globalThis.window.addEventListener = () => {};

  const mm = new Minimap({ canvas, viewState: vs, getCamera: () => null, onPointer: () => {} });
  const lctx = mm.layer.getContext('2d');
  const fills = [];
  const strokes = [];
  const origFillRect = lctx.fillRect.bind(lctx);
  const origFill = lctx.fill.bind(lctx);
  const origStroke = lctx.stroke.bind(lctx);
  lctx.fillRect = (...a) => { fills.push(lctx.fillStyle); return origFillRect(...a); };
  lctx.fill = (...a) => { fills.push(lctx.fillStyle); return origFill(...a); };
  lctx.stroke = (...a) => { strokes.push(lctx.strokeStyle); return origStroke(...a); };

  mm.update(1000);

  assert.ok(fills.includes('#f0c860'), 'Town Center draws a golden capital frame');
  assert.ok(strokes.includes('#f0c860'), 'God hero draws a gold-rimmed star');
  assert.ok(strokes.includes('#fff0a8'), 'Titan draws a bright gold-rimmed star');
  assert.equal(mm.titanBeacons.length, 1, 'Minimap registers live pulsing Titan beacon');

  // Live canvas should draw the pulsing Titan halo on top without negative radii.
  const ctx = canvas.getContext('2d');
  const beaconRadii = [];
  const origArc = ctx.arc.bind(ctx);
  ctx.arc = (x, y, r, ...rest) => {
    beaconRadii.push(r);
    return origArc(x, y, r, ...rest);
  };
  mm.update(1050);
  assert.ok(beaconRadii.length >= 1 && beaconRadii.every((r) => r > 0), 'Titan beacon draws positive pulsing radius');
});

test('Minimap retains explored gold mines under fog and registers live pulsing contested Sacred Site beacons', () => {
  const world = makeWorld();
  world.tick();
  const vs = new ViewState({ setup: world.setup, mapData: world.mapData, myIndex: 0 });
  vs.pushSnapshot(world.getSnapshot(), 50);
  vs.update(50);

  // Place one explored-but-unseen gold mine and one capturing sacred site
  const mine = [...vs.entities.values()].find((e) => e.k === 'm');
  assert.ok(mine);
  const mx = Math.floor(mine.x);
  const my = Math.floor(mine.y);
  vs.visible.fill(0);
  vs.explored.fill(0);
  vs.explored[my * vs.width + mx] = 1;
  vs.sites = [
    { x: 30, y: 30, o: 0, p: 0.45, c: 1, cn: 1 },
    { x: 42, y: 42, o: -1, p: 0.35, c: 1, cn: 0 },
  ];

  const canvas = document.createElement('canvas');
  canvas.width = 160;
  canvas.height = 160;
  canvas.isConnected = true;
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 160, height: 160 });
  globalThis.window.addEventListener = () => {};

  const mm = new Minimap({ canvas, viewState: vs, getCamera: () => null, onPointer: () => {} });
  const lctx = mm.layer.getContext('2d');
  const fills = [];
  const origFillRect = lctx.fillRect.bind(lctx);
  lctx.fillRect = (...a) => { fills.push(lctx.fillStyle); return origFillRect(...a); };

  mm.update(1000);
  assert.ok(fills.includes('#ffd34a'), 'explored gold mine stays visible under fog on minimap');
  assert.equal(mm.siteBeacons.length, 2, 'capturing and contested sacred sites register live pulsing beacons');
  assert.equal(mm.siteBeacons[0].contested, true, 'cn: 1 marks contested warning beacon');
  assert.equal(mm.siteBeacons[1].contested, false, 'uncontested player-1 capture (c: 1, cn: 0) is not falsely flagged contested');
});

test('Minimap draws a live pulsing gilded target beacon for the active campaign objective', async () => {
  const { campaignSetup } = await import('../../src/sim/campaign.js');
  const { createWorld } = await import('../../src/sim/world.js');
  const world = createWorld(campaignSetup('longhouses', { name: 'Ada' }));
  for (let i = 0; i < 25; i++) world.tick();
  const vs = new ViewState({ setup: world.setup, mapData: world.mapData, myIndex: 0 });
  vs.pushSnapshot(world.getSnapshot(), 50);
  vs.update(50);

  const canvas = document.createElement('canvas');
  canvas.width = 160;
  canvas.height = 160;
  canvas.isConnected = true;
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 160, height: 160 });
  globalThis.window.addEventListener = () => {};

  const mm = new Minimap({ canvas, viewState: vs, getCamera: () => null, onPointer: () => {} });
  const ctx = canvas.getContext('2d');
  const strokes = [];
  const origStroke = ctx.stroke.bind(ctx);
  ctx.stroke = (...a) => { strokes.push(ctx.strokeStyle); return origStroke(...a); };

  mm.update(1000);
  assert.ok(mm.objectiveBeacon && Number.isFinite(mm.objectiveBeacon.x), 'registers active campaign objective beacon');
  assert.ok(strokes.includes('#ffd966'), 'draws pulsing golden objective beacon ring on minimap');
});

test('Minimap renders hero presence halos and gilded frustum corner pins on camera view quad', () => {
  const world = makeWorld();
  world.spawnUnit(0, 'greek_zeus', 16, 16, { silent: true });
  world.tick();

  const vs = new ViewState({ setup: world.setup, mapData: world.mapData, myIndex: 0 });
  vs.pushSnapshot(world.getSnapshot(), 50);
  vs.update(50);

  const canvas = document.createElement('canvas');
  canvas.width = 160;
  canvas.height = 160;
  canvas.isConnected = true;
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 160, height: 160 });
  globalThis.window.addEventListener = () => {};

  const cam = {
    getViewQuad: (out) => {
      out[0].x = 10; out[0].y = 10;
      out[1].x = 30; out[1].y = 10;
      out[2].x = 28; out[2].y = 28;
      out[3].x = 12; out[3].y = 28;
      return out;
    },
  };
  const mm = new Minimap({ canvas, viewState: vs, getCamera: () => cam, onPointer: () => {} });
  const lctx = mm.layer.getContext('2d');
  const layerFills = [];
  const origLayerFill = lctx.fill.bind(lctx);
  lctx.fill = (...a) => { layerFills.push(lctx.fillStyle); return origLayerFill(...a); };

  const ctx = canvas.getContext('2d');
  const mainFillRects = [];
  const origMainFillRect = ctx.fillRect.bind(ctx);
  ctx.fillRect = (...a) => { mainFillRects.push(ctx.fillStyle); return origMainFillRect(...a); };

  mm.update(1000);
  assert.ok(layerFills.includes('rgba(240, 200, 96, 0.18)'), 'God hero draws soft golden presence halo');
  assert.equal(mainFillRects.filter((f) => f === '#ffe39a').length, 4, 'camera frustum draws 4 gilded corner pins');
});
