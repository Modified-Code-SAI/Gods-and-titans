// Living-world ambient wildlife (render only): flocks of soaring birds gliding
// over forests, hills, and coastlines with smooth GPU wing-flaps and natural
// banking orbits. One instanced draw call, zero per-frame CPU allocation,
// retreats in heavy rain/snow and deep night, disabled on Low quality.
import * as THREE from 'three';
import { FOW_UNIFORMS } from './fog.js';
import { WORLD_UNIFORMS } from './shading.js';
import { WIND_UNIFORMS } from './models/foliage-shader.js';

const COUNT = { low: 0, medium: 16, high: 28, ultra: 40 };

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (v) => {
  const t = clamp01(v);
  return t * t * (3 - 2 * t);
};

/**
 * Pure activity state for wildlife flocks given hour (0..24), weather, and optional Ascension Mutator.
 * Birds soar actively from dawn through dusk, thin out at night (except Blood Moon ravens, which circle boldly),
 * and shelter in heavy storms.
 */
export function wildlifeState(hour, weather, out = { activity: 0, alpha: 0, night: 0 }, mutatorId = null) {
  const h = Number.isFinite(hour) ? ((hour % 24) + 24) % 24 : 10;
  let night = 0;
  if (h >= 19.2) night = smooth((h - 19.2) / 1.6);
  else if (h <= 6.0) night = 1 - smooth((h - 4.8) / 1.2);
  const wet = weather ? Math.max(weather.rain || 0, weather.snow || 0) : 0;
  const calm = 1 - smooth((wet - 0.15) / 0.55);
  const bloodMoon = mutatorId === 'blood_moon';
  // Subtle owls/nightjars linger at low density at night; Blood Moon awakens bold circling raven flocks
  out.night = night;
  out.activity = clamp01((bloodMoon ? Math.max(0.72, 1 - 0.28 * night) : 1 - 0.72 * night) * calm);
  out.alpha = clamp01((bloodMoon ? Math.max(0.82, 0.92 - 0.1 * night) : 0.92 - 0.35 * night) * calm);
  return out;
}

/**
 * Sculpted low-poly gliding bird silhouette (12 triangles): slender body, tail fan,
 * swept two-segment wings with `aWing` (0 at torso -> 1 at wingtip, sign for left/right).
 */
function buildBirdGeometry() {
  const pos = [];
  const wing = []; // x = flap weight (0..1), y = left/right (-1/+1), z = shade tint (0.7..1.15)
  const addTri = (a, b, c, wa, wb, wc) => {
    pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    wing.push(wa[0], wa[1], wa[2], wb[0], wb[1], wb[2], wc[0], wc[1], wc[2]);
  };
  // Nose -> torso -> tail (forward is +Z, wings along +/-X)
  const nose = [0, 0.01, 0.28];
  const chestL = [-0.045, 0, 0.05];
  const chestR = [0.045, 0, 0.05];
  const hipL = [-0.032, 0, -0.14];
  const hipR = [0.032, 0, -0.14];
  const tailL = [-0.075, 0.005, -0.32];
  const tailR = [0.075, 0.005, -0.32];
  const body = [0, 0, 0.85];
  const tailS = [0.08, 0, 0.72];
  addTri(nose, chestL, chestR, [0, 0, 1.0], body, body);
  addTri(chestL, hipL, chestR, body, body, body);
  addTri(chestR, hipL, hipR, body, body, body);
  addTri(hipL, tailL, tailR, body, tailS, tailS);
  addTri(hipL, tailR, hipR, body, tailS, body);
  // Swept articulated wings (inner + outer tapered primaries)
  for (const s of [-1, 1]) {
    const shF = [s * 0.04, 0, 0.08];
    const shB = [s * 0.035, 0, -0.11];
    const midF = [s * 0.34, 0.03, 0.06];
    const midB = [s * 0.30, 0.015, -0.10];
    const tip = [s * 0.64, 0.05, -0.08];
    const w0 = [0, s, 0.88];
    const w1 = [0.48, s, 1.02];
    const w2 = [1.0, s, 0.74]; // darker primary wingtips
    if (s > 0) {
      addTri(shF, midB, midF, w0, w1, w1);
      addTri(shF, shB, midB, w0, w0, w1);
      addTri(midF, midB, tip, w1, w1, w2);
    } else {
      addTri(shF, midF, midB, w0, w1, w1);
      addTri(shF, midB, shB, w0, w1, w0);
      addTri(midF, tip, midB, w1, w2, w1);
    }
  }
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('aWing', new THREE.Float32BufferAttribute(wing, 3));
  return geo;
}

