# Build the WeChat Cloud Hosting "code package" zip (zip root = server/)
# Usage: powershell -NoProfile -ExecutionPolicy Bypass -File scripts/prepare-cloud-package.ps1
#
# IMPORTANT: cloud build machines unpack with POSIX zip rules. PowerShell's
# Compress-Archive on Windows writes backslashes inside zip entry names, which
# makes that unpack step fail before Docker even starts. This script builds the
# zip with explicit forward-slash entry names instead.
$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot
$Server = Join-Path $Root 'server'
$OutDir = Join-Path $Root 'dist'
$Stage = Join-Path $OutDir 'cloud-stage'
$Zip = Join-Path $OutDir 'rich-millet-cloud.zip'

if (-not (Test-Path (Join-Path $Server 'Dockerfile'))) { throw 'server/Dockerfile not found' }
if (-not (Test-Path (Join-Path $Server 'package-lock.json'))) {
  Write-Warning 'server/package-lock.json not found; Dockerfile falls back to npm install'
}

if (Test-Path $Stage) { Remove-Item $Stage -Recurse -Force }
New-Item -ItemType Directory -Force -Path $Stage | Out-Null

$exclude = @('node_modules', 'data', '.env', '.env.local', '.env.*', '.seed-media-cache.json', 'uploads', 'uploads-backup*', 'test', 'tests', '*.log')
Get-ChildItem $Server -Force | Where-Object {
  $name = $_.Name
  $skip = $false
  foreach ($pattern in $exclude) { if ($name -like $pattern) { $skip = $true } }
  -not $skip
} | ForEach-Object {
  Copy-Item $_.FullName -Destination $Stage -Recurse -Force
}

if (Test-Path $Zip) { Remove-Item $Zip -Force }

Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem

$zipStream = [System.IO.File]::Open($Zip, [System.IO.FileMode]::Create, [System.IO.FileAccess]::ReadWrite, [System.IO.FileShare]::None)
try {
  $archive = New-Object System.IO.Compression.ZipArchive($zipStream, [System.IO.Compression.ZipArchiveMode]::Create)
  try {
    Get-ChildItem $Stage -Recurse -File -Force | ForEach-Object {
      $relative = $_.FullName.Substring($Stage.Length + 1).Replace('\', '/')
      if ($relative -match '\\') { throw "invalid backslash in entry name: $relative" }
      $entry = $archive.CreateEntry($relative, [System.IO.Compression.CompressionLevel]::Optimal)
      try {
        $entry.LastWriteTime = [System.DateTimeOffset]::new($_.LastWriteTime)
      } catch {}
      $entryStream = $entry.Open()
      try {
        $fileStream = [System.IO.File]::OpenRead($_.FullName)
        try { $fileStream.CopyTo($entryStream) } finally { $fileStream.Dispose() }
      } finally {
        $entryStream.Dispose()
      }
    }
  } finally {
    $archive.Dispose()
  }
} finally {
  $zipStream.Dispose()
}

# Fail loudly if a path separator is wrong; the cloud unpacker rejects such zips.
$verifyArchive = [System.IO.Compression.ZipFile]::OpenRead($Zip)
try {
  $badEntries = @($verifyArchive.Entries | Where-Object { $_.FullName -match '\\' })
  if ($badEntries.Count -gt 0) {
    throw "zip contains backslash entry names: $($badEntries[0].FullName)"
  }
} finally {
  $verifyArchive.Dispose()
}

$sizeMb = [math]::Round((Get-Item $Zip).Length / 1MB, 2)
$hash = (Get-FileHash $Zip -Algorithm SHA256).Hash
Set-Content -Path (Join-Path $OutDir 'rich-millet-cloud.sha256.txt') -Value "$hash  rich-millet-cloud.zip" -Encoding ASCII
Write-Host "Created: $Zip ($sizeMb MB)"
Write-Host "SHA256: $hash"
Write-Host 'Verified: zip entry names use forward slashes (POSIX cloud build safe).'
Write-Host 'Upload it in WeChat Cloud Hosting console: Service -> Deploy -> Code package.'
Write-Host 'Configure env vars (see docs/DEPLOY.md) and keep the service port at 80.'
