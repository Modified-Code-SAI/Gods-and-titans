[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)]
  [ValidateSet('configure-local', 'preflight', 'start', 'verify-local', 'ship', 'verify-live')]
  [string]$Action,

  [string]$Branch = '',
  [switch]$Worktree,
  [string]$Title = '',
  [string]$Body = '',
  [switch]$Watch,
  [switch]$Merge,
  [ValidateSet('squash', 'merge')]
  [string]$MergeMethod = 'squash',
  [string]$Commit = '',
  [switch]$Wait,
  [switch]$Audit,
  [switch]$SkipTests,
  [switch]$PagesOnly
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$env:GIT_TERMINAL_PROMPT = '0'
$env:GCM_INTERACTIVE = 'never'

$script:ExpectedGhUser = 'Modified-Code-SAI'
$script:RepoSlug = 'Modified-Code-SAI/Gods-and-titans'
$script:PagesUrl = 'https://modified-code-sai.github.io/Gods-and-titans/'

$script:LocalGitConfig = @(
  @{ Key = 'user.name'; Value = 'ModifiedCode' },
  @{ Key = 'user.email'; Value = '294345752+Modified-Code-SAI@users.noreply.github.com' },
  @{ Key = 'credential.https://github.com.username'; Value = 'Modified-Code-SAI' },
  @{ Key = 'core.autocrlf'; Value = 'input' },
  @{ Key = 'core.eol'; Value = 'lf' },
  @{ Key = 'core.longpaths'; Value = 'true' },
  @{ Key = 'init.defaultbranch'; Value = 'main' },
  @{ Key = 'fetch.prune'; Value = 'true' },
  @{ Key = 'fetch.prunetags'; Value = 'true' },
  @{ Key = 'push.autosetupremote'; Value = 'true' },
  @{ Key = 'push.default'; Value = 'simple' },
  @{ Key = 'pull.ff'; Value = 'only' },
  @{ Key = 'merge.conflictstyle'; Value = 'zdiff3' },
  @{ Key = 'rerere.enabled'; Value = 'true' },
  @{ Key = 'http.postbuffer'; Value = '524288000' }
)

function Invoke-NativeCapture {
  param(
    [Parameter(Mandatory = $true)][string]$Command,
    [string[]]$Arguments = @()
  )
  $prevPref = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try {
    $raw = & $Command @Arguments 2>&1
    $exitCode = $LASTEXITCODE
  } finally {
    $ErrorActionPreference = $prevPref
  }
  $stdout = @()
  $stderr = @()
  foreach ($item in @($raw)) {
    if ($item -is [System.Management.Automation.ErrorRecord]) {
      $stderr += $item.ToString()
    } elseif ($null -ne $item) {
      $stdout += [string]$item
    }
  }
  return [pscustomobject]@{
    ExitCode = $exitCode
    Output   = @($stdout + $stderr)
    Stdout   = $stdout
    Stderr   = $stderr
  }
}

function Invoke-Native {
  param(
    [Parameter(Mandatory = $true)][string]$Command,
    [string[]]$Arguments = @(),
    [string]$FailureMessage = ''
  )
  & $Command @Arguments
  if ($LASTEXITCODE -ne 0) {
    if ($FailureMessage -ne '') {
      throw "$FailureMessage (exit code $LASTEXITCODE)"
    }
    throw "Command failed: $Command $($Arguments -join ' ') (exit code $LASTEXITCODE)"
  }
}

# PowerShell 5.1 quirk: @(expr | ConvertFrom-Json) wraps a JSON array as a single nested element.
function ConvertFrom-JsonArray {
  param([Parameter(Mandatory = $true)][string]$Json)
  $parsed = $Json | ConvertFrom-Json
  if ($null -eq $parsed) { return , @() }
  if ($parsed -is [System.Array]) { return , $parsed }
  return , @($parsed)
}

function Get-RepoRoot {
  $res = Invoke-NativeCapture -Command 'git' -Arguments @('rev-parse', '--show-toplevel')
  if ($res.ExitCode -ne 0 -or $res.Stdout.Count -eq 0) {
    throw 'Not inside a Git repository.'
  }
  return ($res.Stdout[0]).Trim()
}