const BIRD_VS = /* glsl */ `
attribute vec3 aWing;
attribute vec4 aFlock; // x, z normalized home (0..1), y = orbit radius (0..1), w = rank/phase (0..1)
uniform vec3 uCenter;
uniform float uSpan;
uniform float uTime;
uniform float uActivity;
uniform float uScale;
uniform vec4 uWind;
varying float vShade;
varying float vFade;
varying vec2 vWorldXZ;
void main() {
  if ( aFlock.w > uActivity ) {
    gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );
    return;
  }
  float seed = aFlock.w;
  float phase = seed * 6.283185 + aFlock.x * 11.3 + aFlock.y * 7.1;
  float dirSign = fract( seed * 17.3 ) > 0.5 ? 1.0 : -1.0;
  float angSpeed = ( 0.16 + 0.14 * aFlock.z ) * dirSign;
  float theta = uTime * angSpeed + phase;
  float orbitR = 5.5 + aFlock.z * 9.5;
  // Slowly drifting flock anchor coupled to the unified world wind vector
  vec2 drift = ( vec2( 0.42, 0.18 ) + uWind.xy * ( 0.24 * clamp( uWind.z, 0.4, 2.0 ) ) ) * uTime;
  vec2 anchor = aFlock.xy * uSpan + drift;
  vec2 homeXZ = uCenter.xz + ( fract( ( anchor - uCenter.xz ) / uSpan + 0.5 ) - 0.5 ) * uSpan;
  vec2 xz = homeXZ + vec2( cos( theta ), sin( theta ) ) * orbitR;
  // Heading tangent to the circular glide path
  vec2 vel = vec2( -sin( theta ), cos( theta ) ) * dirSign;
  float yaw = atan( vel.x, vel.y );
  float bank = -0.26 * dirSign;
  // Intermittent glide/flap cycle: 3-4 crisp wingbeats followed by a graceful soaring glide
  float glideCycle = smoothstep( 0.15, 0.65, sin( uTime * 0.65 + phase * 1.7 ) );
  float flap = sin( uTime * ( 6.8 + 2.4 * aFlock.z ) + phase * 3.0 ) * ( 0.22 + 0.78 * glideCycle );
  vec3 p = position * uScale * ( 0.78 + 0.44 * fract( seed * 9.7 ) );
  // Articulated wing bend (quadratic upward/downward arch)
  float w = aWing.x;
  p.y += flap * ( w * 0.24 + w * w * 0.16 );
  p.x -= aWing.y * abs( flap ) * w * w * 0.08;
  // Bank around local forward (+Z)
  float cb = cos( bank );
  float sb = sin( bank );
  p.xy = vec2( p.x * cb - p.y * sb, p.x * sb + p.y * cb );
  // Rotate around Y to face velocity
  float cy = cos( yaw );
  float sy = sin( yaw );
  vec3 rp = vec3( p.x * cy + p.z * sy, p.y, -p.x * sy + p.z * cy );
  float alt = 6.2 + aFlock.z * 5.8 + sin( uTime * 0.45 + phase ) * 0.9;
  vec3 worldP = vec3( xz.x, uCenter.y + alt, xz.y ) + rp;
  vWorldXZ = xz;
  vShade = aWing.z * ( 0.85 + 0.2 * flap * w );
  vec2 off = ( xz - uCenter.xz ) / ( uSpan * 0.5 );
  vFade = 1.0 - smoothstep( 0.58, 1.0, length( off ) );
  gl_Position = projectionMatrix * viewMatrix * vec4( worldP, 1.0 );
}`;

