// Software-WebGL detection and fenceSync frame pacing (SwiftShader, llvmpipe,
// WARP, laptops without hardware acceleration). Used purely for frame pacing so
// software-rendered frames never starve browser input or compositing; scene
// content, layout, and gameplay logic stay identical to hardware GPUs.

const SOFTWARE_RE = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i;

/** Pure classifier for a WebGL renderer string. */
export function isSoftwareGlString(gpu) {
  return typeof gpu === 'string' && SOFTWARE_RE.test(gpu);
}

/**
 * True when the given WebGL2 context is software-rasterised.
 * Never creates or loses a throwaway WebGL context (which can stall software
 * ANGLE compositors); pass an already-created rendering context.
 * @param {WebGL2RenderingContext|null|undefined} gl
 */
export function isSoftwareGl(gl) {
  if (!gl || typeof gl.getParameter !== 'function') return false;
  try {
    const ext = typeof gl.getExtension === 'function' ? gl.getExtension('WEBGL_debug_renderer_info') : null;
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    return isSoftwareGlString(gpu);
  } catch {
    return false;
  }
}

/**
 * Wait until the queued WebGL2 commands finish drawing, then pause `pauseMs`
 * before invoking `cb`. Returns a cancel function that frees the fence sync
 * and clears any pending timer.
 * @param {WebGL2RenderingContext|null|undefined} gl
 * @param {() => void} cb
 * @param {number} [pauseMs]
 * @returns {() => void}
 */
export function afterDraw(gl, cb, pauseMs = 80) {
  let done = false;
  let timer = 0;
  let sync = null;
  const finish = () => {
    if (sync && gl && typeof gl.deleteSync === 'function') {
      try { gl.deleteSync(sync); } catch { /* ignore */ }
      sync = null;
    }
  };
  const cancel = () => {
    done = true;
    clearTimeout(timer);
    finish();
  };
  if (gl && typeof gl.fenceSync === 'function' && typeof gl.getSyncParameter === 'function') {
    try {
      sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      if (typeof gl.flush === 'function') gl.flush();
    } catch {
      sync = null;
    }
  }
  if (!sync) {
    timer = setTimeout(() => { if (!done) cb(); }, pauseMs);
    return cancel;
  }
  const poll = () => {
    if (done) return;
    let state = gl.SIGNALED;
    try {
      state = gl.getSyncParameter(sync, gl.SYNC_STATUS);
    } catch {
      state = gl.SIGNALED;
    }
    if (state === gl.UNSIGNALED) {
      timer = setTimeout(poll, 5);
    } else {
      finish();
      timer = setTimeout(() => { if (!done) cb(); }, pauseMs);
    }
  };
  timer = setTimeout(poll, 5);
  return cancel;
}