function Get-PrimaryWorktreePath {
  $res = Invoke-NativeCapture -Command 'git' -Arguments @('worktree', 'list', '--porcelain')
  if ($res.ExitCode -ne 0) {
    throw 'Unable to list git worktrees.'
  }
  foreach ($line in $res.Stdout) {
    if ($line -like 'worktree *') {
      return $line.Substring(9).Trim()
    }
  }
  return Get-RepoRoot
}

function Test-IsLinkedWorktree {
  $gitDirRes = Invoke-NativeCapture -Command 'git' -Arguments @('rev-parse', '--git-dir')
  $commonRes = Invoke-NativeCapture -Command 'git' -Arguments @('rev-parse', '--git-common-dir')
  if ($gitDirRes.ExitCode -ne 0 -or $commonRes.ExitCode -ne 0) {
    throw 'Unable to determine git worktree status.'
  }
  $gitDir = (Resolve-Path -LiteralPath ($gitDirRes.Stdout[0]).Trim()).Path
  $commonDir = (Resolve-Path -LiteralPath ($commonRes.Stdout[0]).Trim()).Path
  return ($gitDir -ne $commonDir)
}

function Test-OriginRemote {
  $res = Invoke-NativeCapture -Command 'git' -Arguments @('remote', 'get-url', 'origin')
  if ($res.ExitCode -ne 0 -or $res.Stdout.Count -eq 0) {
    Write-Warning "Remote 'origin' is missing. Expected $($script:RepoSlug)."
    return
  }
  $url = ($res.Stdout[0]).Trim()
  $expectedPattern = '(?i)(github\.com[:/])' + [regex]::Escape($script:RepoSlug) + '(\.git)?/?$'
  if ($url -notmatch $expectedPattern) {
    Write-Warning "Remote 'origin' URL '$url' does not match expected repo '$($script:RepoSlug)'."
    return
  }
  Write-Output "Origin remote: $url (OK)"
}

function Ensure-GhAccount {
  $res = Invoke-NativeCapture -Command 'gh' -Arguments @('api', 'user', '--jq', '.login')
  if ($res.ExitCode -eq 0 -and $res.Stdout.Count -gt 0 -and ($res.Stdout[0]).Trim() -eq $script:ExpectedGhUser) {
    return
  }
  Write-Output "Active gh account is not $($script:ExpectedGhUser). Attempting switch..."
  $sw = Invoke-NativeCapture -Command 'gh' -Arguments @('auth', 'switch', '--hostname', 'github.com', '--user', $script:ExpectedGhUser)
  if ($sw.ExitCode -ne 0) {
    throw "Unable to switch gh to $($script:ExpectedGhUser). Run 'gh auth login' for $($script:ExpectedGhUser) and retry."
  }
  $check = Invoke-NativeCapture -Command 'gh' -Arguments @('api', 'user', '--jq', '.login')
  if ($check.ExitCode -ne 0 -or $check.Stdout.Count -eq 0 -or ($check.Stdout[0]).Trim() -ne $script:ExpectedGhUser) {
    throw "gh account verification failed after switching. Expected $($script:ExpectedGhUser)."
  }
}

function Get-LocalConfigDrift {
  $drift = @()
  foreach ($entry in $script:LocalGitConfig) {
    $res = Invoke-NativeCapture -Command 'git' -Arguments @('config', '--local', '--get', $entry.Key)
    $actual = ''
    if ($res.ExitCode -eq 0 -and $res.Stdout.Count -gt 0) {
      $actual = ($res.Stdout[0]).Trim()
    }
    if ($actual -ne $entry.Value) {
      $drift += "$($entry.Key): expected '$($entry.Value)', got '$actual'"
    }
  }
  return $drift
}

