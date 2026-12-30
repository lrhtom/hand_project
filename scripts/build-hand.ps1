$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot
$source=Join-Path $root 'frontend\web'
$stage=Join-Path $env:LOCALAPPDATA ('HandStudio2027\build-' + [guid]::NewGuid().ToString('N'))
[void][IO.Directory]::CreateDirectory($stage)
try {
    robocopy $source $stage /E /XD node_modules dist dist-hand .git /NFL /NDL /NJS /NJH /NP
    if ($LASTEXITCODE -ge 8) { throw 'Could not stage the browser source' }
    Push-Location $stage
    try {
        pnpm install --frozen-lockfile --ignore-scripts
        if ($LASTEXITCODE) { throw 'pnpm install failed' }
        node --test test-hand/*.test.js
        if ($LASTEXITCODE) { throw 'Hand recognition or model tests failed' }
        pnpm run build:hand
        if ($LASTEXITCODE) { throw 'Student build failed' }
        $built = Join-Path $stage 'dist-hand'
        $target = Join-Path $source 'dist-hand'
        if (-not (Test-Path -LiteralPath "$built\index.html" -PathType Leaf)) {
            throw 'Build output is incomplete'
        }
        robocopy $built $target /E /NFL /NDL /NJS /NJH /NP
        if ($LASTEXITCODE -ge 8) { throw 'Asset copy failed' }

        # Remove only stale Vite bundles after the new build has been copied.
        $assets = Join-Path $target 'assets'
        $expected = [IO.Path]::GetFullPath((Join-Path $root 'frontend\web\dist-hand\assets'))
        if ((Resolve-Path -LiteralPath $assets).Path -ne $expected) { throw 'Unexpected asset directory' }
        Get-ChildItem -LiteralPath $assets -File | Where-Object {
            $_.Name -match '-[\w-]{8}\.(js|css)$' -and
            -not (Test-Path -LiteralPath (Join-Path "$built\assets" $_.Name))
        } | ForEach-Object { Remove-Item -LiteralPath $_.FullName }
    } finally { Pop-Location }
} finally {
    $parent=[IO.Path]::GetFullPath((Join-Path $env:LOCALAPPDATA 'HandStudio2027'))
    $resolved=(Resolve-Path -LiteralPath $stage).Path
    if ((Split-Path $resolved) -eq $parent -and (Split-Path $resolved -Leaf) -match '^build-[0-9a-f]{32}$') {
        Remove-Item -LiteralPath $resolved -Recurse -Force
    }
}
