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
const { StatusLayer } = await import('../../src/render/status-markers.js');
const { RangeRing } = await import('../../src/render/range-ring.js');
const { RallyFlags } = await import('../../src/render/overlays.js');
const { WIND_UNIFORMS } = await import('../../src/render/models/foliage-shader.js');

test('StatusLayer renders spherical hex-faceted iridescent shield bubbles and RangeRing renders compass ticks', () => {
  const grp = new THREE.Group();
  const st = new StatusLayer(grp, 16, 8);
  assert.match(st.bubbleMaterial.fragmentShader, /float hexEdge\(/);
  assert.match(st.bubbleMaterial.fragmentShader, /vec3 irid =/);
  st.begin(1.2);
  st.addBubble(5, 1, 5, 1.1, 0.85, 0.4);
  st.end();
  assert.equal(st.bubbles.count, 1);
  st.dispose();

  const rr = new RangeRing(grp, null);
  assert.match(rr.material.fragmentShader, /float innerLine =/);
  assert.match(rr.material.fragmentShader, /float tick =/);
  rr.dispose();
});

test('RallyFlags align pennants downwind along WIND_UNIFORMS.uWind', () => {
  const grp = new THREE.Group();
  const flags = new RallyFlags(grp, 4, () => 0);
  const prev = WIND_UNIFORMS.uWind.value.clone();
  try {
    WIND_UNIFORMS.uWind.value.set(0, 1, 1.4, 0); // wind blowing south (+Z)
    flags.begin();
    flags.add(10, 0, 10, '#ff4444', 1.0);
    flags.end();
    const rotSouth = flags.items[0].g.rotation.y;
    assert.ok(Math.abs(rotSouth - (-Math.PI / 2)) < 1e-4, `expected downwind rotation -PI/2, got ${rotSouth}`);

    WIND_UNIFORMS.uWind.value.set(-1, 0, 1.4, 0); // wind blowing west (-X)
    flags.begin();
    flags.add(10, 0, 10, '#ff4444', 1.5);
    flags.end();
    const rotWest = flags.items[0].g.rotation.y;
    assert.ok(Math.abs(Math.abs(rotWest) - Math.PI) < 1e-4, `expected downwind rotation ±PI, got ${rotWest}`);
  } finally {
    WIND_UNIFORMS.uWind.value.copy(prev);
    flags.dispose();
  }
});
