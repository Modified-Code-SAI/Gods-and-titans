// Wave 1 atmosphere, multiplicative ground light pools, wildlife flocks, and rain wetness tests.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

const VENDOR = new URL('../../vendor/three/', import.meta.url).href;
register(`data:text/javascript,${encodeURIComponent(`
export async function resolve(spec, ctx, next) {
  if (spec === 'three') return { url: ${JSON.stringify(`${VENDOR}three.module.js`)}, shortCircuit: true };
  if (spec.startsWith('three/addons/')) return { url: ${JSON.stringify(`${VENDOR}addons/`)} + spec.slice(13), shortCircuit: true };
  return next(spec, ctx);
}`)}`);

const THREE = await import('three');
const { LightPoolLayer, lightPoolFalloff, ELEMENT_POOL_COLORS } = await import('../../src/render/light-pools.js');
const { WildlifeLayer, wildlifeState } = await import('../../src/render/wildlife.js');
const { WORLD_UNIFORMS, patchWorldMaterial } = await import('../../src/render/shading.js');
const { stormFlashAt, WeatherLayer } = await import('../../src/render/weather.js');
const { VFXSystem } = await import('../../src/render/vfx.js');
const { AmbientMotesLayer, LANDSCAPE_MOTE_PROFILES, ambientPalette } = await import('../../src/render/ambient-motes.js');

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

test('WORLD_UNIFORMS exposes uWetness and uSnow for dynamic rain and winter frost shaders', () => {
  assert.ok(WORLD_UNIFORMS.uWetness && typeof WORLD_UNIFORMS.uWetness.value === 'number');
  assert.ok(WORLD_UNIFORMS.uSnow && typeof WORLD_UNIFORMS.uSnow.value === 'number');
});

test('LightPoolLayer transient spell pulses decay cleanly and stormFlashAt stays bounded', () => {
  const parent = new THREE.Group();
  const pools = new LightPoolLayer(parent, 16);
  pools.addPulse(20, 0.06, 20, 5.0, ELEMENT_POOL_COLORS.lightning, 0.9, 0.5);
  pools.begin(1.0);
  pools.flushPulses(0.1);
  pools.end();
  assert.equal(pools.mesh.count, 1);
  for (let i = 0; i < 5; i++) {
    pools.begin(1.1 + i * 0.1);
    pools.flushPulses(0.1);
    pools.end();
  }
  assert.equal(pools.mesh.count, 0, 'pulse expired cleanly');
  pools.dispose();

  const scene = new THREE.Scene();
  const vfx = new VFXSystem(scene, () => 0, { quality: 'high' });
  vfx.spawnHearthWisp({ x: 5, y: 5, h: 1.5, kind: 'smoke' });
  vfx.spawnHearthWisp({ x: 8, y: 8, h: 1.8, kind: 'incense' });
  assert.equal(vfx.alpha.count, 1, 'hearth smoke emitted into alpha layer');
  assert.equal(vfx.add.count, 1, 'sacred incense emitted into additive layer');
  vfx.spawnFootstepDust({ x: 10, y: 10, size: 1.5 });
  assert.ok(vfx.alpha.count >= 4, 'Titan footstep dust emitted into alpha layer');
  const prevAdd = vfx.add.count;
  vfx.spawnSiteMote({ x: 12, y: 12, color: new THREE.Color(0.3, 0.7, 1.0), contested: true });
  vfx.spawnMineGlint({ x: 14, y: 14 });
  vfx.spawnHeroSpark({ x: 16, y: 16, h: 2.2, radius: 0.9, color: new THREE.Color(1.0, 0.85, 0.4) });
  assert.equal(vfx.add.count, prevAdd + 3, 'sacred site mote, mine glint, and hero aura spark emitted into pooled additive layer');
  const prevAlpha = vfx.alpha.count;
  const prevAddHit = vfx.add.count;
  vfx.spawnHit({ x: 18, y: 18, h: 1.0, el: 'physical', heavy: true, building: true });
  assert.ok(vfx.add.count > prevAddHit + 8, 'heavy hit emits dense sparks + shockwave ring');
  assert.ok(vfx.alpha.count > prevAlpha + 5, 'heavy building hit emits dust billow + masonry debris shards');
  vfx.dispose();

  for (const land of Object.keys(LANDSCAPE_MOTE_PROFILES)) {
    const dayPal = ambientPalette(land, 0);
    const nightPal = ambientPalette(land, 1);
    assert.ok(dayPal.drift > 0 && dayPal.density > 0, `landscape ${land} has positive drift & density`);
    assert.ok(nightPal.a[0] + nightPal.a[1] + nightPal.a[2] > 0.5, `landscape ${land} night palette is luminous`);
  }
  const moteParent = new THREE.Group();
  const motes = new AmbientMotesLayer(moteParent, { quality: 'high', landscape: 'forest' });
  motes.update(22.5, { rain: 0, snow: 0 }, { x: 10, y: 0, z: 10 }, 22, 3.0);
  assert.equal(motes.mesh.visible, true);
  assert.equal(motes.uniforms.uDrift.value, LANDSCAPE_MOTE_PROFILES.forest.drift);
  motes.dispose();
  assert.equal(moteParent.children.length, 0);

  assert.equal(stormFlashAt(100, 42, 0.3), 0, 'light rain has no lightning flashes');
  let maxFlash = 0;
  for (let t = 0; t < 200; t += 0.05) {
    const f = stormFlashAt(t, 42, 0.95);
    assert.ok(f >= 0 && f <= 1);
    if (f > maxFlash) maxFlash = f;
  }
  assert.ok(maxFlash > 0.2, 'heavy storm produces at least one distant lightning sheet flash');
});

