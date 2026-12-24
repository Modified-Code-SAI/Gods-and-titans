// Ambient living-world particles (render only): warm golden sunlit pollen / dust
// motes by day, softly glowing twinkling fireflies at dusk and night. One instanced
// draw call moved entirely on the GPU, zero per-frame CPU allocation, disabled on Low.
import * as THREE from 'three';
import { FOW_UNIFORMS } from './fog.js';
import { WIND_UNIFORMS } from './models/foliage-shader.js';

const COUNT = { low: 0, medium: 90, high: 160, ultra: 240 };

/** Per-landscape biome mood profiles for day pollen/dust/mist and night fireflies/wisps. */
export const LANDSCAPE_MOTE_PROFILES = Object.freeze({
  classic: {
    dayA: [1.0, 0.93, 0.74], dayB: [1.0, 0.86, 0.56],
    nightA: [0.98, 0.82, 0.32], nightB: [0.78, 0.96, 0.40],
    drift: 1.0, density: 1.0,
  },
  forest: {
    dayA: [0.96, 0.98, 0.68], dayB: [0.74, 0.96, 0.62],
    nightA: [0.68, 1.0, 0.50], nightB: [1.0, 0.90, 0.42],
    drift: 0.78, density: 1.18,
  },
  highlands: {
    dayA: [0.96, 0.94, 0.86], dayB: [0.78, 0.90, 1.0],
    nightA: [0.64, 0.90, 1.0], nightB: [1.0, 0.88, 0.58],
    drift: 1.42, density: 0.95,
  },
  rivers: {
    dayA: [0.94, 0.98, 0.86], dayB: [0.70, 0.96, 0.94],
    nightA: [0.58, 0.98, 0.86], nightB: [0.98, 0.88, 0.46],
    drift: 0.92, density: 1.08,
  },
  islands: {
    dayA: [1.0, 0.95, 0.80], dayB: [1.0, 0.84, 0.66],
    nightA: [0.52, 0.96, 1.0], nightB: [1.0, 0.86, 0.44],
    drift: 1.22, density: 1.04,
  },
});

/** Mutator-specific ambient particle palettes (crimson embers, volcanic sparks, arcane wisps). */
export const MUTATOR_MOTE_PROFILES = Object.freeze({
  blood_moon: { a: [1.65, 0.44, 0.28], b: [1.55, 0.74, 0.26], drift: 1.28, density: 1.35 },
  wrath_titans: { a: [1.55, 0.72, 0.26], b: [1.45, 0.4, 0.18], drift: 1.35, density: 1.28 },
  oracle_storm: { a: [1.18, 0.74, 1.55], b: [1.48, 1.24, 0.62], drift: 1.05, density: 1.24 },
});

/** Resolve linear RGB colors (colorA, colorB) and drift/density scales for a landscape, night factor (0..1), and optional mutator. */
export function ambientPalette(landscape, night, out = { a: [1, 1, 1], b: [1, 1, 1], drift: 1, density: 1 }, mutatorId = null) {
  const mut = mutatorId ? MUTATOR_MOTE_PROFILES[mutatorId] : null;
  if (mut) {
    for (let i = 0; i < 3; i++) {
      out.a[i] = mut.a[i];
      out.b[i] = mut.b[i];
    }
    out.drift = mut.drift;
    out.density = mut.density;
    return out;
  }
  const p = LANDSCAPE_MOTE_PROFILES[landscape] || LANDSCAPE_MOTE_PROFILES.classic;
  const n = clamp01(night);
  const boost = 1 + 0.55 * n;
  for (let i = 0; i < 3; i++) {
    out.a[i] = (p.dayA[i] + (p.nightA[i] - p.dayA[i]) * n) * boost;
    out.b[i] = (p.dayB[i] + (p.nightB[i] - p.dayB[i]) * n) * boost;
  }
  out.drift = p.drift;
  out.density = p.density;
  return out;
}

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (v) => {
  const t = clamp01(v);
  return t * t * (3 - 2 * t);
};

/**
 * Pure atmosphere mapping for ambient motes at a given 24-hour clock and weather.
 * @param {number} hour 0..24
 * @param {{ rain?: number, snow?: number, mist?: number } | null} weather
 * @param {{ density: number, night: number, alpha: number }} [out]
 * @returns {{ density: number, night: number, alpha: number }}
 */
