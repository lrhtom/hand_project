param([string]$MySQLHome = $env:HAND_MYSQL_HOME)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot
$dir = Join-Path $root 'data/mysql'

$secret = Join-Path $root '.env.hand'
$init = Join-Path $root 'data/mysql-bootstrap.sql'
$marker = Join-Path $root 'data/native-mysql.ini'
if (-not $MySQLHome -and (Test-Path -LiteralPath $marker)) {
    $base = Get-Content -LiteralPath $marker | Where-Object { $_ -match '^basedir=' } | Select-Object -First 1
    if ($base) { $MySQLHome = ($base -split '=',2)[1].Trim() }
}
if (-not $MySQLHome) {
    $server = Get-Command mysqld.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($server) { $MySQLHome = Split-Path (Split-Path $server.Source) }
}
if (-not $MySQLHome) { throw 'Set HAND_MYSQL_HOME or add the MySQL bin directory to PATH.' }
$exe = (Resolve-Path -LiteralPath (Join-Path $MySQLHome 'bin/mysqld.exe')).Path
[void][IO.Directory]::CreateDirectory($dir)
if (-not (Test-Path $secret)) {
    if (Get-ChildItem $dir -Force) {throw 'Restore original .env.hand first'}
    $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
    $lines = foreach ($name in 'HAND_MYSQL_PASSWORD','HAND_ROOT_PASSWORD') {
        $bytes = New-Object byte[] 32
        $rng.GetBytes($bytes)
        $name + '=' + [BitConverter]::ToString($bytes).Replace('-', '')
    }
    [IO.File]::WriteAllLines($secret,$lines)
}
if (-not (Test-Path $marker)) {
    if (Get-ChildItem $dir -Force) {throw 'Cannot initialize over existing data'}
    $cfg = @"
[mysqld]
basedir=$($MySQLHome.Replace('\','/'))
datadir=$($dir.Replace('\','/'))
bind-address=127.0.0.1
port=33727
mysqlx=OFF
local-infile=OFF
secure-file-priv=NULL
character-set-server=utf8mb4
collation-server=utf8mb4_0900_bin
innodb-redo-log-capacity=64M
skip-log-bin
log-error=hand.err
pid-file=hand.pid
"@
    [IO.File]::WriteAllText($marker,$cfg,[Text.UTF8Encoding]::new($false))
}
$defaults = "--defaults-file=$marker"
if (Test-Path "$dir/hand.pid") {
    $serverId = [int](Get-Content "$dir/hand.pid" -First 1)
    if ((Get-Process -Id $serverId -ErrorAction SilentlyContinue).Path -eq $exe) { Write-Output 'Project MySQL already running'; return }
}
if (-not (Get-ChildItem $dir -Force)) {
    $secrets = Get-Content $secret -Raw | ConvertFrom-StringData
    foreach ($key in 'HAND_MYSQL_PASSWORD','HAND_ROOT_PASSWORD') {
        if ($secrets[$key] -cnotmatch '^[0-9A-F]{64}$') {throw 'Invalid generated secret'}
    }
    $bootstrap = @"
ALTER USER 'root'@'localhost' IDENTIFIED BY '$($secrets.HAND_ROOT_PASSWORD)';
CREATE DATABASE IF NOT EXISTS hand_studio CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin;
CREATE USER IF NOT EXISTS 'hand_app'@'localhost' IDENTIFIED BY '$($secrets.HAND_MYSQL_PASSWORD)';
GRANT ALL ON hand_studio.* TO 'hand_app'@'localhost';
"@
    [IO.File]::WriteAllText($init,$bootstrap,[Text.UTF8Encoding]::new($false))
    & $exe $defaults --initialize-insecure
    if ($LASTEXITCODE) {throw 'See data/mysql/hand.err'}
}
$arguments = @("--defaults-file=""$marker""")
if (Test-Path $init) {$arguments += "--init-file=""$init"""}
$process = Start-Process -FilePath $exe -ArgumentList $arguments -WindowStyle Hidden -PassThru
for ($i=0; $i -lt 240; $i++) {
    if ($process.HasExited -and $process.ExitCode -ne 0) {throw 'See data/mysql/hand.err'}
    if (Test-Path "$dir/hand.pid") {
        $client = [Net.Sockets.TcpClient]::new()
        try {
            $client.Connect('127.0.0.1',33727)
            $runningId = [int](Get-Content "$dir/hand.pid" -First 1)
            if ((Get-Process -Id $runningId -ErrorAction SilentlyContinue).Path -eq $exe) {
                Write-Output "MySQL started on 127.0.0.1:33727 (PID $runningId)"
                return
            }
        } catch [Net.Sockets.SocketException] {} finally {$client.Dispose()}
    }
    Start-Sleep -Seconds 1
}
throw 'MySQL startup timed out'
