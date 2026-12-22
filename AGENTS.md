# Mythic War (`Gods-and-titans`)

A browser-based low-poly 3D real-time strategy game (Three.js, WebGL 2) with 10 mythologies, 50 campaign missions, up to 6 players, and WebRTC online play. This file holds the rules every separate conversation must follow when working in this repository.

## Repository & Live Architecture

- **Repository:** `https://github.com/Modified-Code-SAI/Gods-and-titans` (public).
- **Single live branch:** `main`. There is no separate `live` branch.
- Merging a pull request into `main` automatically triggers:
  1. **Live site deploy** via `.github/workflows/pages.yml` (`Deploy to GitHub Pages`): runs `npm ci`, `node tools/build-site.mjs --out _site`, and publishes `https://modified-code-sai.github.io/Gods-and-titans/` along with an uncached `version.json` commit stamp.
  2. **Full CI verification** via `.github/workflows/ci.yml` (`Tests`): runs `test` (`npm run lint`, `npm test`, `npm run build` + `precache.json` verification), `audit` (deterministic headless AI-vs-AI games), and `play` (Playwright single-player UI check on `ubuntu-24.04`).

## Toolchain & Documentation

This repository uses **npm** with `package-lock.json` and Node 22+ (CI runs Node 22).

| Command | Purpose |
| --- | --- |
| `npm ci` | Clean install matching `package-lock.json` |
| `npm run serve` | Serve unbundled ES modules at `http://localhost:8080/` |
| `npm run lint` | ESLint across `src`, `tools`, `tests`, `sw.js` |
| `npm test` | All `node:test` unit tests (`tests/**/*.test.js`, ~2.5 min) |
| `npm run audit` | Headless AI-vs-AI invariant + determinism audit |
| `npm run build` | Bundle `_site/` with esbuild, `precache.json`, and `version.json` |
| `npm run e2e` | Playwright single-player UI check (`tools/play-test.mjs --only sp`) |

Run a single test file with `node --test tests/tools/build-site.test.js` (always quote globs: `node --test "tests/ui/**/*.test.js"`).

Read as needed:
- `docs/ARCHITECTURE.md` — module boundaries and data flow.
- `docs/DEVELOPMENT.md` — full setup, tests, tools, CI, and deploy guide.
- `docs/GOTCHAS.md` — cross-cutting traps from earlier work.
- `docs/STATUS.md` — current status and open items.
- `docs/knowledge/README.md` — 120+ per-feature notes.
- `DESIGN.md` — master spec (~3,700 lines; search by section instead of loading whole).

## Core Engineering Invariants

- **No dev build step; vendored deps only.** Plain ES2024 modules; `three` resolves through the import map in `index.html` (`vendor/three/`). Never add a bundler for dev, TypeScript compile, framework, or CDN import. Only `tools/build-site.mjs` bundles for GitHub Pages.
- **Deterministic, headless simulation.** `src/sim/`, `src/data/`, and `src/ai/` must never import DOM or `three`, and must use the seeded RNG (`src/sim/rng.js`) — never `Math.random()`, `Date.now()`, or `performance.now()`.
- **Sim/render split.** Visual changes live in `src/render/` and must not mutate sim state.
- **Host-authoritative versioned wire protocol.** Changes to commands/events must stay synchronized across `src/net/wire-version.js`, `src/sim/commands.js` (`COMMAND_TYPES`), `src/net/sanitize.js` (`COMMANDS`), `tests/net/hardening.test.js` (`good` list), and `src/net/delta.js` (`EVENT_SHAPES`, append at END).
- **Damage, economy, saves, icons, budgets, shaders.**
  - Check harm with `world.canHarm(a, b)`, never `areEnemies` directly.
  - Route prices and timings through `p.mods` and keep tuning constants in `src/config.js` / `src/data/`.
  - Register new sim classes in `CLASSES` (`src/game/save-game.js`); never store closures in sim state.
  - Map every emoji in `src/data`, `src/ui`, `src/game` inside `src/ui/icon-map.js` (Emoji v11 or older).
  - Respect mesh/triangle budgets tested in `tests/render/*models*.test.js`.
  - Apply `patchWorldMaterial` then `patchFowMaterial` (in that order) to new lit materials.
- **Never commit** `node_modules/`, `_site/`, `play-shots/`, screenshots, secrets, or tokens.

## Windows PowerShell 5.1 & Path Quoting

- In Windows PowerShell 5.1, chain commands with `;` and check `$LASTEXITCODE` instead of `&&` or `||`.
- Always quote filesystem paths because the workspace folder (`Mythic War`) contains a space.

## Mandatory Multi-Conversation Git & Live Workflow

Read `.agents/skills/mythic-war-git-live/SKILL.md` for full runbooks and recovery playbooks. Use the bundled PowerShell 5.1 helper `.agents/skills/mythic-war-git-live/scripts/git-live.ps1` (or the equivalent manual `git`/`gh` commands in the skill):

1. **Preflight first:** Run `powershell -NoProfile -ExecutionPolicy Bypass -File .agents/skills/mythic-war-git-live/scripts/git-live.ps1 -Action preflight`. It disables interactive Git prompts, verifies/switches `gh` to `Modified-Code-SAI`, checks repo-local `.git/config`, fetches `origin --prune`, and reports branch, working-tree, and worktree state.
2. **Isolate concurrent conversations:** Never overwrite uncommitted changes or commit onto another conversation's branch. If the main checkout is dirty, not on `main`, or another conversation may be active, create an isolated sibling worktree off `origin/main` with `-Action start -Branch <type/slug> -Worktree` (`../Mythic-War-wt-<branch>`) and clean it up after merging.
3. **Never push directly to `main`:** Always work on a short-lived branch (`feat/<slug>`, `fix/<slug>`, `chore/<slug>`, `art/<slug>`).
4. **Verify locally before pushing:** Run `-Action verify-local` (`npm run lint`, `npm test`, `npm run build` + `precache.json`/`version.json` check, plus automatic `npm run audit` whenever `src/sim/`, `src/ai/`, or `src/config.js` changed).
5. **Ship through PR + CI + squash-merge:** Run `-Action ship -Title "..." -Body "..." -Watch -Merge` to push, open/reuse a pull request targeting `main`, wait for CI checks (`test`, `audit`, `play`), squash-merge (repo convention), delete the branch, and fast-forward local `main`.
6. **Verify live after merging:** Run `-Action verify-live -Wait` to confirm `Deploy to GitHub Pages` (`pages.yml`) and `Tests` (`ci.yml`) both succeeded for the exact merged commit SHA, `https://modified-code-sai.github.io/Gods-and-titans/version.json` serves that exact SHA, and `index.html` / `precache.json` return HTTP 200.
