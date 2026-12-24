// Wave 1 atmosphere, multiplicative ground light pools, wildlife flocks, and rain wetness tests.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

const VENDOR = new URL('../../vendor/three/', import.meta.url).href;
register(`data:text/javascript,${encodeURIComponent(`
export async function resolve(spec, ctx, next) {
  if (spec === 'three') return { url: ${JSON.stringify(`${VENDOR}three.module.js`)}, shortCircuit: true };
  return next(spec, ctx);
}`)}`);

const THREE = await import('three');
const { LightPoolLayer, lightPoolFalloff } = await import('../../src/render/light-pools.js');
const { WildlifeLayer, wildlifeState } = await import('../../src/render/wildlife.js');
const { WORLD_UNIFORMS } = await import('../../src/render/shading.js');

test('lightPoolFalloff is strictly monotone, smooth, and hits exact 0 at r = 1 with zero edge slope', () => {
  assert.equal(lightPoolFalloff(0), 1);
  assert.equal(lightPoolFalloff(1), 0);
  assert.equal(lightPoolFalloff(1.5), 0);
  assert.ok(lightPoolFalloff(0.97) < 0.01, 'virtually invisible before the quad edge');
  let prev = 1;
  for (let i = 1; i <= 100; i++) {
    const r = i / 100;
    const v = lightPoolFalloff(r);
    assert.ok(v <= prev + 1e-12, `monotone at r=${r}`);
    assert.ok(prev - v <= 0.06, `smooth step at r=${r}`);
    prev = v;
  }
});

test('LightPoolLayer batches multiplicative pools cleanly and disposes', () => {
  const parent = new THREE.Group();
  const pools = new LightPoolLayer(parent, 16);
  const col = new THREE.Color(1, 0.6, 0.25);
  pools.begin(3.5);
  pools.add(10, 0.05, 12, 3.2, col, 0.8, 1.5);
  pools.add(15, 0.05, 14, 2.4, col, 0, 0); // zero intensity ignored
  pools.end();
  assert.equal(pools.mesh.count, 1);
  assert.equal(pools.material.blending, THREE.CustomBlending);
  assert.equal(pools.material.blendSrc, THREE.DstColorFactor);
  assert.equal(pools.material.blendDst, THREE.OneFactor);
  pools.dispose();
  assert.equal(parent.children.length, 0);
});

test('WildlifeLayer soars by day, shelters in heavy storms, disables on low, and fades at far zoom', () => {
  const day = wildlifeState(10, { rain: 0, snow: 0 });
  const night = wildlifeState(23, { rain: 0, snow: 0 });
  const storm = wildlifeState(10, { rain: 0.9, snow: 0 });
  assert.ok(day.activity > 0.9);
  assert.ok(night.activity < day.activity * 0.4);
  assert.equal(storm.activity, 0);

  const parent = new THREE.Group();
  const layer = new WildlifeLayer(parent, { quality: 'low', landscape: 'islands' });
  layer.update(10, { rain: 0, snow: 0 }, { x: 20, y: 0, z: 20 }, 25, 2.0);
  assert.equal(layer.mesh.visible, false);

  layer.setQuality('high');
  layer.update(10, { rain: 0, snow: 0 }, { x: 20, y: 0, z: 20 }, 25, 2.0);
  assert.equal(layer.mesh.visible, true);

  layer.update(10, { rain: 0, snow: 0 }, { x: 20, y: 0, z: 20 }, 110, 2.0);
  assert.equal(layer.mesh.visible, false);

  layer.dispose();
  assert.equal(parent.children.length, 0);
});

test('WORLD_UNIFORMS exposes uWetness for rain surface sheen', () => {
  assert.ok(WORLD_UNIFORMS.uWetness && typeof WORLD_UNIFORMS.uWetness.value === 'number');
});
