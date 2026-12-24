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
const { buildWater, setWaterQuality, setWaterMood } = await import('../../src/render/terrain-water.js');
const { WIND_UNIFORMS } = await import('../../src/render/models/foliage-shader.js');

test('buildWater binds shared WIND_UNIFORMS.uWind and renders wind-driven swells & storm whitecaps', () => {
  const field = {
    nx: 5,
    ny: 5,
    hgt: new Float32Array(25).fill(-0.8),
  };
  const dummyTex = new THREE.DataTexture(new Uint8Array(16), 2, 2);
  const mesh = buildWater(null, { fx: dummyTex, noise: dummyTex, hq: true, field });
  assert.ok(mesh, 'water mesh generated for submerged cells');
  assert.strictEqual(mesh.material.uniforms.uWind, WIND_UNIFORMS.uWind, 'water shares global WIND_UNIFORMS.uWind');
  assert.match(mesh.material.fragmentShader, /\buWind\b/, 'WATER_FS steers ripples and chop by uWind');
  assert.match(mesh.material.fragmentShader, /whitecap/, 'WATER_FS renders storm whitecaps');
  setWaterMood(mesh.material, 'blood_moon');
  assert.ok(mesh.material.uniforms.uGlow.value.r > mesh.material.uniforms.uGlow.value.b, 'Blood Moon tints nocturnal water glow crimson');
  setWaterMood(mesh.material, null);
  assert.ok(mesh.material.uniforms.uGlow.value.b > mesh.material.uniforms.uGlow.value.r, 'clearing mutator restores cool cyan water glow');
  setWaterQuality(mesh.material, false);
  assert.equal('WATER_HQ' in mesh.material.defines, false, 'Low quality clears WATER_HQ cleanly');
  mesh.geometry.dispose();
  mesh.material.dispose();
  dummyTex.dispose();
});
