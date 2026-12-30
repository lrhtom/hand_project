param([switch]$Persistent)
$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot
$secret=Join-Path $root 'data\queue.key'
if (-not (Test-Path -LiteralPath $secret)) {
    $bytes=New-Object byte[] 32
    [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
    [IO.File]::WriteAllText($secret,[BitConverter]::ToString($bytes).Replace('-',''))
}
$env:HAND_QUEUE_SECRET=[IO.File]::ReadAllText($secret).Trim()
if (Test-Path -LiteralPath "$root\data\queue.persistent") { $Persistent=$true }
$files=@('-f',"$root\deploy\compose.yaml")
if ($Persistent) { $files+=@('-f',"$root\deploy\storage.yaml") }
docker compose @files up -d --wait
if($LASTEXITCODE){throw 'Queue startup failed'}
if($Persistent) { [IO.File]::WriteAllText("$root\data\queue.persistent",'1') }
[IO.File]::WriteAllText("$root\data\queue.enabled",'1')
$runtime=Join-Path $env:LOCALAPPDATA 'HandStudio2027\python\Scripts\python.exe'
if ($env:HAND_TEST_DATABASE -eq '1') { throw 'Use the isolated queue check for tests.' }
foreach ($job in @('-m celery -A hand.operations:app worker --pool=solo --concurrency=1 --loglevel=WARNING','-m hand.operations')) {
    $existing=Get-CimInstance Win32_Process -Filter "Name='python.exe'" | Where-Object {
        $_.ExecutablePath -eq $runtime -and $_.CommandLine.TrimEnd().EndsWith($job)
    }
    if (-not $existing) {
        $suffix=if ($job.StartsWith('-m celery')) {'worker'} else {'relay'}
        Start-Process -FilePath $runtime -WorkingDirectory "$root\backend" -ArgumentList $job -WindowStyle Hidden -RedirectStandardError "$root\data\$suffix.log"
    }
}