function Test-SimOrAiChanged {
  $files = New-Object System.Collections.Generic.HashSet[string]([System.StringComparer]::OrdinalIgnoreCase)

  $diffRes = Invoke-NativeCapture -Command 'git' -Arguments @('diff', '--name-only', 'origin/main...HEAD')
  if ($diffRes.ExitCode -eq 0) {
    foreach ($f in $diffRes.Stdout) {
      $trimmed = $f.Trim()
      if ($trimmed -ne '') { [void]$files.Add($trimmed) }
    }
  }

  $statusRes = Invoke-NativeCapture -Command 'git' -Arguments @('status', '--porcelain')
  if ($statusRes.ExitCode -eq 0) {
    foreach ($line in $statusRes.Stdout) {
      if ($line.Length -gt 3) {
        $pathPart = $line.Substring(3).Trim()
        if ($pathPart -match ' -> ') {
          $pathPart = ($pathPart -split ' -> ')[-1].Trim()
        }
        $pathPart = $pathPart.Trim('"') -replace '\\', '/'
        if ($pathPart -ne '') { [void]$files.Add($pathPart) }
      }
    }
  }

  foreach ($f in $files) {
    $norm = $f -replace '\\', '/'
    if ($norm -match '^src/(sim|ai)/' -or $norm -eq 'src/config.js') {
      return $true
    }
  }
  return $false
}

function Invoke-ConfigureLocal {
  $root = Get-RepoRoot
  Push-Location -LiteralPath $root
  try {
    foreach ($entry in $script:LocalGitConfig) {
      Invoke-Native -Command 'git' -Arguments @('config', '--local', $entry.Key, $entry.Value) -FailureMessage "Failed setting $($entry.Key)"
    }
    $drift = @(Get-LocalConfigDrift)
    if ($drift.Count -gt 0) {
      throw "Local git config verification failed: $($drift -join '; ')"
    }
    Test-OriginRemote
    Write-Output "Repo-local Git configuration applied and verified ($($script:LocalGitConfig.Count) settings):"
    foreach ($entry in $script:LocalGitConfig) {
      Write-Output "  $($entry.Key)=$($entry.Value)"
    }
  } finally {
    Pop-Location
  }
}

function Invoke-Preflight {
  $root = Get-RepoRoot
  Push-Location -LiteralPath $root
  try {
    Ensure-GhAccount
    Write-Output "gh account: $($script:ExpectedGhUser) (verified)"

    Test-OriginRemote

    $drift = @(Get-LocalConfigDrift)
    if ($drift.Count -gt 0) {
      Write-Warning 'Repo-local Git config drift detected. Run -Action configure-local to fix:'
      foreach ($item in $drift) {
        Write-Warning "  $item"
      }
    } else {
      Write-Output "Repo-local Git config: OK (all $($script:LocalGitConfig.Count) hardened settings match)"
    }

    Invoke-Native -Command 'git' -Arguments @('fetch', 'origin', '--prune') -FailureMessage 'git fetch origin --prune failed'

    $curBranchRes = Invoke-NativeCapture -Command 'git' -Arguments @('branch', '--show-current')
    $curBranch = if ($curBranchRes.Stdout.Count -gt 0 -and ($curBranchRes.Stdout[0]).Trim() -ne '') {
      ($curBranchRes.Stdout[0]).Trim()
    } else {
      '(detached HEAD)'
    }
    Write-Output "Current branch: $curBranch"

    $statusRes = Invoke-NativeCapture -Command 'git' -Arguments @('status', '--short')
    if ($statusRes.Stdout.Count -eq 0) {
      Write-Output 'Working tree: clean'
    } else {
      Write-Output 'Working tree: DIRTY'
      foreach ($line in $statusRes.Stdout) {
        Write-Output "  $line"
      }
    }

    $countsRes = Invoke-NativeCapture -Command 'git' -Arguments @('rev-list', '--left-right', '--count', 'origin/main...HEAD')
    if ($countsRes.ExitCode -eq 0 -and $countsRes.Stdout.Count -gt 0) {
      $parts = ($countsRes.Stdout[0]).Trim() -split '\s+'
      if ($parts.Count -ge 2) {
        Write-Output "Relative to origin/main: behind $($parts[0]), ahead $($parts[1])"
      }
    }

    Write-Output 'Worktrees:'
    $wtRes = Invoke-NativeCapture -Command 'git' -Arguments @('worktree', 'list')
    foreach ($line in $wtRes.Stdout) {
      Write-Output "  $line"
    }
  } finally {
    Pop-Location
  }
}

