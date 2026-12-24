import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

const VENDOR = new URL('../../vendor/three/', import.meta.url).href;
register(`data:text/javascript,${encodeURIComponent(`
export async function resolve(spec, ctx, next) {
  if (spec === 'three') return { url: ${JSON.stringify(`${VENDOR}three.module.js`)}, shortCircuit: true };
  return next(spec, ctx);
}`)}`);

const THREE = await import('three');
const { wildlifeState, WildlifeLayer } = await import('../../src/render/wildlife.js');

test('wildlifeState is active by day, sparse at night, sheltered in storms, and bold under Blood Moon', () => {
  const day = wildlifeState(12, { rain: 0, snow: 0 });
  const night = wildlifeState(23, { rain: 0, snow: 0 });
  const storm = wildlifeState(12, { rain: 0.9, snow: 0 });
  const blood = wildlifeState(23, { rain: 0, snow: 0 }, undefined, 'blood_moon');
  assert.ok(day.activity > 0.9);
  assert.ok(night.activity < 0.35);
  assert.ok(storm.activity < 0.05);
  assert.ok(blood.activity >= 0.7, 'Blood Moon keeps raven flocks circling boldly at night');
});

test('WildlifeLayer couples wind uniform and tints Blood Moon ravens cleanly', () => {
  const scene = new THREE.Scene();
  const layer = new WildlifeLayer(scene, { quality: 'high', landscape: 'islands' });
  assert.ok(layer.uniforms.uWind);
  layer.update(23, { rain: 0, snow: 0 }, { x: 10, y: 0, z: 10 }, 24, 5, 'blood_moon');
  assert.equal(layer.mesh.visible, true);
  assert.ok(layer.uniforms.uColor.value.r > layer.uniforms.uColor.value.b, 'Blood Moon ravens carry obsidian-crimson tint');
  layer.setQuality('low');
  assert.equal(layer.mesh.visible, false);
  layer.dispose();
  assert.equal(scene.children.length, 0);
});
