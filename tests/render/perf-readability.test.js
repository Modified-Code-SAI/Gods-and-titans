// Render performance and readability checks for PR 4:
// - bloom threshold >= 0.85 and vignette <= 0.35 across all hours
// - night + mist haze never drops below 45 tiles
// - Medium post MSAA is 2x
// - decor is spatially chunked with bounding boxes & frustum culling, bushes skip shadows
// - WORLD_UNIFORMS.uLite toggles cleanly for Low quality shader fast path
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

const VENDOR = new URL('../../vendor/three/', import.meta.url).href;
register(`data:text/javascript,${encodeURIComponent(`
export async function resolve(spec, ctx, next) {
  if (spec === 'three') return { url: ${JSON.stringify(`${VENDOR}three.module.js`)}, shortCircuit: true };
  if (spec.startsWith('three/addons/')) return { url: ${JSON.stringify(`${VENDOR}addons/`)} + spec.slice(13), shortCircuit: true };
  return next(spec, ctx);
}`)}`);

const { resolveHour, createState } = await import('../../src/render/atmosphere.js');
const { applyWeather } = await import('../../src/render/weather.js');
const { POST_QUALITY } = await import('../../src/render/post.js');
const { createDecor, createForest, decorOffOutcrops } = await import('../../src/render/models/props.js');
const { richUnitFar, NEAR_RANGE } = await import('../../src/render/zoom-lod.js');
const { WORLD_UNIFORMS } = await import('../../src/render/shading.js');
const { generateMap } = await import('../../src/sim/mapgen.js');

test('atmosphere keeps bloom threshold >= 0.85 and vignette <= 0.35 across all 24 hours', () => {
  const s = createState();
  for (let h = 0; h < 24; h += 0.5) {
    resolveHour(s, h);
    assert.ok(s.bloomThreshold >= 0.849, `hour ${h}: bloomThreshold=${s.bloomThreshold} should be >= 0.85`);
    assert.ok(s.vignette <= 0.351, `hour ${h}: vignette=${s.vignette} should be <= 0.35`);
  }
});

test('night + heavy overcast/mist never drops hazeFar below 45 tiles', () => {
  const s = createState();
  for (const h of [0, 3, 21, 23]) {
    resolveHour(s, h);
    applyWeather(s, { cloud: 1, rain: 1, snow: 0, haze: 1 });
    assert.ok(s.hazeFar >= 45, `hour ${h}: hazeFar=${s.hazeFar} must stay >= 45`);
  }
});

test('POST_QUALITY uses 2x MSAA on medium', () => {
  assert.equal(POST_QUALITY.medium.samples, 2);
});

test('createDecor builds frustum-culled spatial chunks and skips shadows on small foliage', () => {
  const map = generateMap({ seed: 11, mapSize: 'medium', playerCount: 2 });
  const d = createDecor(map, null, { quality: 'medium' });
  const meshes = [];
  d.object3d.traverse((o) => {
    if (o.isInstancedMesh) meshes.push(o);
  });
  assert.ok(meshes.length > 0);
  for (const m of meshes) {
    assert.ok(m.boundingBox, `${m.name} has boundingBox for frustum culling`);
    assert.equal(typeof m.intersectsFrustum, 'function', `${m.name} has chunk frustum hook`);
    if (m.name === 'decor-bush' || m.name === 'decor-flower' || m.name === 'decor-grass' || m.name === 'decor-fern') {
      assert.equal(m.castShadow, false, `${m.name} skips shadow casting`);
    }
    if (m.name === 'decor-rock' || m.name === 'decor-ruin') {
      assert.equal(m.castShadow, true, `${m.name} keeps shadow casting`);
    }
  }
  d.dispose();
});

test('WORLD_UNIFORMS exposes uLite for low-quality shader fast path', () => {
  assert.ok(WORLD_UNIFORMS.uLite && typeof WORLD_UNIFORMS.uLite.value === 'number');
});

test('richUnitFar stays rich inside NEAR_RANGE and uses hysteresis beyond it', () => {
  assert.equal(richUnitFar(NEAR_RANGE, false), false);
  assert.equal(richUnitFar(NEAR_RANGE + 3, false), false);
  assert.equal(richUnitFar(NEAR_RANGE + 5, false), true);
  assert.equal(richUnitFar(NEAR_RANGE + 2, true), true);
  assert.equal(richUnitFar(NEAR_RANGE, true), false);
});

test('decorOffOutcrops clears props from Sacred Site plazas and Low quality forest skips shadow casting', () => {
  const map = generateMap({ seed: 11, mapSize: 'small', playerCount: 2 });
  const site = map.sacred[0];
  assert.ok(site, 'map has a sacred site');
  const kept = decorOffOutcrops(map, [
    { x: site.x + 1.0, y: site.y, kind: 'rock' },
    { x: site.x + 10.0, y: site.y, kind: 'rock' },
  ]);
  assert.equal(kept.length, 1, 'prop inside sacred site radius is removed');
  assert.equal(kept[0].x, site.x + 10.0);

  const forest = createForest(map, null, { quality: 'low' });
  const meshes = [];
  forest.object3d.traverse((o) => { if (o.isInstancedMesh && o.name.startsWith('forest-') && o.name !== 'forest-stumps') meshes.push(o); });
  assert.ok(meshes.length > 0);
  for (const m of meshes) assert.equal(m.castShadow, false, 'Low quality forest disables castShadow');
  forest.setQuality('high');
  for (const m of meshes) assert.equal(m.castShadow, true, 'High quality forest restores castShadow');
  forest.dispose();
});

