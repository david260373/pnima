$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$zip = Join-Path $root 'pnima-deploy.zip'

$include = @(
  'index.html', 'sw.js', 'manifest.webmanifest', 'favicon.svg',
  'config.example.js', 'netlify.toml', 'firebase.json', 'firestore.rules', 'README.md'
)

if (Test-Path $zip) { Remove-Item $zip -Force }

$staging = Join-Path $env:TEMP ('pnima-deploy-' + [guid]::NewGuid().ToString())
New-Item -ItemType Directory -Path $staging | Out-Null
try {
  foreach ($name in $include) {
    $src = Join-Path $root $name
    if (Test-Path $src) { Copy-Item $src (Join-Path $staging $name) }
  }
  $configSrc = Join-Path $root 'config.js'
  if (-not (Test-Path $configSrc)) { $configSrc = Join-Path $root 'config.example.js' }
  if (Test-Path $configSrc) { Copy-Item $configSrc (Join-Path $staging 'config.js') }
  Compress-Archive -Path (Join-Path $staging '*') -DestinationPath $zip -Force
  Write-Output "ZIP=$zip"
}
finally {
  Remove-Item $staging -Recurse -Force -ErrorAction SilentlyContinue
}