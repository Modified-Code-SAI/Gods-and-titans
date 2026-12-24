// Relics in the 3D view (DESIGN 5.15): a glowing jewel in a gold ring, tinted by its relic, spinning
// over the ground under a pale beam of light while it is guarded or lies free (so a camp worth
// clearing reads from afar), smaller over the head of the Worshipper or god that carries it, and
// floating over the Temple where it rests. One small group per relic (a map has a handful).
import * as THREE from 'three';
import { getRelic } from '../data/relics.js';
import { patchWorldMaterial } from './shading.js';
import { patchFowObject } from './fog.js';

const BEAM_HEIGHT = 6;
const GROUND_LIFT = 0.65; // the jewel's height over the ground while it lies there
const HEAD_GAP = 0.45; // over a carrier's head
const TEMPLE_GAP = 0.9; // over a Temple's roof

const RELIC_BEAM_VS = /* glsl */ `
varying vec2 vUv;
varying vec3 vNormV;
varying vec3 vViewPos;
void main() {
  vUv = uv;
  vec4 mv = modelViewMatrix * vec4( position, 1.0 );
  vViewPos = -mv.xyz;
  vNormV = normalize( normalMatrix * normal );
  gl_Position = projectionMatrix * mv;
}`;

const RELIC_BEAM_FS = /* glsl */ `
uniform vec3 uColor;
uniform float uTime;
uniform float uOpacity;
varying vec2 vUv;
varying vec3 vNormV;
varying vec3 vViewPos;
void main() {
  float vFade = smoothstep( 0.0, 0.16, vUv.y ) * pow( max( 0.0, 1.0 - vUv.y ), 1.75 );
  float fres = abs( dot( normalize( vNormV ), normalize( vViewPos ) ) );
  float edge = pow( clamp( fres, 0.0, 1.0 ), 1.4 );
  float bands = 0.76 + 0.24 * sin( vUv.y * 18.0 - uTime * 3.0 );
  float shimmer = 0.86 + 0.14 * sin( vUv.x * 18.84955 + uTime * 1.6 );
  float alpha = vFade * edge * bands * shimmer * uOpacity;
  vec3 col = mix( uColor, vec3( 1.0, 0.98, 0.88 ), ( 1.0 - vUv.y ) * 0.42 );
  gl_FragColor = vec4( col, alpha );
  #include <colorspace_fragment>
}`;