export function ambientState(hour, weather, out = { density: 0, night: 0, alpha: 0 }) {
  const h = Number.isFinite(hour) ? ((hour % 24) + 24) % 24 : 10;
  // Night/dusk firefly factor: 1 during night (19.5..5.0), smoothly ramping across dusk (17.5..19.5) and dawn (5.0..7.0)
  let night = 0;
  if (h >= 17.5) night = smooth((h - 17.5) / 2.0);
  else if (h <= 7.0) night = 1 - smooth((h - 5.0) / 2.0);

  const wet = weather ? Math.max(weather.rain || 0, weather.snow || 0) : 0;
  const dryFactor = 1 - smooth((wet - 0.12) / 0.6);
  // Slightly sparser at noon, richer during golden hours and night firefly hours
  const goldenBoost = (1 - smooth(Math.abs(h - 8.5) / 3.0)) * 0.25 + (1 - smooth(Math.abs(h - 17.8) / 2.2)) * 0.3;
  out.density = clamp01((0.68 + 0.32 * night + goldenBoost) * dryFactor);
  out.night = night;
  out.alpha = (0.34 + 0.46 * night) * dryFactor;
  return out;
}

const VS = `
attribute vec4 aSeed; // x, z wrap home (0..1), height phase (0..1), thin rank (0..1)
uniform vec3 uCenter;
uniform float uBox;
uniform float uHeight;
uniform float uTime;
uniform float uDensity;
uniform float uNight;
uniform float uSize;
uniform float uDrift;
uniform vec4 uWind;
varying vec2 vUv;
varying float vFade;
varying float vTwinkle;
varying float vSeed;
varying vec2 vWorldXZ;
void main() {
  vUv = position.xy;
  vSeed = aSeed.z;
  if ( aSeed.w > uDensity ) {
    gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );
    return;
  }
  float t = uTime;
  // gentle wind drift by day (coupled to global wind direction & gusts); lazy breeze at night
  float gust = max( 0.35, uWind.z );
  vec2 dayDrift = uWind.xy * ( 0.28 + 0.24 * gust ) * uDrift;
  vec2 nightDrift = uWind.xy * ( 0.06 + 0.05 * gust ) * ( 0.6 + 0.4 * uDrift );
  vec2 drift = mix( dayDrift, nightDrift, uNight );
  vec2 home = aSeed.xy * uBox + drift * t;
  vec2 xz = uCenter.xz + ( fract( ( home - uCenter.xz ) / uBox + 0.5 ) - 0.5 ) * uBox;
  float phase = aSeed.z * 6.283185 + aSeed.x * 13.7;
  float wander = mix( 0.45, 1.15, uNight );
  xz.x += sin( t * ( 0.42 + 0.35 * aSeed.z ) + phase ) * wander;
  xz.y += cos( t * ( 0.36 + 0.32 * aSeed.y ) + phase * 1.3 ) * wander;
  vWorldXZ = xz;
  // hover low above the ground (fireflies hug meadows and treetops; sun motes float a little higher)
  float hBand = mix( uHeight, uHeight * 0.55, uNight );
  float y = 0.45 + fract( aSeed.z + t * ( 0.018 + 0.012 * aSeed.x ) * ( 1.0 - 0.5 * uNight ) ) * hBand;
  y += sin( t * ( 0.85 + 0.6 * aSeed.y ) + phase ) * mix( 0.25, 0.42, uNight );
  vec3 p = vec3( xz.x, uCenter.y + y, xz.y );
  vec4 mv = modelViewMatrix * vec4( p, 1.0 );
  // fireflies blink organically with quiet pauses; sun motes shimmer softly
  float pulse = 0.5 + 0.5 * sin( t * ( 1.4 + 2.2 * aSeed.z ) + phase * 2.1 );
  float fireflyBlink = smoothstep( 0.18, 0.92, pulse );
  vTwinkle = mix( 0.55 + 0.45 * pulse, 0.12 + 0.88 * fireflyBlink * fireflyBlink, uNight );
  float sz = uSize * ( 0.56 + 0.48 * aSeed.z ) * mix( 0.92, 1.06, uNight ) * ( 0.72 + 0.28 * vTwinkle );
  mv.xy += ( position.xy - 0.5 ) * 2.0 * sz;
  vec2 off = ( xz - uCenter.xz ) / ( uBox * 0.5 );
  float edgeFade = 1.0 - smoothstep( 0.55, 1.0, length( off ) );
  float nearFade = smoothstep( 6.5, 13.5, -mv.z );
  vFade = edgeFade * nearFade;
  gl_Position = projectionMatrix * mv;
}`;

const FS = `
uniform vec3 uColorA;
uniform vec3 uColorB;
uniform float uAlpha;
uniform sampler2D uFowTex;
uniform vec4 uFowSize;
varying vec2 vUv;
varying float vFade;
varying float vTwinkle;
varying float vSeed;
varying vec2 vWorldXZ;
void main() {
  float r = length( vUv - 0.5 ) * 2.0;
  if ( r > 1.0 ) discard;
  float fow = smoothstep( 0.1, 0.55, texture2D( uFowTex, vWorldXZ * uFowSize.zw ).r );
  if ( fow < 0.01 ) discard;
  float core = 1.0 - smoothstep( 0.0, 0.42, r );
  float halo = ( 1.0 - smoothstep( 0.18, 1.0, r ) ) * 0.55;
  float shape = clamp( core + halo, 0.0, 1.0 );
  float a = shape * vFade * vTwinkle * uAlpha * fow;
  if ( a < 0.004 ) discard;
  vec3 tint = mix( uColorA, uColorB, fract( vSeed * 3.7 ) );
  vec3 col = mix( tint, vec3( 1.0, 0.98, 0.9 ), core * 0.55 );
  gl_FragColor = vec4( col, a );
}`;