function Invoke-Start {
  if ([string]::IsNullOrWhiteSpace($Branch)) {
    throw 'Specify -Branch <type/slug> (for example: feat/my-change).'
  }
  $cleanBranch = $Branch.Trim()
  $reserved = @('main', 'refs/heads/main', 'origin/main', 'live', 'refs/heads/live', 'origin/live')
  if ($reserved -contains $cleanBranch) {
    throw "Refusing to use reserved branch name '$cleanBranch'. Choose a feature branch name."
  }

  $root = Get-RepoRoot
  Push-Location -LiteralPath $root
  try {
    Ensure-GhAccount
    Invoke-Native -Command 'git' -Arguments @('fetch', 'origin', '--prune') -FailureMessage 'git fetch origin --prune failed'

    $existsRes = Invoke-NativeCapture -Command 'git' -Arguments @('show-ref', '--verify', '--quiet', "refs/heads/$cleanBranch")
    if ($existsRes.ExitCode -eq 0) {
      throw "Local branch '$cleanBranch' already exists. Choose a new name or switch to it manually."
    }

    if ($Worktree) {
      $primaryRoot = Get-PrimaryWorktreePath
      $parentDir = Split-Path -Parent $primaryRoot
      $repoLeaf = Split-Path -Leaf $primaryRoot
      $safeRepo = $repoLeaf -replace '[^A-Za-z0-9._-]', '-'
      $safeBranch = $cleanBranch -replace '[^A-Za-z0-9._-]', '-'
      $wtPath = Join-Path $parentDir "$safeRepo-wt-$safeBranch"
      Invoke-Native -Command 'git' -Arguments @('worktree', 'add', '--no-track', '-b', $cleanBranch, $wtPath, 'origin/main') -FailureMessage "Failed to create worktree at $wtPath"
      Write-Output "Created isolated worktree: $wtPath"
      Write-Output "Branch: $cleanBranch (from origin/main)"
      Write-Output 'Next steps:'
      Write-Output "  1. Set working directory to: `"$wtPath`""
      Write-Output '  2. Run npm ci inside the worktree if linting, testing, auditing, or building there.'
      Write-Output "  3. After shipping and merging, clean up with: git -C `"$primaryRoot`" worktree remove `"$wtPath`""
      return
    }

    $statusRes = Invoke-NativeCapture -Command 'git' -Arguments @('status', '--porcelain')
    if ($statusRes.Stdout.Count -gt 0) {
      throw 'Working tree is dirty. Re-run with -Worktree to isolate this conversation without touching uncommitted work.'
    }
    $curBranchRes = Invoke-NativeCapture -Command 'git' -Arguments @('branch', '--show-current')
    $curBranch = if ($curBranchRes.Stdout.Count -gt 0) { ($curBranchRes.Stdout[0]).Trim() } else { '' }
    if ($curBranch -ne 'main') {
      throw "Current checkout is on '$curBranch' (not 'main'). Re-run with -Worktree so you do not disturb another conversation's branch."
    }

    Invoke-Native -Command 'git' -Arguments @('pull', '--ff-only', 'origin', 'main') -FailureMessage 'Cannot fast-forward local main to origin/main'
    Invoke-Native -Command 'git' -Arguments @('checkout', '--no-track', '-b', $cleanBranch, 'origin/main') -FailureMessage "Failed creating branch '$cleanBranch'"
    Write-Output "Ready on new branch '$cleanBranch' (from latest origin/main)."
  } finally {
    Pop-Location
  }
}

