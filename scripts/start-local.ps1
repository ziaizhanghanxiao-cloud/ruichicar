# Start the local RICH Millet dev backend (MySQL test instance on 3307 + Node API on 8787).
# Usage: powershell -NoProfile -ExecutionPolicy Bypass -File scripts/start-local.ps1
$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot
$Server = Join-Path $Root 'server'
$MysqlData = Join-Path (Split-Path -Parent $Root) 'work\mysql-test\data'
$Mysqld = 'C:\Program Files\MySQL\MySQL Server 8.0\bin\mysqld.exe'

function Test-Port([int]$Port) {
  return [bool](Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue)
}

if (-not (Test-Port 3307)) {
  if (-not (Test-Path $MysqlData)) { throw "MySQL test data directory not found: $MysqlData" }
  if (-not (Test-Path $Mysqld)) { throw "mysqld not found: $Mysqld" }
  $mysqlArgs = '--no-defaults --datadir="' + $MysqlData + '" --port=3307 --bind-address=127.0.0.1 --console'
  Start-Process -FilePath $Mysqld -ArgumentList $mysqlArgs `
    -RedirectStandardOutput (Join-Path (Split-Path -Parent $MysqlData) 'mysqld.out.log') `
    -RedirectStandardError (Join-Path (Split-Path -Parent $MysqlData) 'mysqld.err.log') `
    -WindowStyle Hidden
  for ($i = 0; $i -lt 30; $i++) {
    if (Test-Port 3307) { break }
    Start-Sleep -Seconds 1
  }
  if (-not (Test-Port 3307)) { throw 'MySQL on 3307 did not start; see work/mysql-test/mysqld.err.log' }
  Write-Host 'MySQL test instance started on 3307.'
} else {
  Write-Host 'MySQL test instance already running on 3307.'
}

if (-not (Test-Port 8787)) {
  $node = (Get-Command node -ErrorAction SilentlyContinue)
  if (-not $node) { throw 'Node.js not found in PATH.' }
  Start-Process -FilePath $node.Source -ArgumentList 'src\server.js' -WorkingDirectory $Server `
    -RedirectStandardOutput (Join-Path $Server 'server.out.log') `
    -RedirectStandardError (Join-Path $Server 'server.err.log') `
    -WindowStyle Hidden
  for ($i = 0; $i -lt 30; $i++) {
    try {
      $health = Invoke-RestMethod 'http://127.0.0.1:8787/api/health' -TimeoutSec 2
      if ($health.ok) { break }
    } catch {}
    Start-Sleep -Seconds 1
  }
}

try {
  $health = Invoke-RestMethod 'http://127.0.0.1:8787/api/health' -TimeoutSec 3
  Write-Host ("Backend ready: http://127.0.0.1:8787  (db=" + $health.data.db + ")")
} catch {
  throw 'Backend is not healthy; see server/server.err.log'
}