const _state = { density: 0, night: 0, alpha: 0 };
const _pal = { a: [1, 1, 1], b: [1, 1, 1], drift: 1, density: 1 };

/** Drifting sunlit dust/pollen motes by day and twinkling fireflies at dusk/night. One draw call, zero CPU allocation. */
export class AmbientMotesLayer {
  constructor(parent, { quality = 'medium', landscape = 'classic' } = {}) {
    this.max = COUNT.ultra;
    this.quality = quality;
    this.landscape = LANDSCAPE_MOTE_PROFILES[landscape] ? landscape : 'classic';
    const quad = new THREE.InstancedBufferGeometry();
    quad.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0], 3));
    quad.setIndex([0, 1, 2, 0, 2, 3]);
    const seeds = new Float32Array(this.max * 4);
    let s = 48271;
    const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < this.max; i++) {
      seeds[i * 4] = rnd();
      seeds[i * 4 + 1] = rnd();
      seeds[i * 4 + 2] = rnd();
      seeds[i * 4 + 3] = (i + 0.5) / this.max;
    }
    quad.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 4));
    quad.instanceCount = COUNT[quality] ?? COUNT.medium;
    this.uniforms = {
      uCenter: { value: new THREE.Vector3() },
      uBox: { value: 38 },
      uHeight: { value: 7.5 },
      uTime: { value: 0 },
      uDensity: { value: 0 },
      uNight: { value: 0 },
      uSize: { value: 0.11 },
      uDrift: { value: 1 },
      uWind: WIND_UNIFORMS.uWind,
      uColorA: { value: new THREE.Color(1.0, 0.91, 0.68) },
      uColorB: { value: new THREE.Color(1.0, 0.82, 0.45) },
      uAlpha: { value: 0.4 },
      uFowTex: FOW_UNIFORMS.uFowTex,
      uFowSize: FOW_UNIFORMS.uFowSize,
    };
    this.material = new THREE.ShaderMaterial({
      vertexShader: VS,
      fragmentShader: FS,
      uniforms: this.uniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.material.name = 'ambient-motes';
    this.mesh = new THREE.Mesh(quad, this.material);
    this.mesh.name = 'ambient-motes';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 6;
    this.mesh.visible = false;
    parent.add(this.mesh);
    this.disposed = false;
  }

  setQuality(q) {
    this.quality = q;
    const count = COUNT[q] ?? COUNT.medium;
    this.mesh.geometry.instanceCount = count;
    if (count === 0) this.mesh.visible = false;
  }

  /**
   * @param {number} hour 0..24 from Atmosphere
   * @param {{ rain?: number, snow?: number, mist?: number } | null} weather
   * @param {{ x: number, y: number, z: number }} center camera target in world space
   * @param {number} distance camera zoom distance
   * @param {number} time seconds
   */
  update(hour, weather, center, distance, time, mutatorId = null) {
    if (this.disposed) return;
    const count = this.mesh.geometry.instanceCount;
    if (count <= 0) {
      this.mesh.visible = false;
      return;
    }
    const far = 1 - smooth((distance - 38) / 32);
    const st = ambientState(hour, weather, _state);
    const visAlpha = st.alpha * far;
    this.mesh.visible = visAlpha > 0.015 && st.density > 0.01;
    if (!this.mesh.visible) return;

    const U = this.uniforms;
    const pal = ambientPalette(this.landscape, st.night, _pal, mutatorId);
    U.uCenter.value.set(center.x, center.y, center.z);
    U.uBox.value = Math.min(54, Math.max(24, distance * 1.25));
    U.uHeight.value = Math.min(10, Math.max(5.5, distance * 0.25));
    U.uTime.value = time;
    U.uDensity.value = Math.min(1, st.density * pal.density) * (count / this.max);
    U.uNight.value = st.night;
    U.uSize.value = 0.044 + Math.min(0.028, distance * 0.00072);
    U.uDrift.value = pal.drift;
    U.uAlpha.value = visAlpha;

    // Biome-tuned day motes (pollen, mist, alpine shimmer) and night fireflies / willow-wisps
    U.uColorA.value.setRGB(pal.a[0], pal.a[1], pal.a[2]);
    U.uColorB.value.setRGB(pal.b[0], pal.b[1], pal.b[2]);
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
