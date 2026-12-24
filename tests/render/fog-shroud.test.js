import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

const VENDOR = new URL('../../vendor/three/', import.meta.url).href;
register(`data:text/javascript,${encodeURIComponent(`
export async function resolve(spec, ctx, next) {
  if (spec === 'three') return { url: ${JSON.stringify(`${VENDOR}three.module.js`)}, shortCircuit: true };
  if (spec.startsWith('three/addons/')) return { url: ${JSON.stringify(VENDOR + 'addons/')} + spec.slice(13), shortCircuit: true };
  return next(spec, ctx);
}`)}`);

const THREE = await import('three');
const { FOW_UNIFORMS, patchFowMaterial } = await import('../../src/render/fog.js');
const { WIND_UNIFORMS } = await import('../../src/render/models/foliage-shader.js');
const { WORLD_UNIFORMS } = await import('../../src/render/shading.js');
const { LightPoolLayer } = await import('../../src/render/light-pools.js');
const { PlacementLayer } = await import('../../src/render/placement.js');
const { MarkerLayer } = await import('../../src/render/overlays.js');
const { generateMap } = await import('../../src/sim/mapgen.js');

test('Fog of War shroud binds wind & sky uniforms across patched materials and custom layers', () => {
  assert.equal(FOW_UNIFORMS.uFowWind, WIND_UNIFORMS.uWind);
  assert.equal(FOW_UNIFORMS.uFowSky, WORLD_UNIFORMS.uSkyHorizon);

  const mat = new THREE.MeshStandardMaterial();
  patchFowMaterial(mat);
  const shader = {
    uniforms: {},
    vertexShader: THREE.ShaderLib.standard.vertexShader,
    fragmentShader: THREE.ShaderLib.standard.fragmentShader,
  };
  mat.onBeforeCompile(shader);
  assert.equal(shader.uniforms.uFowWind, WIND_UNIFORMS.uWind);
  assert.equal(shader.uniforms.uFowSky, WORLD_UNIFORMS.uSkyHorizon);
  assert.match(shader.fragmentShader, /uFowWind\.xy/);
  assert.match(shader.fragmentShader, /edgeBand/);
  mat.dispose();

  const grp = new THREE.Group();
  const pools = new LightPoolLayer(grp, 16);
  assert.equal(pools.uniforms.uFowWind, WIND_UNIFORMS.uWind);
  assert.equal(pools.uniforms.uFowSky, WORLD_UNIFORMS.uSkyHorizon);
  pools.dispose();
});

test('PlacementLayer blueprint corner brackets and MarkerLayer echo ring compile cleanly', () => {
  const map = generateMap({ width: 48, height: 48, seed: 7, players: 2 });
  const grp = new THREE.Group();
  const pl = new PlacementLayer(grp, map, () => ({ pantheon: null, color: '#3b82f6' }));
  assert.match(pl.grid.material.fragmentShader, /architectural L-brackets/);
  assert.match(pl.grid.material.fragmentShader, /float corner =/);
  pl.dispose();

  const ml = new MarkerLayer(grp, 8);
  assert.match(ml.material.fragmentShader, /echoRing/);
  ml.spawn(10, 0.1, 10, 'attack');
  ml.update(0.15);
  assert.equal(ml.mesh.count, 1);
  ml.dispose();
});
