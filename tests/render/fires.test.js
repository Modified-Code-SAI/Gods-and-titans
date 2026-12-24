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
const { FireLayer, fireCount } = await import('../../src/render/fires.js');
const { WIND_UNIFORMS } = await import('../../src/render/models/foliage-shader.js');

test('fireCount scales damaged building fires at 66%, 40%, and 20% health thresholds', () => {
  assert.equal(fireCount(1.0), 0);
  assert.equal(fireCount(0.66), 0);
  assert.equal(fireCount(0.65), 1);
  assert.equal(fireCount(0.39), 2);
  assert.equal(fireCount(0.19), 3);
});

test('FireLayer couples flames, embers, and smoke shaders to shared WIND_UNIFORMS.uWind', () => {
  const root = new THREE.Group();
  const fires = new FireLayer(root, 16);
  try {
    assert.strictEqual(fires.flames.material.uniforms.uWind, WIND_UNIFORMS.uWind, 'flames share wind uniform');
    assert.strictEqual(fires.embers.material.uniforms.uWind, WIND_UNIFORMS.uWind, 'embers share wind uniform');
    assert.strictEqual(fires.smoke.material.uniforms.uWind, WIND_UNIFORMS.uWind, 'smoke shares wind uniform');
    assert.match(fires.flames.material.vertexShader, /\buWind\b/, 'FLAME_VS bends tips with uWind');
    assert.match(fires.flames.material.fragmentShader, /float corona =/, 'FLAME_FS renders warm ember base corona');
    assert.doesNotMatch(fires.flames.material.fragmentShader, /smoothstep\(\s*1\.0\s*,\s*0\.55/, 'no inverted smoothstep edge0 > edge1');
    fires.begin(12.5);
    fires.addBuilding(42, 10, 0.5, 12, 3, 2.5, 0.15);
    fires.end();
    assert.equal(fires.fires, 3);
    assert.equal(fires.flames.mesh.count, 6);
    assert.equal(fires.embers.mesh.count, 18);
    assert.equal(fires.smoke.mesh.count, 12);
  } finally {
    fires.dispose();
  }
});
