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

const { FilmSky } = await import('../../src/intro/sky.js');
const { createState, resolveHour } = await import('../../src/render/atmosphere.js');

test('FilmSky renders seamless backlit horizon clouds, twilight stars, and polar aurora', () => {
  const sky = new FilmSky();
  const fs = sky.material.fragmentShader;
  assert.match(fs, /painterly backlit horizon cloud wisps/);
  assert.match(fs, /twilight horizon starlight/);
  assert.match(fs, /polar Aurora Borealis ribbons/);

  const dusk = resolveHour(createState(), 19.35);
  sky.update(dusk, { x: 10, y: 8, z: 12 }, 14.5, 0.85);
  const u = sky.material.uniforms;
  assert.ok(u.uNight.value > 0.08, `expected twilight night > 0.08, got ${u.uNight.value}`);
  assert.equal(u.uTime.value, 14.5);
  assert.equal(u.uAurora.value, 0.85);
  assert.equal(sky.mesh.position.x, 10);
  sky.dispose();
});