test('patchWorldMaterial adds rain wetness PBR darkening/roughness/sheen and WeatherLayer tapers rain streaks', () => {
  const mat = patchWorldMaterial(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85 }));
  const shader = {
    uniforms: {},
    vertexShader: '#include <common>\n#include <project_vertex>',
    fragmentShader: '#include <common>\n#include <roughnessmap_fragment>\n#include <emissivemap_fragment>\n#include <lights_fragment_begin>\n#include <lights_fragment_end>',
  };
  mat.onBeforeCompile(shader, null);
  assert.match(shader.fragmentShader, /uniform vec3 uSkyHorizon;/, 'exposes uSkyHorizon for wet grazing sheen');
  assert.match(shader.fragmentShader, /roughnessFactor = mix\( roughnessFactor, min\( roughnessFactor, 0\.24 \)/, 'tightens PBR roughness during rain');
  assert.match(shader.fragmentShader, /diffuseColor\.rgb \*= mix\( 1\.0, 0\.78, wetF \)/, 'darkens wet porous surfaces during rain');
  assert.match(shader.fragmentShader, /totalEmissiveRadiance \+= uSkyHorizon \* wetSheen/, 'adds sky-horizon rain sheen');
  mat.dispose();

  // Terrain passes { wet: false } and declares its own uSkyHorizon -> no duplicate declaration
  const tMat = patchWorldMaterial(new THREE.MeshStandardMaterial({ color: 0xffffff }), { snow: false, wet: false });
  const tShader = {
    uniforms: {},
    vertexShader: '#include <common>\n#include <project_vertex>',
    fragmentShader: '#include <common>\nuniform vec3 uSkyHorizon;\n#include <roughnessmap_fragment>\n#include <emissivemap_fragment>\n#include <lights_fragment_begin>\n#include <lights_fragment_end>',
  };
  tMat.onBeforeCompile(tShader, null);
  assert.equal((tShader.fragmentShader.match(/uniform vec3 uSkyHorizon;/g) || []).length, 1, 'never duplicates uSkyHorizon');
  assert.doesNotMatch(tShader.fragmentShader, /wetSheen/, 'wet: false omits world wetness patch');
  tMat.dispose();

  const parent = new THREE.Group();
  const weather = new WeatherLayer(parent, { quality: 'high' });
  assert.match(weather.material.fragmentShader, /1\.0 - smoothstep\( 0\.82, 1\.0, vUv\.y \)/, 'rain streaks taper softly at leading edge');
  weather.dispose();
});
