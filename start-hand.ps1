param([int]$Port=8727,[switch]$SetupOnly)
$ErrorActionPreference='Stop'
$root = $PSScriptRoot

function Test-HandFrontendBuildRequired {
    $web = Join-Path $root 'frontend\web'
    $index = Join-Path $web 'dist-hand\index.html'
    if (-not (Test-Path -LiteralPath $index -PathType Leaf)) { return $true }

    $builtAt = (Get-Item -LiteralPath $index).LastWriteTimeUtc
    $inputs = @(
        'hand.html', 'vite.hand.mjs', 'package.json', 'pnpm-lock.yaml',
        'src\views\module_hand', 'src\layouts\StudentFrame.vue',
        'public\models'
    )
    foreach ($relativePath in $inputs) {
        $inputPath = Join-Path $web $relativePath
        $changed = Get-ChildItem -LiteralPath $inputPath -File -Recurse |
            Where-Object { $_.LastWriteTimeUtc -gt $builtAt } |
            Select-Object -First 1
        if ($changed) { return $true }
    }
    return $false
}

$runtime = Join-Path $env:LOCALAPPDATA 'HandStudio2027\python'
$python = Join-Path $runtime 'Scripts\python.exe'
if (-not (Test-Path $python)) {
    uv venv $runtime --python 3.12
    if ($LASTEXITCODE) { throw 'Python 3.12 environment creation failed' }
}
uv pip install --python $python -r "$root\backend\hand\requirements.txt" --quiet
if ($LASTEXITCODE) { throw 'Install failed' }
& "$root\scripts\start-hand-mysql.ps1"
Push-Location "$root\backend"
try {
    $env:HAND_TEST_DATABASE = '0'
    & $python -m hand.db
    if ($LASTEXITCODE) { throw 'MySQL readiness or schema failure' }
    if (Test-Path "$root\data\mysql-bootstrap.sql") {
        Remove-Item -LiteralPath "$root\data\mysql-bootstrap.sql"
    }
    if (Test-HandFrontendBuildRequired) {
        Write-Host 'Building the student frontend...'
        & "$root\scripts\build-hand.ps1"
    }
    if (-not $SetupOnly) {
        if (-not $env:HAND_AUTOBACKUP) { $env:HAND_AUTOBACKUP='1' }
        if ($env:HAND_ENABLE_QUEUE -eq '1' -or (Test-Path -LiteralPath "$root\data\queue.enabled")) {
            try {
                & "$root\scripts\start-hand-queue.ps1"
            } catch {
                Write-Warning 'Queue is unavailable. The site will save pending events in MySQL.'
            }
        }
        $queueSecret=Join-Path $root 'data\queue.key'
        if ((Test-Path -LiteralPath $queueSecret) -and -not $env:HAND_QUEUE_SECRET) {
            $env:HAND_QUEUE_SECRET=[IO.File]::ReadAllText($queueSecret).Trim()
        }
        Write-Host "Starting student frontend and API at http://127.0.0.1:$Port/"
        & $python -m uvicorn hand_entry:app --host 127.0.0.1 --port $Port
        if ($LASTEXITCODE) { throw 'Server stopped unexpectedly' }
    }
} finally {
    Pop-Location
}