function Invoke-VerifyLocal {
  $root = Get-RepoRoot
  Push-Location -LiteralPath $root
  try {
    Write-Output '=== npm run lint ==='
    Invoke-Native -Command 'npm' -Arguments @('run', 'lint') -FailureMessage 'npm run lint failed'

    if ($SkipTests) {
      Write-Output '=== npm test (SKIPPED via -SkipTests) ==='
    } else {
      Write-Output '=== npm test ==='
      Invoke-Native -Command 'npm' -Arguments @('test') -FailureMessage 'npm test failed'
    }

    Write-Output '=== npm run build + precache.json / version.json validation ==='
    $siteDir = Join-Path $root '_site'
    try {
      Invoke-Native -Command 'npm' -Arguments @('run', 'build') -FailureMessage 'npm run build failed'

      $precachePath = Join-Path $siteDir 'precache.json'
      if (-not (Test-Path -LiteralPath $precachePath)) {
        throw 'Missing _site/precache.json after build.'
      }
      $precache = ConvertFrom-JsonArray -Json (Get-Content -LiteralPath $precachePath -Raw)
      if ($precache.Count -eq 0) {
        throw '_site/precache.json is empty.'
      }
      foreach ($entry in $precache) {
        $rel = (([string]$entry -split '\?')[0]) -replace '/', [System.IO.Path]::DirectorySeparatorChar
        $target = Join-Path $siteDir $rel
        if (-not (Test-Path -LiteralPath $target)) {
          throw "Missing precache file in _site: $rel"
        }
      }
      Write-Output "Verified $($precache.Count) precache files in _site."

      $versionPath = Join-Path $siteDir 'version.json'
      if (-not (Test-Path -LiteralPath $versionPath)) {
        throw 'Missing _site/version.json after build.'
      }
      $stamp = Get-Content -LiteralPath $versionPath -Raw | ConvertFrom-Json
      if ([string]::IsNullOrWhiteSpace([string]$stamp.commit) -or [string]::IsNullOrWhiteSpace([string]$stamp.version)) {
        throw '_site/version.json is missing required commit or version fields.'
      }
      Write-Output "Verified _site/version.json: version=$($stamp.version), commit=$($stamp.commit)"
    } finally {
      if (Test-Path -LiteralPath $siteDir) {
        Remove-Item -LiteralPath $siteDir -Recurse -Force
      }
    }

    $shouldAudit = $Audit -or (Test-SimOrAiChanged)
    if ($shouldAudit) {
      Write-Output '=== npm run audit ==='
      Invoke-Native -Command 'npm' -Arguments @('run', 'audit') -FailureMessage 'npm run audit failed'
    } else {
      Write-Output '=== npm run audit (skipped: no src/sim/, src/ai/, or src/config.js changes) ==='
    }

    Write-Output 'Local quality gate passed.'
  } finally {
    Pop-Location
  }
}

