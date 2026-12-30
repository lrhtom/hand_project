param([switch]$Stop)
$ErrorActionPreference = 'Stop'
$homeDir = Join-Path $env:LOCALAPPDATA 'HandStudio2027'
$reports = Join-Path $homeDir 'quality'
$python = Join-Path $homeDir 'python\Scripts\python.exe'
New-Item -ItemType Directory -Force -Path $reports | Out-Null
$flag = Join-Path $reports 'stop'
if ($Stop) {
    New-Item -ItemType File -Force -Path $flag | Out-Null
    Write-Output 'Stopping after the current browser test.'
    return
}
if (-not (Test-Path -LiteralPath $python)) { throw 'Run npm run start first.' }
if (Test-Path -LiteralPath $flag) { Remove-Item -LiteralPath $flag }
$worker = Start-Process -FilePath $python -ArgumentList @('-m', 'hand.quality_loop') `
    -WorkingDirectory (Join-Path $PSScriptRoot '..\backend') -WindowStyle Hidden -PassThru
Write-Output "Quality worker $($worker.Id) started. One instance per machine. Reports in $reports."