const RELIC_HALO_VS = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv * 2.0 - 1.0;
  gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
}`;

const RELIC_HALO_FS = /* glsl */ `
uniform vec3 uColor;
uniform float uTime;
uniform float uOpacity;
varying vec2 vUv;
void main() {
  float r = length( vUv );
  if ( r > 1.0 ) discard;
  float outerRing = ( 1.0 - smoothstep( 0.72, 0.86, r ) ) * smoothstep( 0.62, 0.72, r );
  float innerRing = ( 1.0 - smoothstep( 0.44, 0.52, r ) ) * smoothstep( 0.38, 0.44, r ) * 0.7;
  float ang = atan( vUv.y, vUv.x ) - uTime * 0.55;
  float ticks = smoothstep( 0.45, 0.85, cos( ang * 8.0 ) ) * ( 1.0 - smoothstep( 0.70, 0.92, r ) ) * smoothstep( 0.50, 0.64, r );
  float pool = ( 1.0 - smoothstep( 0.0, 0.95, r ) ) * 0.42;
  float breath = 0.88 + 0.12 * sin( uTime * 2.6 );
  float alpha = clamp( ( outerRing * 0.95 + innerRing + ticks * 0.8 + pool ) * breath * ( uOpacity * 1.65 ), 0.0, 0.92 );
  if ( alpha < 0.005 ) discard;
  vec3 col = mix( uColor, vec3( 1.0, 0.96, 0.80 ), clamp( outerRing * 0.45 + ticks * 0.6, 0.0, 1.0 ) );
  gl_FragColor = vec4( col, alpha );
  #include <colorspace_fragment>
}`;

let shared = null;
function sharedParts() {
  if (shared) return shared;
  const beam = new THREE.CylinderGeometry(0.16, 0.48, BEAM_HEIGHT, 16, 1, true);
  beam.translate(0, BEAM_HEIGHT / 2, 0);
  const halo = new THREE.PlaneGeometry(1.9, 1.9);
  halo.rotateX(-Math.PI / 2);
  const gold = new THREE.MeshStandardMaterial({ color: 0xd9a63a, metalness: 0.85, roughness: 0.3, emissive: 0x3a2400, emissiveIntensity: 0.6 });
  patchWorldMaterial(gold, { cloud: true, rim: 0.2, snow: false });
  shared = {
    gem: new THREE.OctahedronGeometry(0.2, 0),
    ring: new THREE.TorusGeometry(0.3, 0.035, 6, 24),
    beam,
    halo,
    gold,
  };
  return shared;
}

/** Dispose cached shared relic geometries and material (renderer teardown). */
export function clearRelicCache() {
  if (!shared) return;
  shared.gem.dispose();
  shared.ring.dispose();
  shared.beam.dispose();
  shared.halo.dispose();
  shared.gold.dispose();
  shared = null;
}

class RelicView {
  constructor(parent, type) {
    const parts = sharedParts();
    const def = getRelic(type);
    const color = new THREE.Color(def ? def.color : '#ffd34a');
    this.type = type;
    this.root = new THREE.Group();
    this.root.name = `relic-${type}`;
    this.jewel = new THREE.Group();
    this.gemMat = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 1.8, metalness: 0.2, roughness: 0.25 });
    patchWorldMaterial(this.gemMat, { cloud: true, rim: 0.2, snow: false });
    const gem = new THREE.Mesh(parts.gem, this.gemMat);
    gem.scale.set(1, 1.35, 1);
    const ring = new THREE.Mesh(parts.ring, parts.gold);
    ring.rotation.x = Math.PI / 2;
    const ring2 = new THREE.Mesh(parts.ring, parts.gold);
    ring2.scale.setScalar(0.8);
    this.ring = ring2;
    this.jewel.add(gem, ring, ring2);
    for (const m of [gem, ring, ring2]) m.castShadow = true;
    patchFowObject(this.jewel);
    this.beamUniforms = {
      uColor: { value: color.clone() },
      uTime: { value: 0 },
      uOpacity: { value: 0.42 },
    };
    this.beamMat = new THREE.ShaderMaterial({
      uniforms: this.beamUniforms,
      vertexShader: RELIC_BEAM_VS,
      fragmentShader: RELIC_BEAM_FS,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      fog: false,
    });
    this.beamMat.forceSinglePass = true; // additive, no depth writes: one pass draws what two would
    this.beam = new THREE.Mesh(parts.beam, this.beamMat);
    this.beam.renderOrder = 2;
    this.haloMat = new THREE.ShaderMaterial({
      uniforms: this.beamUniforms,
      vertexShader: RELIC_HALO_VS,
      fragmentShader: RELIC_HALO_FS,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      fog: false,
    });
    this.halo = new THREE.Mesh(parts.halo, this.haloMat);
    this.halo.name = 'relic-halo';
    this.halo.position.y = 0.06;
    this.halo.renderOrder = 2;
    this.root.add(this.jewel, this.beam, this.halo);
    parent.add(this.root);
  }

  dispose() {
    this.root.removeFromParent();
    this.gemMat.dispose();
    this.beamMat.dispose();
    this.haloMat.dispose();
  }
}

export class RelicLayer {
  /**
   * @param {THREE.Object3D} parent
   * @param {(x: number, y: number) => number} heightFn
   */
  constructor(parent, heightFn) {
    this.parent = parent;
    this.heightFn = heightFn;
    this.views = new Map(); // relic index → RelicView
    this._seen = new Set();
  }

  /**
   * Place every relic for this frame.
   * @param {object} vs ViewState
   * @param {number} time renderer clock (s)
   * @param {Map} units id → UnitView
   * @param {Map} buildings id → BuildingView
   */
  update(vs, time, units, buildings) {
    const seen = this._seen;
    seen.clear();
    for (const r of vs.relics || []) {
      if (!Number.isInteger(r.i)) continue;
      seen.add(r.i);
      let v = this.views.get(r.i);
      if (!v || v.type !== r.t) {
        if (v) v.dispose();
        v = new RelicView(this.parent, r.t);
        this.views.set(r.i, v);
      }
      v.root.visible = this.place(v, r, vs, time, units, buildings);
    }
    for (const [i, v] of this.views) {
      if (seen.has(i)) continue;
      v.dispose();
      this.views.delete(i);
    }
  }

  place(v, r, vs, time, units, buildings) {
    const spin = time * 1.4 + r.i * 1.7;
    const bob = Math.sin(time * 2.1 + r.i) * 0.06;
    v.jewel.rotation.y = spin;
    v.ring.rotation.y = -spin * 1.6;
    v.gemMat.emissiveIntensity = 1.65 + 0.45 * Math.sin(time * 2.8 + r.i * 1.3);
    if (r.s === 'c') {
      const u = units.get(r.c);
      if (!u || !u.visible || u.fade < 0.5 || u.far) return false;
      const p = u.model.root.position;
      v.root.position.set(p.x, p.y + u.height + HEAD_GAP + bob, p.z);
      v.jewel.scale.setScalar(0.7);
      v.jewel.position.y = 0;
      v.beam.visible = false;
      v.halo.visible = false;
      return true;
    }
    if (r.s === 'h') {
      const b = buildings.get(r.b);
      if (!b || !vs.isEntityVisible(b.e)) return false;
      // several relics in one Temple circle its roof
      const list = vs.relicsIn(r.b);
      const k = Math.max(0, list.indexOf(r));
      const a = (k / Math.max(1, list.length)) * Math.PI * 2 + time * 0.4;
      const rr = list.length > 1 ? 0.7 : 0;
      v.root.position.set(b.x + Math.cos(a) * rr, b.baseY + b.height + TEMPLE_GAP + bob, b.y + Math.sin(a) * rr);
      v.jewel.scale.setScalar(0.85);
      v.jewel.position.y = 0;
      v.beam.visible = false;
      v.halo.visible = false;
      return true;
    }
    if (!vs.relicKnown(r)) return false;
    v.root.position.set(r.x, this.heightFn(r.x, r.y), r.y);
    v.jewel.position.y = GROUND_LIFT + bob;
    v.jewel.scale.setScalar(1);
    v.beam.visible = true;
    v.halo.visible = true;
    // a free relic pulses brighter than a guarded one; dim in explored fog
    const visMul = typeof vs.isVisibleAt === 'function' && !vs.isVisibleAt(r.x, r.y) ? 0.4 : 1;
    v.beamUniforms.uTime.value = time + r.i * 1.1;
    v.beamUniforms.uOpacity.value = (r.s === 'g' ? 0.46 + 0.14 * Math.sin(time * 3.2 + r.i) : 0.32) * visMul;
    return true;
  }

  dispose() {
    for (const v of this.views.values()) v.dispose();
    this.views.clear();
  }
}
