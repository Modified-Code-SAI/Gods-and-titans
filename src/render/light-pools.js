// Multiplicative Gaussian ground light pools (render only): soft, zero-edge
// pools of warm hearth/lantern light around finished buildings at dusk and night,
// radiant pools under Titan Gates, Sacred Sites, and gold mines. Uses multiplicative
// CustomBlending (dst * (1 + rgb)) with a Gaussian falloff tapered smoothly to
// exact 0 at r = 1.0 (df/dr = 0) so pools never show hard circular disc borders,
// even on Low quality where dynamic shadows and bloom are disabled.
import * as THREE from 'three';
import { FOW_UNIFORMS, FOW_PARS_FRAGMENT } from './fog.js';

const UP = new THREE.Vector3(0, 1, 0);
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();

/**
 * Clean-room radial falloff for multiplicative ground light pools (r = dist / radius).
 * Guaranteed properties: f(0) = 1, f(r >= 1) = 0 with zero slope at r = 1, strictly monotone.
 * @param {number} r normalized radius >= 0
 * @param {number} [sigma] Gaussian width (0.36..0.48)
 */
export function lightPoolFalloff(r, sigma = 0.42) {
  if (!(r > 0)) return 1;
  if (r >= 1) return 0;
  const g = Math.exp(-(r * r) / (2 * sigma * sigma));
  const u = Math.max(0, Math.min(1, (r - 0.5) / 0.5));
  const taper = 1 - u * u * (3 - 2 * u);
  return g * taper;
}