const BIRD_FS = /* glsl */ `
uniform vec3 uColor;
uniform vec3 uSunColor;
uniform vec3 uSkyAmbient;
uniform float uAlpha;
uniform sampler2D uFowTex;
uniform vec4 uFowSize;
varying float vShade;
varying float vFade;
varying vec2 vWorldXZ;
void main() {
  float fow = smoothstep( 0.12, 0.6, texture2D( uFowTex, vWorldXZ * uFowSize.zw ).r );
  float a = vFade * uAlpha * fow;
  if ( a < 0.02 ) discard;
  vec3 light = uSkyAmbient * 0.55 + uSunColor * 0.22;
  vec3 col = uColor * vShade * max( vec3( 0.08 ), light );
  gl_FragColor = vec4( col, a );
}`;

const _wState = { activity: 0, alpha: 0, night: 0 };

/** Soaring wildlife flocks over the battlefield. Single draw call, zero per-frame allocations. */
export class WildlifeLayer {
  constructor(parent, { quality = 'medium', landscape = 'classic' } = {}) {
    this.max = COUNT.ultra;
    this.quality = quality;
    this.landscape = landscape;
    const geo = buildBirdGeometry();
    const seeds = new Float32Array(this.max * 4);
    let s = 91827;
    const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
    // Cluster birds loosely in small gliding flocks of 3-4 for natural sky rhythm
    for (let i = 0; i < this.max; i++) {
      const group = Math.floor(i / 3);
      let gx = ((group * 0.371 + 0.13) % 1);
      let gz = ((group * 0.619 + 0.29) % 1);
      seeds[i * 4] = (gx + (rnd() - 0.5) * 0.12 + 1) % 1;
      seeds[i * 4 + 1] = (gz + (rnd() - 0.5) * 0.12 + 1) % 1;
      seeds[i * 4 + 2] = rnd();
      seeds[i * 4 + 3] = (i + 0.5) / this.max;
    }
    geo.setAttribute('aFlock', new THREE.InstancedBufferAttribute(seeds, 4));
    geo.instanceCount = COUNT[quality] ?? COUNT.medium;
    // Coastal/island landscapes get pale sea-gulls; highlands/forests get warm bronze-slate hawks
    const coastal = landscape === 'islands' || landscape === 'rivers';
    this.dayColor = new THREE.Color(coastal ? '#e8e4d8' : '#3a342e');
    this.nightColor = new THREE.Color('#8ea8cc');
    this.ravenColor = new THREE.Color('#5a1e24');
    this.emberColor = new THREE.Color('#8c4e2a');
    this.uniforms = {
      uCenter: { value: new THREE.Vector3() },
      uSpan: { value: 64 },
      uTime: { value: 0 },
      uActivity: { value: 0 },
      uScale: { value: 0.72 },
      uWind: WIND_UNIFORMS.uWind,
      uColor: { value: this.dayColor.clone() },
      uSunColor: WORLD_UNIFORMS.uSunColor,
      uSkyAmbient: WORLD_UNIFORMS.uSkyAmbient,
      uAlpha: { value: 0.9 },
      uFowTex: FOW_UNIFORMS.uFowTex,
      uFowSize: FOW_UNIFORMS.uFowSize,
    };
    this.material = new THREE.ShaderMaterial({
      vertexShader: BIRD_VS,
      fragmentShader: BIRD_FS,
      uniforms: this.uniforms,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      forceSinglePass: true,
    });
    this.material.name = 'wildlife-birds';
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.name = 'wildlife-birds';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 4;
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

  update(hour, weather, center, distance, time, mutatorId = null) {
    if (this.disposed) return;
    const count = this.mesh.geometry.instanceCount;
    if (count <= 0) {
      this.mesh.visible = false;
      return;
    }
    const far = 1 - smooth((distance - 50) / 36);
    const st = wildlifeState(hour, weather, _wState, mutatorId);
    const alpha = st.alpha * far;
    this.mesh.visible = alpha > 0.03 && st.activity > 0.02;
    if (!this.mesh.visible) return;
    const U = this.uniforms;
    U.uCenter.value.set(center.x, center.y, center.z);
    U.uSpan.value = Math.min(82, Math.max(46, distance * 1.85));
    U.uTime.value = time;
    U.uActivity.value = st.activity * (count / this.max);
    U.uAlpha.value = alpha;
    if (mutatorId === 'blood_moon') U.uColor.value.copy(this.ravenColor);
    else if (mutatorId === 'wrath_titans') U.uColor.value.copy(this.emberColor);
    else U.uColor.value.copy(this.dayColor).lerp(this.nightColor, st.night);
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
