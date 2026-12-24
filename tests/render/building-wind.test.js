// Verify building banners/cloth materials bind global WIND_UNIFORMS.uWind for unified wind physics.
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

const VENDOR = new URL('../../vendor/three/', import.meta.url).href;
register(`data:text/javascript,${encodeURIComponent(`
export async function resolve(spec, ctx, next) {
  if (spec === 'three') return { url: ${JSON.stringify(`${VENDOR}three.module.js`)}, shortCircuit: true };
  if (spec.startsWith('three/addons/')) return { url: ${JSON.stringify(VENDOR + 'addons/')} + spec.slice(13), shortCircuit: true };
  return next(spec, ctx);
}`)}`);

const { teamMaterial, vortexMaterial } = await import('../../src/render/models/building-materials.js');
const { WIND_UNIFORMS } = await import('../../src/render/models/foliage-shader.js');

test('building team cloth banners bind global WIND_UNIFORMS.uWind in shader compile', () => {
  const mat = teamMaterial('#d63a3a');
  const fakeShader = {
    uniforms: {},
    vertexShader: '#include <common>\n#include <begin_vertex>',
    fragmentShader: '#include <common>\n#include <color_fragment>\n#include <roughnessmap_fragment>\n#include <metalnessmap_fragment>\n#include <normal_fragment_maps>\n#include <emissivemap_fragment>\n#include <aomap_fragment>\n#include <clipping_planes_fragment>',
  };
  mat.onBeforeCompile(fakeShader);
  assert.equal(fakeShader.uniforms.uWind, WIND_UNIFORMS.uWind, 'team banner shares global wind uniform');
  assert.match(fakeShader.vertexShader, /uniform vec4 uWind;/);
  assert.match(fakeShader.vertexShader, /uWind\.x \* \(wave \+ lean\)/);
});

test('Titan Gate vortex shader includes multi-depth cosmic wisps and low-tier tone mapping cap', () => {
  const vm = vortexMaterial('#ffe89a', '#8c5cf6', '#1e1040');
  assert.match(vm.fragmentShader, /float wisps =/);
  assert.match(vm.fragmentShader, /float depth =/);
  assert.match(vm.fragmentShader, /#ifdef TONE_MAPPING/);
});
