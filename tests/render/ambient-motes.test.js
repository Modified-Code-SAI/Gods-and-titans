// Ambient living-world motes (src/render/ambient-motes.js): sunlit day pollen motes and night fireflies.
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
const { AmbientMotesLayer, ambientState } = await import('../../src/render/ambient-motes.js');
const { WIND_UNIFORMS } = await import('../../src/render/models/foliage-shader.js');
const { BarLayer, barTicksFor } = await import('../../src/render/overlays.js');

test('ambientState shifts smoothly from day motes to glowing night fireflies and fades in rain', () => {
  const day = ambientState(11, { rain: 0, snow: 0, mist: 0 });
  const night = ambientState(22, { rain: 0, snow: 0, mist: 0 });
  const rainy = ambientState(22, { rain: 0.9, snow: 0, mist: 0.3 });

  assert.equal(day.night, 0);
  assert.ok(day.density > 0.5 && day.alpha > 0.2);
  assert.equal(night.night, 1);
  assert.ok(night.alpha > day.alpha);
  assert.equal(rainy.density, 0);
  assert.equal(rainy.alpha, 0);
});

test('AmbientMotesLayer stays off on low quality, draws on medium/high/ultra, and fades at far zoom', () => {
  const parent = new THREE.Group();
  const layer = new AmbientMotesLayer(parent, { quality: 'low' });
  layer.update(10, { rain: 0, snow: 0 }, { x: 20, y: 0, z: 20 }, 24, 1.5);
  assert.equal(layer.mesh.visible, false);

  layer.setQuality('high');
  layer.update(10, { rain: 0, snow: 0 }, { x: 20, y: 0, z: 20 }, 24, 1.5);
  assert.equal(layer.mesh.visible, true);
  assert.equal(layer.uniforms.uNight.value, 0);
  assert.equal(layer.uniforms.uWind, WIND_UNIFORMS.uWind, 'ambient motes share global world wind uniform');

  // Night activates firefly mode
  layer.update(23, { rain: 0, snow: 0 }, { x: 20, y: 0, z: 20 }, 24, 2.5);
  assert.equal(layer.mesh.visible, true);
  assert.equal(layer.uniforms.uNight.value, 1);

  // Far strategic map-table zoom hides ambient motes
  layer.update(23, { rain: 0, snow: 0 }, { x: 20, y: 0, z: 20 }, 95, 3.0);
  assert.equal(layer.mesh.visible, false);

  layer.dispose();
  assert.equal(parent.children.length, 0);
});

test('BarLayer carries trailing damage ghost fraction and segmented HP ticks', () => {
  assert.equal(barTicksFor(120, false), 0);
  assert.ok(barTicksFor(600, true) >= 3);
  assert.ok(barTicksFor(3500, true) <= 12);

  const parent = new THREE.Group();
  const bars = new BarLayer(parent, 8);
  const c = new THREE.Color(0.2, 0.9, 0.2);
  bars.begin();
  bars.add(10, 2, 10, 1.5, 0.14, 0.55, 0.1, c, 0, 1, 0.82, 4);
  bars.add(12, 2, 12, 1.2, 0.12, 0.7, 0, c, 0, 1, 0.4, 0); // ghost <= frac collapses to 0
  bars.end();

  assert.equal(bars.aBarExtra.itemSize, 2);
  assert.ok(Math.abs(bars.aBarExtra.array[0] - 0.82) < 1e-5);
  assert.equal(bars.aBarExtra.array[1], 4);
  assert.equal(bars.aBarExtra.array[2], 0);
  assert.equal(bars.aBarExtra.array[3], 0);

  bars.dispose();
  assert.equal(parent.children.length, 0);
});