const POOL_VS = /* glsl */ `
attribute vec2 aPool; // x = intensity, y = flicker phase
varying vec2 vUv;
varying vec3 vCol;
varying vec2 vPool;
varying vec2 vWorldXZ;
void main() {
  vUv = uv * 2.0 - 1.0;
  vCol = instanceColor;
  vPool = aPool;
  vec4 wp = modelMatrix * instanceMatrix * vec4( position, 1.0 );
  vWorldXZ = wp.xz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

const POOL_FS = /* glsl */ `
uniform float uTime;
varying vec2 vUv;
varying vec3 vCol;
varying vec2 vPool;
varying vec2 vWorldXZ;
${FOW_PARS_FRAGMENT.replace('varying vec2 vFowXZ;', '')}
void main() {
  float r = length( vUv );
  if ( r >= 1.0 ) discard;
  float fow = fowFactor( vWorldXZ );
  if ( fow < 0.08 ) discard;
  float sigma = 0.42;
  float gauss = exp( -( r * r ) / ( 2.0 * sigma * sigma ) );
  // strictly ascending smoothstep inverted via (1.0 - smoothstep) -> zero edge slope at r = 1
  float taper = 1.0 - smoothstep( 0.5, 1.0, r );
  // gentle incommensurate dual-sine hearth breath (<= 2.5 Hz, no strobe)
  float flick = vPool.y > 0.0 ? ( 0.93 + 0.045 * sin( uTime * 3.1 + vPool.y ) + 0.025 * sin( uTime * 6.7 + vPool.y * 1.9 ) ) : 1.0;
  float w = gauss * taper * vPool.x * flick * smoothstep( 0.08, 0.65, fow );
  if ( w < 0.003 ) discard;
  gl_FragColor = vec4( vCol * w, 1.0 );
}`;

export const ELEMENT_POOL_COLORS = Object.freeze({
  fire: new THREE.Color(1.0, 0.45, 0.14),
  lightning: new THREE.Color(0.45, 0.78, 1.0),
  holy: new THREE.Color(1.0, 0.85, 0.36),
  dark: new THREE.Color(0.68, 0.32, 0.96),
  ice: new THREE.Color(0.55, 0.88, 1.0),
  nature: new THREE.Color(0.42, 0.94, 0.48),
  arcane: new THREE.Color(0.74, 0.56, 1.0),
  poison: new THREE.Color(0.56, 0.92, 0.24),
  physical: new THREE.Color(0.95, 0.78, 0.52),
});

/** Instanced multiplicative ground light pools (one draw call, zero per-frame allocations). */
export class LightPoolLayer {
  constructor(parent, max = 128) {
    this.max = max;
    this.pulses = Array.from({ length: 24 }, () => ({ active: false, x: 0, y: 0, z: 0, r: 1, col: new THREE.Color(1, 1, 1), amp: 0, age: 0, dur: 0.5 }));
    this.pulseCursor = 0;
    const geo = new THREE.PlaneGeometry(2, 2);
    geo.rotateX(-Math.PI / 2);
    this.aPool = new THREE.InstancedBufferAttribute(new Float32Array(max * 2), 2);
    this.aPool.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aPool', this.aPool);
    this.uniforms = {
      uTime: { value: 0 },
      uFowTex: FOW_UNIFORMS.uFowTex,
      uFowSize: FOW_UNIFORMS.uFowSize,
      uFowPow: FOW_UNIFORMS.uFowPow,
      uFowNoise: FOW_UNIFORMS.uFowNoise,
      uFowTime: FOW_UNIFORMS.uFowTime,
      uFowWind: FOW_UNIFORMS.uFowWind,
      uFowSky: FOW_UNIFORMS.uFowSky,
    };
    this.material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: POOL_VS,
      fragmentShader: POOL_FS,
      transparent: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.DstColorFactor,
      blendDst: THREE.OneFactor,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    this.material.name = 'light-pools';
    this.mesh = new THREE.InstancedMesh(geo, this.material, max);
    this.mesh.name = 'ground-light-pools';
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.setColorAt(0, new THREE.Color(1, 1, 1));
    this.mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    parent.add(this.mesh);
    this.n = 0;
  }

  begin(time) {
    this.n = 0;
    this.uniforms.uTime.value = time;
  }

  /**
   * Queue one soft multiplicative light pool on the ground.
   * @param {number} x world X
   * @param {number} y world Y (ground + small lift)
   * @param {number} z world Z
   * @param {number} radius world radius
   * @param {THREE.Color} color linear RGB tint
   * @param {number} intensity multiplier (0.15..1.6)
   * @param {number} [phase] >0 enables subtle hearth flicker
   */
  add(x, y, z, radius, color, intensity, phase = 0) {
    if (this.n >= this.max || !(intensity > 0.005) || !(radius > 0.1)) return;
    const i = this.n++;
    _q.identity();
    _p.set(x, y, z);
    _s.set(radius, 1, radius);
    _m.compose(_p, _q, _s);
    this.mesh.setMatrixAt(i, _m);
    this.mesh.setColorAt(i, color);
    this.aPool.array[i * 2] = intensity;
    this.aPool.array[i * 2 + 1] = phase;
  }

  /** Queue a decaying transient ground light pulse (spell impacts, god summons, level-ups). Zero GC. */
  addPulse(x, y, z, radius, color, intensity = 0.75, duration = 0.55) {
    if (!(radius > 0.1) || !(intensity > 0.01) || !(duration > 0.05)) return;
    const slot = this.pulses[this.pulseCursor++ % this.pulses.length];
    slot.active = true;
    slot.x = x;
    slot.y = y;
    slot.z = z;
    slot.r = radius;
    slot.col.copy(color || ELEMENT_POOL_COLORS.holy);
    slot.amp = intensity;
    slot.age = 0;
    slot.dur = duration;
  }

  /** Step and queue all active transient pulses into the current frame's instance batch. */
  flushPulses(dt) {
    const step = Math.max(0, Math.min(0.1, dt || 0));
    for (let i = 0; i < this.pulses.length; i++) {
      const p = this.pulses[i];
      if (!p.active) continue;
      p.age += step;
      if (p.age >= p.dur) {
        p.active = false;
        continue;
      }
      const k = 1 - p.age / p.dur;
      const expand = 0.85 + 0.35 * (p.age / p.dur);
      this.add(p.x, p.y, p.z, p.r * expand, p.col, p.amp * k * k, 0);
    }
  }

  end() {
    this.mesh.count = this.n;
    if (this.n > 0) {
      this.mesh.instanceMatrix.clearUpdateRanges();
      this.mesh.instanceMatrix.addUpdateRange(0, this.n * 16);
      this.mesh.instanceMatrix.needsUpdate = true;
      this.mesh.instanceColor.clearUpdateRanges();
      this.mesh.instanceColor.addUpdateRange(0, this.n * 3);
      this.mesh.instanceColor.needsUpdate = true;
      this.aPool.clearUpdateRanges();
      this.aPool.addUpdateRange(0, this.n * 2);
      this.aPool.needsUpdate = true;
    }
  }

  dispose() {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.material.dispose();
    this.mesh.dispose();
  }
}

export { UP as _LIGHT_POOL_UP };
