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
const { VFXSystem } = await import('../../src/render/vfx.js');

test('physical arrows & spears acquire crisp flight arc ribbons on medium/high and skip them on low quality', () => {
  const highScene = new THREE.Scene();
  const vfxHigh = new VFXSystem(highScene, () => 0, { quality: 'high' });
  vfxHigh.spawnProjectile({ kind: 'arrow', el: 'physical', from: { x: 10, y: 10, h: 1.2 }, to: { x: 22, y: 12, h: 0.9 }, flight: 0.6 });
  vfxHigh.spawnProjectile({ kind: 'spear', el: 'physical', from: { x: 10, y: 10, h: 1.2 }, to: { x: 20, y: 14, h: 0.9 }, flight: 0.6 });
  assert.equal(vfxHigh.projectiles.length, 2);
  const [arrow, spear] = vfxHigh.projectiles;
  assert.ok(arrow.rib, 'physical arrow acquires a sleek air-vapor flight ribbon on high quality');
  assert.ok(spear.rib, 'physical spear acquires a flight ribbon on high quality');
  vfxHigh.update(0.25);
  assert.ok(arrow.rib.u.uOpacity.value > 0.2 && arrow.rib.u.uOpacity.value < 0.5, 'arrow vapor arc stays subtle and readable');
  assert.ok(spear.rib.u.uOpacity.value > arrow.rib.u.uOpacity.value, 'spear trail slightly stronger than arrow');
  for (const r of [arrow.rib, spear.rib]) {
    const col = r.u.uColor.value;
    const core = r.u.uCore.value;
    assert.ok(Number.isFinite(col.x) && col.x > 0.4 && col.y > 0.4 && col.z > 0.3, `vapor edge color must be bright linear RGB, got (${col.x}, ${col.y}, ${col.z})`);
    assert.ok(Number.isFinite(core.x) && core.x > 0.7 && core.y > 0.7 && core.z > 0.6, `vapor core color must be bright linear RGB, got (${core.x}, ${core.y}, ${core.z})`);
  }
  vfxHigh.dispose();

  const lowScene = new THREE.Scene();
  const vfxLow = new VFXSystem(lowScene, () => 0, { quality: 'low' });
  vfxLow.spawnProjectile({ kind: 'arrow', el: 'physical', from: { x: 10, y: 10, h: 1.2 }, to: { x: 22, y: 12, h: 0.9 }, flight: 0.6 });
  assert.equal(vfxLow.projectiles[0].rib, null, 'low quality skips physical arrow ribbons to stay lightweight');
  vfxLow.dispose();
});
