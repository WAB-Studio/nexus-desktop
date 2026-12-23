# The CI checks on this PC (docs/flujo.md): UI tests, sidecar build, format, clippy and core tests, at a low
# priority. Not while a competitive game runs: then it exits 2 and the PR's CI checks instead. A game opened midway
# pauses the compilers until it closes. Run from the repo: powershell -File scripts/check.ps1
# Passed on a commit with nothing uncommitted, it pushes refs/checked/<branch> to that commit: the PR's CI then
# skips the checks it would repeat. Run it before pushing the branch, so the mark is there when the CI starts.

$ErrorActionPreference = 'Stop'

# Competitive games only: idle ones (Balatro, Scritchy Scratchy) don't count.
$Games = @(
    'VALORANT-Win64-Shipping', 'League of Legends', 'cs2', 'FortniteClient-Win64-Shipping', 'r5apex', 'r5apex_dx12',
    'Overwatch', 'RainbowSix', 'RainbowSix_Vulkan', 'RocketLeague', 'dota2', 'TslGame', 'cod', 'Marvel-Win64-Shipping',
    'deadlock', 'EscapeFromTarkov'
)
# What compiles: paused while a game runs. Never node, nexus or the shell.
$Compilers = @('cargo', 'rustc', 'link', 'lld-link', 'cl', 'clang', 'build-script-build')

Add-Type -Namespace Nexus -Name Ntdll -MemberDefinition @'
[DllImport("ntdll.dll")] public static extern int NtSuspendProcess(IntPtr handle);
[DllImport("ntdll.dll")] public static extern int NtResumeProcess(IntPtr handle);
'@

function Get-Game {
    Get-Process -Name $Games -ErrorAction SilentlyContinue | Select-Object -First 1
}

function Set-Compilers([bool]$Paused) {
    foreach ($p in Get-Process -Name $Compilers -ErrorAction SilentlyContinue) {
        try {
            if ($Paused) { [void][Nexus.Ntdll]::NtSuspendProcess($p.Handle) }
            else { [void][Nexus.Ntdll]::NtResumeProcess($p.Handle) }
        } catch {}
    }
}

# Runs one step, pausing it while a game runs; stops the script when it fails.
function Invoke-Step([string]$Name, [string]$File, [string]$Arguments) {
    Write-Host "== $Name"
    $step = Start-Process -FilePath $File -ArgumentList $Arguments -NoNewWindow -PassThru
    $null = $step.Handle # keeps the exit code readable
    $paused = $false
    while (-not $step.WaitForExit(3000)) {
        $game = Get-Game
        if ($game -and -not $paused) {
            Write-Host "   paused: $($game.ProcessName) is running"
            Set-Compilers $true
            $paused = $true
        } elseif (-not $game -and $paused) {
            Write-Host '   resumed'
            Set-Compilers $false
            $paused = $false
        }
    }
    if ($step.ExitCode -ne 0) {
        Write-Host "== $Name failed ($($step.ExitCode))"
        exit 1
    }
}

$game = Get-Game
if ($game) {
    Write-Host "busy: $($game.ProcessName) is running; the PR's CI checks instead"
    exit 2
}

# Children inherit the priority: the PC stays usable while it compiles.
(Get-Process -Id $PID).PriorityClass = 'BelowNormal'
$env:PATH = "$env:USERPROFILE\.cargo\bin;$env:PATH"
if (-not $env:LIBCLANG_PATH) { $env:LIBCLANG_PATH = 'C:\Program Files\LLVM\bin' }
$cargo = 'cargo'
$manifest = '--manifest-path src-tauri/Cargo.toml'

# What it checks is this commit only if nothing is uncommitted, now and at the end.
$head = git rev-parse HEAD
$branch = git branch --show-current
$clean = -not (git status --porcelain)

Invoke-Step 'UI tests' 'cmd.exe' '/c npm test'
Invoke-Step 'Claude sidecar tests' 'cmd.exe' '/c npm test --prefix sidecar/claude'
Invoke-Step 'Claude sidecar build' 'cmd.exe' '/c npm run build:sidecar'
Invoke-Step 'Core format' $cargo "fmt $manifest --check"
Invoke-Step 'Core clippy' $cargo "clippy $manifest --all-targets -- -D warnings"
Invoke-Step 'Core tests' $cargo "test $manifest"
Write-Host '== all checks passed'

if ($clean -and $branch -and -not (git status --porcelain) -and (git rev-parse HEAD) -eq $head) {
    git push -q -f origin "${head}:refs/checked/$branch"
    if ($LASTEXITCODE -eq 0) { Write-Host "== marked as checked for the PR's CI: $branch at $($head.Substring(0, 8))" }
    else { Write-Host '== not marked: the push failed; the PR''s CI checks instead' }
} else {
    Write-Host '== not marked: uncommitted changes or no branch; the PR''s CI checks instead'
}
