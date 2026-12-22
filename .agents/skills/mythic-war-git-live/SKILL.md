---
name: mythic-war-git-live
description: >-
  Standardized multi-conversation Git, Pull Request, worktree isolation, and
  live deployment verification workflow for Mythic War (Gods-and-titans). Use
  whenever pulling, branching, committing, resolving conflicts, opening or
  merging pull requests to main, or verifying GitHub Pages live deployments.
---

# Mythic War Git & Live Deployment Workflow

`main` is the single live branch for `Modified-Code-SAI/Gods-and-titans`. There
is no separate `live` branch. Every merge to `main` triggers:

- `.github/workflows/pages.yml` (`Deploy to GitHub Pages`) -> publishes
  `https://modified-code-sai.github.io/Gods-and-titans/` with an uncached
  `version.json` build stamp.
- `.github/workflows/ci.yml` (`Tests`) -> runs `test` (`lint`, `npm test`,
  `build` + `precache.json` check), `audit` (deterministic headless AI games),
  and `play` (Playwright single-player UI test on `ubuntu-24.04`).

In Windows PowerShell 5.1, chain commands with `;` and check `$LASTEXITCODE`
instead of `&&` or `||`. Always quote paths because `Mythic War` contains a
space.

## Quick Command Reference (`scripts/git-live.ps1`)

Run from the repository root (or any linked worktree of the repo):

```powershell
# 1. Fresh clone setup: apply all 15 hardened repo-local .git/config settings
powershell -NoProfile -ExecutionPolicy Bypass -File .agents/skills/mythic-war-git-live/scripts/git-live.ps1 -Action configure-local

# 2. Start every conversation: verify gh auth, origin, config drift, fetch --prune, status & worktrees
powershell -NoProfile -ExecutionPolicy Bypass -File .agents/skills/mythic-war-git-live/scripts/git-live.ps1 -Action preflight

# 3. Start a branch off origin/main (clean primary checkout on main)
powershell -NoProfile -ExecutionPolicy Bypass -File .agents/skills/mythic-war-git-live/scripts/git-live.ps1 -Action start -Branch feat/my-change

# 3b. Start an isolated sibling worktree (dirty checkout, off main, or parallel conversation)
powershell -NoProfile -ExecutionPolicy Bypass -File .agents/skills/mythic-war-git-live/scripts/git-live.ps1 -Action start -Branch feat/my-change -Worktree

# 4. Run full local quality gate (auto-runs npm run audit if sim/ai/config changed)
powershell -NoProfile -ExecutionPolicy Bypass -File .agents/skills/mythic-war-git-live/scripts/git-live.ps1 -Action verify-local

# 4b. Force audit even for non-sim changes
powershell -NoProfile -ExecutionPolicy Bypass -File .agents/skills/mythic-war-git-live/scripts/git-live.ps1 -Action verify-local -Audit

# 5. Push, open/reuse PR to main, wait for CI, squash-merge, delete branch, sync main
powershell -NoProfile -ExecutionPolicy Bypass -File .agents/skills/mythic-war-git-live/scripts/git-live.ps1 -Action ship -Title "feat: summary" -Body "Details" -Watch -Merge

# 6. Confirm live GitHub Pages + CI + version.json match origin/main
powershell -NoProfile -ExecutionPolicy Bypass -File .agents/skills/mythic-war-git-live/scripts/git-live.ps1 -Action verify-live -Wait
```

Optional flags:
- `-MergeMethod merge` on `-Action ship` if a merge commit is explicitly needed instead of the repo default `--squash`.
- `-SkipTests` on `-Action verify-local` only for quick lint+build sanity checks (never skip full tests before opening a PR).
- `-PagesOnly` on `-Action verify-live` to verify `pages.yml`, `version.json`, `precache.json`, and `index.html` without waiting for `ci.yml` on `main`.

## Equivalent Manual Commands (PowerShell 5.1 Safe)

```powershell
$env:GIT_TERMINAL_PROMPT = "0"
$env:GCM_INTERACTIVE = "never"
gh auth status
git fetch origin --prune
git status --short
git pull --ff-only origin main
git checkout --no-track -b feat/my-change origin/main

# Local checks before push
npm run lint
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
npm test
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
npm run build
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
Remove-Item -LiteralPath "_site" -Recurse -Force
# Also run npm run audit if src/sim/, src/ai/, or src/config.js changed.

# Push, open PR, wait for CI, squash-merge
git push -u origin HEAD
gh pr create --base main --title "feat: summary" --body "Details"
gh pr checks --watch
gh pr merge --squash --delete-branch

# Sync local main
git checkout main
git fetch origin --prune
git pull --ff-only origin main
```

## Parallel Conversation Worktree Lifecycle

Always use a linked `git worktree` when another conversation may be editing the
primary folder, when `git status --short` is non-empty, or when the primary
folder is checked out on a different feature branch:

1. Create sibling worktree off `origin/main`:
   `git-live.ps1 -Action start -Branch feat/my-change -Worktree`
   Because `Mythic War` contains a space, the script sanitizes the repo folder
   name and creates `../Mythic-War-wt-feat-my-change` without touching the
   primary checkout.
