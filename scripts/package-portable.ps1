# Builds the portable Windows zip from a built Flow.exe: the app, its sidecar scripts, the
# "portable" marker that keeps its data next to it (src-tauri/src/portable.rs) and a README.
param(
  [Parameter(Mandatory)] [string] $Binary,
  [Parameter(Mandatory)] [string] $Destination
)
$ErrorActionPreference = 'Stop'

$staging = Join-Path ([IO.Path]::GetTempPath()) ("flow-portable-" + [guid]::NewGuid())
New-Item -ItemType Directory -Path $staging | Out-Null
try {
  Copy-Item $Binary (Join-Path $staging 'Flow.exe')
  # The same files the installer ships, at the same paths, read from the bundle config.
  $config = Get-Content 'src-tauri/tauri.conf.json' -Raw | ConvertFrom-Json
  foreach ($resource in $config.bundle.resources) {
    $target = Join-Path $staging $resource
    New-Item -ItemType Directory -Force -Path (Split-Path $target) | Out-Null
    Copy-Item (Join-Path 'src-tauri' $resource) $target
  }
  New-Item -ItemType File -Path (Join-Path $staging 'portable') | Out-Null
  Copy-Item 'packaging/windows-portable/README.txt' $staging
  Compress-Archive -Path (Join-Path $staging '*') -DestinationPath $Destination -Force
  Write-Output "staged $Destination"
} finally {
  Remove-Item -Recurse -Force $staging
}
