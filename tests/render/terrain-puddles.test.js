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
const { createTerrain } = await import('../../src/render/terrain.js');
const { generateMap } = await import('../../src/sim/mapgen.js');

test('terrain shader compiles mirror-like rain puddles with concentric raindrop ripples and Fresnel sky sheen', () => {
  const map = generateMap({ width: 48, height: 48, seed: 42, players: 2 });
  const terrain = createTerrain(map, { quality: 'high' });
  const mat = terrain.material;
  assert.ok(mat && typeof mat.onBeforeCompile === 'function');
  const shader = {
    uniforms: {},
    vertexShader: THREE.ShaderLib.standard.vertexShader,
    fragmentShader: THREE.ShaderLib.standard.fragmentShader,
  };
  mat.onBeforeCompile(shader);
  assert.ok(shader.uniforms.uSkyHorizon, 'terrain shader binds WORLD_UNIFORMS.uSkyHorizon for puddle reflections');
  assert.ok(shader.uniforms.uWetness, 'terrain shader binds WORLD_UNIFORMS.uWetness');
  assert.match(shader.fragmentShader, /float tPuddle = 0\.0;/);
  assert.match(shader.fragmentShader, /tRough = mix\( tRough, 0\.065, tPuddle \);/);
  assert.match(shader.fragmentShader, /pRing \* pMask \* tPuddle/);
  assert.match(shader.fragmentShader, /reflectedLight\.indirectSpecular \+= uSkyHorizon/);
  terrain.dispose();
});
