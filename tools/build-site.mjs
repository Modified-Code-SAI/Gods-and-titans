// Build the site GitHub Pages serves (the Pages workflow runs this; nothing else needs it).
//
//   node tools/build-site.mjs [--out _site] [--no-bundle]
//
// The source stays plain ES modules with no build step: open index.html from the repo and it runs as it is.
// For the deployed site the ~270 modules and three.js are bundled and minified by esbuild into a few
// files whose names carry a hash of their content, so
//   - a first visit downloads a handful of files instead of ~270 one after another, and
//   - a tab open across a deploy never mixes old and new modules: the new index.html names new files.
// The bundle goes to src/app/ (two folders deep, like the source modules) so the paths the code builds
// from import.meta.url ('../../vendor/peerjs.min.js', '../../assets/narration/...') still resolve.
// The stylesheets get a ?v=<hash> so they are refetched after a change. The unbundled src/ is copied too.
import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const outArg = args.indexOf('--out');
if (outArg >= 0 && (!args[outArg + 1] || args[outArg + 1].startsWith('--'))) {
  throw new Error('--out requires a directory path');
}
const out = resolve(root, outArg >= 0 ? args[outArg + 1] : '_site');
const bundle = !args.includes('--no-bundle');

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
const copyList = bundle
  ? ['index.html', 'manifest.webmanifest', 'sw.js', 'style.css', 'assets', 'src/ui/hud.css', 'src/ui/intro.css', 'vendor/fonts', 'vendor/peerjs.min.js']
  : ['index.html', 'manifest.webmanifest', 'sw.js', 'style.css', 'src', 'vendor', 'assets'];
for (const p of copyList) {
  const dst = join(out, p);
  mkdirSync(dirname(dst), { recursive: true });
  cpSync(join(root, p), dst, { recursive: true });
}
writeFileSync(join(out, '.nojekyll'), '');

const hashOf = (file) => createHash('sha256').update(readFileSync(file)).digest('hex').slice(0, 10);
let html = readFileSync(join(root, 'index.html'), 'utf8');
// Stylesheets: refetch after a change.
html = html.replace(/<link rel="stylesheet" href="([^"?]+\.css)">/g, (m, href) => {
  const file = join(root, href);
  return existsSync(file) ? `<link rel="stylesheet" href="${href}?v=${hashOf(file)}">` : m;
});

if (bundle) {
  const appDir = join(out, 'src', 'app');
  const result = await build({
    entryPoints: [join(root, 'src', 'main.js')],
    bundle: true,
    splitting: true,
    format: 'esm',
    minify: true,
    target: 'es2022',
    outdir: appDir,
    entryNames: '[name]-[hash]',
    chunkNames: 'chunk-[hash]',
    alias: { three: join(root, 'vendor', 'three', 'three.module.js') },
    plugins: [
      {
        name: 'three-addons',
        setup(b) {
          b.onResolve({ filter: /^three\/addons\// }, (a) => ({ path: join(root, 'vendor', 'three', 'addons', a.path.slice('three/addons/'.length)) }));
        },
      },
      {
        name: 'exclude-menu-mock',
        setup(b) {
          b.onResolve({ filter: /^\.\/menu-mock\.js$/ }, (a) => ({ path: a.path, namespace: 'menu-mock-stub' }));
          b.onLoad({ filter: /.*/, namespace: 'menu-mock-stub' }, () => ({
            contents: 'export const LobbyHost = null; export const LobbyClient = null;',
            loader: 'js',
          }));
        },
      },
    ],
    metafile: true,
    logLevel: 'warning',
    legalComments: 'linked',
  });
  const entry = Object.entries(result.metafile.outputs).find(([, o]) => o.entryPoint && o.entryPoint.endsWith('src/main.js'));
  if (!entry) throw new Error('esbuild produced no entry for src/main.js');
  const entryUrl = relative(out, join(root, entry[0])).split('\\').join('/');
  const tag = '<script type="module" src="src/main.js"></script>';
  if (!html.includes(tag)) throw new Error(`index.html no longer has ${tag}`);
  html = html.replace(tag, `<script type="module" src="${entryUrl}"></script>`);
  // Start fetching the entry's static chunks with the entry itself.
  const chunks = (result.metafile.outputs[entry[0]].imports || []).filter((i) => i.kind === 'import-statement').map((i) => relative(out, join(root, i.path)).split('\\').join('/'));
  html = html.replace(`<script type="module" src="${entryUrl}"></script>`, [...chunks.map((c) => `<link rel="modulepreload" href="${c}">`), `<script type="module" src="${entryUrl}"></script>`].join('\n  '));
  const files = Object.keys(result.metafile.outputs).filter((f) => f.endsWith('.js'));
  const bytes = files.reduce((s, f) => s + result.metafile.outputs[f].bytes, 0);
  console.log(`bundled into ${files.length} files, ${(bytes / 1e6).toFixed(2)} MB minified; entry ${entryUrl}`);
}
writeFileSync(join(out, 'index.html'), html);
// What the service worker (sw.js) fetches on install so the next start works offline: the page, everything its
// <link>s and <script>s name (the bundle's entry and chunks, the stylesheets with their ?v=, fonts),
// the rest of the bundle (its lazily loaded chunks), the font files from fonts.css, core textures and the manifest's icons.
// Sounds and the narration are cached as they are first played.
const precache = new Set(['index.html', 'manifest.webmanifest']);
for (const m of html.matchAll(/(?:href|src)="([^"#:]+)"/g)) precache.add(m[1]);
if (bundle) {
  for (const f of readdirSync(join(out, 'src', 'app'))) if (f.endsWith('.js')) precache.add(`src/app/${f}`);
}
const fontsCssPath = join(root, 'vendor', 'fonts', 'fonts.css');
if (existsSync(fontsCssPath)) {
  const fontsCss = readFileSync(fontsCssPath, 'utf8');
  for (const m of fontsCss.matchAll(/url\(\.\/([^)]+\.woff2)\)/g)) precache.add(`vendor/fonts/${m[1]}`);
}
for (const tex of ['assets/textures/ground-detail.png', 'assets/textures/sky-detail.png']) {
  if (existsSync(join(root, tex))) precache.add(tex);
}
for (const icon of JSON.parse(readFileSync(join(root, 'manifest.webmanifest'), 'utf8')).icons || []) precache.add(icon.src);
const missing = [...precache].filter((u) => !existsSync(join(out, u.split('?')[0])));
if (missing.length) throw new Error(`precache names files the site does not have: ${missing.join(', ')}`);
writeFileSync(join(out, 'precache.json'), JSON.stringify([...precache].sort(), null, 1));
console.log(`precache: ${precache.size} files`);

// Uncached build stamp so verify-live can confirm the exact commit served on GitHub Pages.
// Intentionally excluded from precache.json so the service worker does not pin old build metadata.
function resolveCommit() {
  const envSha = (process.env.GITHUB_SHA || '').trim();
  if (envSha) return envSha;
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim() || 'unknown';
  } catch {
    return 'unknown';
  }
}

const pkgVersion = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version || '0.0.0';
const buildStamp = {
  name: 'mythic-war',
  version: pkgVersion,
  commit: resolveCommit(),
  builtAt: new Date().toISOString(),
};
writeFileSync(join(out, 'version.json'), JSON.stringify(buildStamp, null, 2) + '\n');
console.log(`version: ${buildStamp.version} (${buildStamp.commit.slice(0, 7)})`);
console.log(`site in ${relative(root, out) || '.'}`);