2. Work inside that worktree directory. Run `npm ci` inside the worktree if you
   need to lint, test, audit, or build there.
3. Run `-Action verify-local` and `-Action ship -Watch -Merge` from inside the
   worktree. In a linked worktree, `ship -Merge` merges without
   `--delete-branch` (avoiding `gh`'s failure when trying to checkout `main`),
   deletes the remote branch explicitly, fetches `origin --prune`, and prints
   exact cleanup commands.
4. After merging, clean up from the primary checkout:
   ```powershell
   git -C "c:\Users\austi\.gemini\antigravity\Games\Mythic War" pull --ff-only origin main
   git -C "c:\Users\austi\.gemini\antigravity\Games\Mythic War" worktree remove "c:\Users\austi\.gemini\antigravity\Games\Mythic-War-wt-feat-my-change"
   git -C "c:\Users\austi\.gemini\antigravity\Games\Mythic War" branch -D feat/my-change
   git -C "c:\Users\austi\.gemini\antigravity\Games\Mythic War" worktree prune
   ```

## Updating a Stale PR Branch & Resolving Conflicts

Repo-local `merge.conflictstyle=zdiff3` shows base, ours, and theirs sections,
and `rerere.enabled=true` remembers prior conflict resolutions.

```powershell
$env:GIT_TERMINAL_PROMPT = "0"
git fetch origin --prune
git merge origin/main
# Resolve conflict markers (<<<<<<< / ||||||| / ======= / >>>>>>>)
# Re-run: git-live.ps1 -Action verify-local
git add -A
git commit
git push
```

Shared hotspots that most often conflict between parallel Mythic War branches:
- `COMMAND_TYPES` in `src/sim/commands.js`
- `good` list in `tests/net/hardening.test.js`
- `src/settings.js` + `tests/ui/settings.test.js`
- `src/ui/command-card.js` imports
- `DESIGN.md` sections 6.2 and 9

If there are no local conflicts and you only need GitHub to sync the PR branch:

```powershell
gh pr update-branch
```

## Live Deployment Verification Checklist

After merging a PR to `main`, confirm every item below (automated by
`-Action verify-live -Wait`):

1. **`Deploy to GitHub Pages` (`.github/workflows/pages.yml`) on `main`**
   succeeded for the exact merged commit SHA.
2. **`Tests` (`.github/workflows/ci.yml`) on `main`** succeeded for the exact
   merged commit SHA (`test`, `audit`, `play`).
3. **Live build stamp:**
   `https://modified-code-sai.github.io/Gods-and-titans/version.json?fresh=<unixMs>`
   returns JSON whose `commit` equals the merged `main` commit SHA.
4. **Live app & offline manifest:**
   `https://modified-code-sai.github.io/Gods-and-titans/?fresh=<unixMs>` returns
   HTTP 200 and `precache.json?fresh=<unixMs>` returns HTTP 200 with a non-empty
   JSON array.

## Recovery Playbooks

- **Wrong active GitHub account:**
  Multiple GitHub accounts may be stored in Windows Credential Manager. Run
  `gh auth switch --hostname github.com --user Modified-Code-SAI`, then re-run
  `-Action preflight`.
- **Fresh clone missing hardened settings:**
  Run `-Action configure-local` to reapply all 15 repo-local settings
  (`user.name`, noreply `user.email`, `credential.https://github.com.username`,
  LF line endings, `core.longpaths`, `init.defaultbranch`, `fetch.prune`,
  `fetch.prunetags`, `push.autosetupremote`, `push.default`, `pull.ff=only`,
  `zdiff3`, `rerere`, `http.postbuffer`).
- **Diverged local `main` (`pull.ff=only` rejects pull):**
  Never blindly merge into `main`. Inspect `git log --oneline origin/main..main`
  and `git status --short`. Rescue any local commits onto a backup branch
  (`git branch backup/local-main`), then reset `main` to `origin/main`
  (`git reset --hard origin/main`) only after confirming no uncommitted work
  will be lost.
- **Local branch not deleted after squash-merge:**
  `git branch -d` refuses squash-merged branches because the branch tip SHA is
  not directly reachable from `main`. Confirm the PR state is `MERGED` via
  `gh pr view <num> --json state`, then delete safely with
  `git branch -D <branch>`.
- **CRLF working-tree noise:**
  Confirm `core.autocrlf=input` and `core.eol=lf` via `-Action preflight`. Run
  `git add --renormalize .` only when needed and inspect `git diff` carefully.
- **Transient Ubuntu mirror 503 in CI `play` job:**
  As documented in `docs/DEVELOPMENT.md`, `npx playwright install --with-deps chromium`
  can occasionally hit an Ubuntu mirror 503. Rerun only the failed job once:
  `gh run rerun <run_id> --failed`, then re-run `-Action ship -Watch -Merge`.
- **GitHub Pages CDN caching lag:**
  `version.json` may briefly serve the previous commit right after `pages.yml`
  completes. Pass `-Wait` to `-Action verify-live`, which busts caches with a
  timestamp query parameter and retries for up to 5 minutes.
