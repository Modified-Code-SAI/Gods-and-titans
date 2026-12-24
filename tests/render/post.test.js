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
const { PostFX } = await import('../../src/render/post.js');

function stubRenderer() {
  let target = null;
  return {
    extensions: { has: () => false },
    capabilities: { maxSamples: 0 },
    autoClear: true,
    toneMapping: THREE.NoToneMapping,
    getRenderTarget: () => target,
    setRenderTarget(rt) { target = rt; },
    clear() {},
    render() {},
  };
}

test('PostFX composite shader drifts crepuscular sun-shafts smoothly with uTime', () => {
  const post = new PostFX(stubRenderer(), 'medium');
  post.setSize(640, 360);
  assert.ok(post.composite.uniforms.uTime, 'uTime uniform exists on composite material');
  assert.match(post.composite.fragmentShader, /uniform float uTime;/);
  assert.match(post.composite.fragmentShader, /ang \* 11\.0 \+ uTime \* 0\.14/);

  const scene = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera(45, 640 / 360, 0.5, 100);
  cam.updateMatrixWorld();

  post.render(scene, cam, null, 2500);
  const t1 = post.composite.uniforms.uTime.value;
  assert.ok(Math.abs(t1 - 2.5) < 1e-5, `expected uTime=2.5, got ${t1}`);

  post.render(scene, cam, null, 6500);
  const t2 = post.composite.uniforms.uTime.value;
  assert.ok(t2 > t1, 'uTime advances across frames');

  // Very large timestamps wrap cleanly into [0, 200*PI) so GPU float precision never degrades
  post.render(scene, cam, null, 1e12);
  const tHuge = post.composite.uniforms.uTime.value;
  assert.ok(Number.isFinite(tHuge) && tHuge >= 0 && tHuge < 200 * Math.PI, `wrapped uTime=${tHuge}`);
  post.dispose();
});
