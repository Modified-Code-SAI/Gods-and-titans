import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const buildScript = join(root, 'tools', 'build-site.mjs');

test('build-site emits version.json build stamp and excludes it from precache.json', () => {
  const outDir = mkdtempSync(join(tmpdir(), 'mythic-war-site-'));
  const expectedSha = '0123456789abcdef0123456789abcdef01234567';
  try {
    execFileSync(process.execPath, [buildScript, '--no-bundle', '--out', outDir], {
      cwd: root,
      env: { ...process.env, GITHUB_SHA: expectedSha },
      stdio: 'pipe',
    });

    const versionPath = join(outDir, 'version.json');
    assert.equal(existsSync(versionPath), true, 'expected version.json in build output');
    const stamp = JSON.parse(readFileSync(versionPath, 'utf8'));
    assert.equal(stamp.name, 'mythic-war');
    assert.equal(typeof stamp.version, 'string');
    assert.ok(stamp.version.length > 0, 'version must be non-empty');
    assert.equal(stamp.commit, expectedSha);
    assert.equal(typeof stamp.builtAt, 'string');
    assert.ok(!Number.isNaN(Date.parse(stamp.builtAt)), 'builtAt must be a valid ISO timestamp');

    const precachePath = join(outDir, 'precache.json');
    assert.equal(existsSync(precachePath), true, 'expected precache.json in build output');
    const precache = JSON.parse(readFileSync(precachePath, 'utf8'));
    assert.ok(Array.isArray(precache) && precache.length > 0, 'precache.json must be a non-empty array');
    assert.equal(precache.includes('version.json'), false, 'version.json must not be precached');
    for (const entry of precache) {
      const rel = entry.split('?')[0];
      assert.equal(existsSync(join(outDir, rel)), true, `missing precache file: ${rel}`);
    }
  } finally {
    rmSync(outDir, { recursive: true, force: true });
  }
});