function Invoke-Ship {
  $root = Get-RepoRoot
  Push-Location -LiteralPath $root
  try {
    Ensure-GhAccount

    $curBranchRes = Invoke-NativeCapture -Command 'git' -Arguments @('branch', '--show-current')
    $curBranch = if ($curBranchRes.Stdout.Count -gt 0) { ($curBranchRes.Stdout[0]).Trim() } else { '' }
    if ($curBranch -eq '') {
      throw 'Cannot ship from a detached HEAD. Checkout a feature branch first.'
    }
    if ($curBranch -eq 'main') {
      throw "Refusing to ship directly from 'main'. Work on a feature branch and open a PR."
    }

    $statusRes = Invoke-NativeCapture -Command 'git' -Arguments @('status', '--porcelain')
    if ($statusRes.Stdout.Count -gt 0) {
      throw 'Working tree has uncommitted changes. Commit or stash them before shipping.'
    }

    Write-Output "Pushing branch '$curBranch' to origin..."
    Invoke-Native -Command 'git' -Arguments @('push', '-u', 'origin', 'HEAD') -FailureMessage "git push failed for '$curBranch'"

    $prUrl = ''
    $prNum = ''
    $prView = Invoke-NativeCapture -Command 'gh' -Arguments @('pr', 'view', '--json', 'number,url,state')
    if ($prView.ExitCode -eq 0 -and $prView.Stdout.Count -gt 0) {
      $existingPr = ($prView.Stdout -join "`n") | ConvertFrom-Json
      if ($existingPr.state -eq 'OPEN') {
        $prNum = [string]$existingPr.number
        $prUrl = [string]$existingPr.url
        Write-Output "Reusing open PR #$prNum ($prUrl)."
      }
    }

    if ($prNum -eq '') {
      if ([string]::IsNullOrWhiteSpace($Title)) {
        throw 'No open PR exists for this branch. Provide -Title "<PR title>" to create one.'
      }
      Write-Output 'Creating pull request targeting main...'
      $createArgs = @('pr', 'create', '--base', 'main', '--title', $Title, '--body', $Body)
      $created = Invoke-NativeCapture -Command 'gh' -Arguments $createArgs
      if ($created.ExitCode -ne 0) {
        throw "gh pr create failed: $($created.Output -join "`n")"
      }
      $prViewAfter = Invoke-NativeCapture -Command 'gh' -Arguments @('pr', 'view', '--json', 'number,url,state')
      if ($prViewAfter.ExitCode -ne 0) {
        throw "Unable to read created PR details: $($prViewAfter.Output -join "`n")"
      }
      $newPr = ($prViewAfter.Stdout -join "`n") | ConvertFrom-Json
      $prNum = [string]$newPr.number
      $prUrl = [string]$newPr.url
      Write-Output "Created PR #$prNum ($prUrl)."
    }

    if ($Watch -or $Merge) {
      Write-Output "Waiting for CI checks to register on PR #$prNum..."
      $registered = $false
      $deadline = (Get-Date).AddSeconds(120)
      while ((Get-Date) -lt $deadline) {
        $checksRes = Invoke-NativeCapture -Command 'gh' -Arguments @('pr', 'checks', $prNum, '--json', 'name,state')
        if ($checksRes.Stdout.Count -gt 0) {
          try {
            $rawJson = ($checksRes.Stdout -join "`n").Trim()
            if ($rawJson.StartsWith('[')) {
              $checks = ConvertFrom-JsonArray -Json $rawJson
              if ($checks.Count -gt 0) {
                $registered = $true
                break
              }
            }
          } catch {
            # Still registering checks; retry shortly.
          }
        }
        Start-Sleep -Seconds 5
      }
      if (-not $registered) {
        throw "No CI checks registered on PR #$prNum within 120 seconds."
      }

      Write-Output "Watching CI checks on PR #$prNum..."
      Invoke-Native -Command 'gh' -Arguments @('pr', 'checks', $prNum, '--watch') -FailureMessage "PR #$prNum checks failed"
    }

    if ($Merge) {
      $mergeFlag = if ($MergeMethod -eq 'squash') { '--squash' } else { '--merge' }
      $isLinked = Test-IsLinkedWorktree
      Write-Output "Merging PR #$prNum into main ($mergeFlag)..."
      if ($isLinked) {
        Invoke-Native -Command 'gh' -Arguments @('pr', 'merge', $prNum, $mergeFlag) -FailureMessage "gh pr merge failed for PR #$prNum"
        $remoteCheck = Invoke-NativeCapture -Command 'git' -Arguments @('ls-remote', '--heads', 'origin', $curBranch)
        if ($remoteCheck.ExitCode -eq 0 -and $remoteCheck.Stdout.Count -gt 0) {
          Invoke-Native -Command 'git' -Arguments @('push', 'origin', '--delete', $curBranch) -FailureMessage "Failed deleting remote branch '$curBranch'"
        }
        Invoke-Native -Command 'git' -Arguments @('fetch', 'origin', '--prune') -FailureMessage 'git fetch origin --prune failed'
        $primaryRoot = Get-PrimaryWorktreePath
        Write-Output "Merged PR #$prNum from linked worktree."
        Write-Output 'Run these commands from the primary checkout to clean up:'
        Write-Output "  git -C `"$primaryRoot`" pull --ff-only origin main"
        Write-Output "  git -C `"$primaryRoot`" worktree remove `"$root`""
        Write-Output "  git -C `"$primaryRoot`" branch -D $curBranch"
      } else {
        Invoke-Native -Command 'gh' -Arguments @('pr', 'merge', $prNum, $mergeFlag, '--delete-branch') -FailureMessage "gh pr merge failed for PR #$prNum"
        $onBranch = (Invoke-NativeCapture -Command 'git' -Arguments @('branch', '--show-current')).Stdout
        $curAfter = if ($onBranch.Count -gt 0) { ($onBranch[0]).Trim() } else { '' }
        if ($curAfter -ne 'main') {
          Invoke-Native -Command 'git' -Arguments @('checkout', 'main') -FailureMessage 'Failed switching back to main'
        }
        Invoke-Native -Command 'git' -Arguments @('fetch', 'origin', '--prune') -FailureMessage 'git fetch origin --prune failed'
        Invoke-Native -Command 'git' -Arguments @('pull', '--ff-only', 'origin', 'main') -FailureMessage 'Failed fast-forwarding local main'
        $refCheck = Invoke-NativeCapture -Command 'git' -Arguments @('show-ref', '--verify', '--quiet', "refs/heads/$curBranch")
        if ($refCheck.ExitCode -eq 0) {
          $stateRes = Invoke-NativeCapture -Command 'gh' -Arguments @('pr', 'view', $prNum, '--json', 'state')
          $prState = if ($stateRes.ExitCode -eq 0 -and $stateRes.Stdout.Count -gt 0) {
            [string](($stateRes.Stdout -join "`n") | ConvertFrom-Json).state
          } else {
            ''
          }
          if ($prState -eq 'MERGED') {
            $delFlag = if ($MergeMethod -eq 'squash') { '-D' } else { '-d' }
            Invoke-Native -Command 'git' -Arguments @('branch', $delFlag, $curBranch) -FailureMessage "Failed deleting merged local branch '$curBranch'"
          } else {
            Write-Warning "Local branch '$curBranch' still exists and PR state is '$prState'; leaving it untouched."
          }
        }
        $mainSha = (Invoke-NativeCapture -Command 'git' -Arguments @('rev-parse', 'HEAD')).Stdout[0].Trim()
        Write-Output "Merged PR #$prNum. Local main synced to $mainSha."
      }
      Write-Output 'Next step: verify live deployments with -Action verify-live -Wait'
    }
  } finally {
    Pop-Location
  }
}

