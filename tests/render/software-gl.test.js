// Unit tests for software-WebGL detection, fenceSync pacing (src/render/software-gl.js)
// and live menu backdrop software-GL gating (src/ui/menu-live.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { isSoftwareGlString, isSoftwareGl, afterDraw } from '../../src/render/software-gl.js';
import { canRunLive } from '../../src/ui/menu-live.js';

test('isSoftwareGlString classifies software renderers and hardware GPUs accurately', () => {
  for (const s of [
    'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)',
    'Google SwiftShader',
    'llvmpipe (LLVM 15.0.7, 256 bits)',
    'Mesa softpipe',
    'Microsoft Basic Render Driver',
    'Apple Software Renderer',
  ]) {
    assert.equal(isSoftwareGlString(s), true, `expected software for: ${s}`);
  }
  for (const s of [
    'ANGLE (Apple, Apple M3 Pro, OpenGL 4.1)',
    'ANGLE (NVIDIA, NVIDIA GeForce RTX 4080 Direct3D11 vs_5_0 ps_5_0)',
    'AMD Radeon RX 7900 XTX',
    'Intel(R) Iris(R) Xe Graphics',
    '',
    null,
    undefined,
    42,
  ]) {
    assert.equal(isSoftwareGlString(s), false, `expected hardware/non-software for: ${String(s)}`);
  }
});

test('isSoftwareGl reads WEBGL_debug_renderer_info or RENDERER without throwing', () => {
  const swGl = {
    RENDERER: 0x1f01,
    getExtension: (n) => (n === 'WEBGL_debug_renderer_info' ? { UNMASKED_RENDERER_WEBGL: 0x9246 } : null),
    getParameter: (p) => (p === 0x9246 ? 'Google SwiftShader' : 'WebKit WebGL'),
  };
  const hwGl = {
    RENDERER: 0x1f01,
    getExtension: (n) => (n === 'WEBGL_debug_renderer_info' ? { UNMASKED_RENDERER_WEBGL: 0x9246 } : null),
    getParameter: (p) => (p === 0x9246 ? 'NVIDIA GeForce RTX 4070' : 'WebKit WebGL'),
  };
  const fallbackGl = {
    RENDERER: 0x1f01,
    getExtension: () => null,
    getParameter: () => 'llvmpipe',
  };
  assert.equal(isSoftwareGl(swGl), true);
  assert.equal(isSoftwareGl(hwGl), false);
  assert.equal(isSoftwareGl(fallbackGl), true);
  assert.equal(isSoftwareGl(null), false);
  assert.equal(isSoftwareGl({ getParameter: () => { throw new Error('boom'); } }), false);
});

test('afterDraw polls fenceSync until SIGNALED, deletes sync, and supports cancel', async () => {
  let polls = 0;
  let deleted = 0;
  let flushed = 0;
  const fakeSync = { id: 1 };
  const gl = {
    SYNC_GPU_COMMANDS_COMPLETE: 1,
    SYNC_STATUS: 2,
    UNSIGNALED: 3,
    SIGNALED: 4,
    fenceSync: () => fakeSync,
    flush: () => { flushed++; },
    getSyncParameter: () => (++polls < 2 ? 3 : 4),
    deleteSync: (s) => { if (s === fakeSync) deleted++; },
  };
  let fired = 0;
  await new Promise((resolve) => {
    afterDraw(gl, () => { fired++; resolve(); }, 5);
  });
  assert.equal(flushed, 1);
  assert.equal(polls, 2);
  assert.equal(deleted, 1);
  assert.equal(fired, 1);

  // Cancel before callback fires: must delete sync and never invoke callback
  let canceledFired = 0;
  let canceledDeleted = 0;
  const gl2 = {
    ...gl,
    getSyncParameter: () => 3, // stays unsignaled
    deleteSync: () => { canceledDeleted++; },
  };
  const cancel = afterDraw(gl2, () => { canceledFired++; }, 5);
  cancel();
  await new Promise((r) => setTimeout(r, 25));
  assert.equal(canceledDeleted, 1);
  assert.equal(canceledFired, 0);
});

test('canRunLive rejects software WebGL by default and honours allowSoftware override', () => {
  const makeDoc = (renderer) => {
    let lost = 0;
    return {
      get lost() { return lost; },
      createElement: () => ({
        getContext: (kind) => (kind === 'webgl2' ? {
          RENDERER: 1,
          getExtension: (n) => (n === 'WEBGL_debug_renderer_info' ? { UNMASKED_RENDERER_WEBGL: 2 } : n === 'WEBGL_lose_context' ? { loseContext: () => { lost++; } } : null),
          getParameter: (p) => (p === 2 ? renderer : 'WebGL'),
        } : null),
      }),
    };
  };
  const swDoc = makeDoc('Google SwiftShader');
  const hwDoc = makeDoc('Apple M2 Max');
  assert.equal(canRunLive(swDoc), false);
  assert.equal(swDoc.lost, 1);
  assert.equal(canRunLive(swDoc, { allowSoftware: true }), true);
  assert.equal(canRunLive(hwDoc), true);
  assert.equal(hwDoc.lost, 1);
});