function Find-WorkflowRunForCommit {
  param(
    [Parameter(Mandatory = $true)][string]$WorkflowFile,
    [Parameter(Mandatory = $true)][string]$CommitSha
  )
  $res = Invoke-NativeCapture -Command 'gh' -Arguments @(
    'run', 'list',
    '--repo', $script:RepoSlug,
    '--workflow', $WorkflowFile,
    '--branch', 'main',
    '--limit', '15',
    '--json', 'databaseId,headSha,status,conclusion,url,name'
  )
  if ($res.ExitCode -ne 0 -or $res.Stdout.Count -eq 0) {
    return $null
  }
  $raw = ($res.Stdout -join "`n").Trim()
  if ($raw -eq '' -or -not $raw.StartsWith('[')) {
    return $null
  }
  $runs = ConvertFrom-JsonArray -Json $raw
  foreach ($run in $runs) {
    if ($run.headSha -eq $CommitSha) {
      return $run
    }
  }
  return $null
}

function Invoke-VerifyLive {
  $root = Get-RepoRoot
  Push-Location -LiteralPath $root
  try {
    Ensure-GhAccount
    Invoke-Native -Command 'git' -Arguments @('fetch', 'origin', '--prune') -FailureMessage 'git fetch origin --prune failed'

    $targetCommit = $Commit.Trim()
    if ($targetCommit -eq '') {
      $shaRes = Invoke-NativeCapture -Command 'git' -Arguments @('rev-parse', 'origin/main')
      if ($shaRes.ExitCode -ne 0 -or $shaRes.Stdout.Count -eq 0) {
        throw 'Unable to resolve origin/main.'
      }
      $targetCommit = ($shaRes.Stdout[0]).Trim()
    }
    Write-Output "Verifying live deployments for main commit: $targetCommit"

    $workflows = @(@{ Label = 'Deploy to GitHub Pages'; File = 'pages.yml' })
    if (-not $PagesOnly) {
      $workflows += @{ Label = 'Tests (CI)'; File = 'ci.yml' }
    }

    $foundRuns = @{}
    $regDeadline = (Get-Date).AddSeconds(180)
    foreach ($wf in $workflows) {
      $run = Find-WorkflowRunForCommit -WorkflowFile $wf.File -CommitSha $targetCommit
      while ($null -eq $run -and $Wait -and (Get-Date) -lt $regDeadline) {
        Start-Sleep -Seconds 5
        $run = Find-WorkflowRunForCommit -WorkflowFile $wf.File -CommitSha $targetCommit
      }
      if ($null -eq $run) {
        throw "Could not find a $($wf.File) workflow run on main for commit $targetCommit."
      }
      $foundRuns[$wf.File] = $run
      Write-Output "Found $($wf.Label): run $($run.databaseId) ($($run.status)) - $($run.url)"
    }

    foreach ($wf in $workflows) {
      $run = $foundRuns[$wf.File]
      if ($Wait -and $run.status -ne 'completed') {
        Write-Output "Watching $($wf.Label) run $($run.databaseId)..."
        Invoke-Native -Command 'gh' -Arguments @('run', 'watch', [string]$run.databaseId, '--repo', $script:RepoSlug, '--exit-status') -FailureMessage "$($wf.Label) run $($run.databaseId) failed"
      }
      $viewRes = Invoke-NativeCapture -Command 'gh' -Arguments @('run', 'view', [string]$run.databaseId, '--repo', $script:RepoSlug, '--json', 'status,conclusion,url,headSha')
      if ($viewRes.ExitCode -ne 0) {
        throw "Unable to query $($wf.Label) run $($run.databaseId)."
      }
      $final = ($viewRes.Stdout -join "`n") | ConvertFrom-Json
      if ($final.status -ne 'completed' -or $final.conclusion -ne 'success') {
        throw "$($wf.Label) run $($run.databaseId) is $($final.status)/$($final.conclusion) ($($final.url))."
      }
      Write-Output "OK: $($wf.Label) succeeded - $($final.url)"
    }

    Write-Output "Checking live GitHub Pages version stamp at $($script:PagesUrl)version.json..."
    $stampDeadline = (Get-Date).AddMinutes(5)
    $matched = $false
    $lastSeen = 'none'
    while ($true) {
      $unixMs = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
      $versionUrl = "$($script:PagesUrl)version.json?fresh=$unixMs"
      try {
        $stamp = Invoke-RestMethod -Uri $versionUrl -Headers @{ 'Cache-Control' = 'no-cache' } -TimeoutSec 15
        if ($null -ne $stamp -and $stamp.PSObject.Properties['commit']) {
          $lastSeen = [string]$stamp.commit
          if ($lastSeen -eq $targetCommit) {
            $versionText = if ($stamp.PSObject.Properties['version']) { [string]$stamp.version } else { 'unknown' }
            Write-Output "OK: Live Pages serves commit $lastSeen (version $versionText)."
            $matched = $true
            break
          }
        } else {
          $lastSeen = 'missing commit field'
        }
      } catch {
        $lastSeen = $_.Exception.Message
      }
      if (-not $Wait -or (Get-Date) -ge $stampDeadline) {
        break
      }
      Start-Sleep -Seconds 10
    }

    if (-not $matched) {
      throw "Live Pages version.json does not serve $targetCommit (last seen: $lastSeen)."
    }

    $unixMs = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    $indexResp = Invoke-WebRequest -UseBasicParsing -Uri "$($script:PagesUrl)?fresh=$unixMs" -Headers @{ 'Cache-Control' = 'no-cache' } -TimeoutSec 15
    if ($indexResp.StatusCode -ne 200) {
      throw "Live index.html returned HTTP $($indexResp.StatusCode)."
    }
    Write-Output "OK: Live index.html returned HTTP $($indexResp.StatusCode)."

    $precacheResp = Invoke-WebRequest -UseBasicParsing -Uri "$($script:PagesUrl)precache.json?fresh=$unixMs" -Headers @{ 'Cache-Control' = 'no-cache' } -TimeoutSec 15
    if ($precacheResp.StatusCode -ne 200) {
      throw "Live precache.json returned HTTP $($precacheResp.StatusCode)."
    }
    $precacheList = ConvertFrom-JsonArray -Json $precacheResp.Content
    if ($precacheList.Count -eq 0) {
      throw 'Live precache.json is empty.'
    }
    Write-Output "OK: Live precache.json returned HTTP $($precacheResp.StatusCode) with $($precacheList.Count) entries."

    Write-Output "Live verification passed for $($script:PagesUrl) at commit $targetCommit."
  } finally {
    Pop-Location
  }
}

switch ($Action) {
  'configure-local' { Invoke-ConfigureLocal }
  'preflight' { Invoke-Preflight }
  'start' { Invoke-Start }
  'verify-local' { Invoke-VerifyLocal }
  'ship' { Invoke-Ship }
  'verify-live' { Invoke-VerifyLive }
}
