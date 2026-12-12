$ErrorActionPreference = 'Stop'
$root = (Resolve-Path "$PSScriptRoot\..\..").Path
$work = Join-Path ([IO.Path]::GetTempPath()) ("jwoo-build-"+[guid]::NewGuid())
$stage = Join-Path $work stage
$out = Join-Path $root 'artifacts\vocal-windows'
$upstream = '08222cb7c48c4ab47faa34a6efc34e2c00898a1e'
function Check { if ($LASTEXITCODE -ne 0) { throw "Native command failed: $LASTEXITCODE" } }
New-Item -ItemType Directory -Force $work,$stage,$out | Out-Null
try {
  git init -q "$work\OpenUtau"; Check
  git -C "$work\OpenUtau" remote add origin https://github.com/openutau/OpenUtau.git; Check
  git -C "$work\OpenUtau" fetch --depth 1 origin $upstream; Check
  git -C "$work\OpenUtau" checkout --detach FETCH_HEAD; Check
  if ((git -C "$work\OpenUtau" rev-parse HEAD).Trim() -ne $upstream) { throw 'Upstream mismatch' }
  python "$root\vocal-engine\native\prepare-upstream.py" "$work\OpenUtau"; Check
  foreach ($d in 'engine','src','runtime','licenses','vocal-engine') { New-Item -ItemType Directory "$stage\$d" | Out-Null }
  $sdk = (dotnet --list-sdks | ForEach-Object { ($_ -split ' ')[0] } | Where-Object { $_ -match '^10\.0\.\d+$' } | Select-Object -Last 1)
  if (!$sdk) { throw '.NET 10 SDK missing' }
  @{sdk=@{version=$sdk;rollForward='disable'}} | ConvertTo-Json -Compress | Set-Content "$work\global.json" -Encoding ascii
  Push-Location $work
  try {
    dotnet --version; Check
    dotnet restore "$root\vocal-engine\native\JwooRender.csproj" -r win-x64 "-p:OpenUtauRoot=$work\OpenUtau" --disable-parallel -m:1; Check
    dotnet publish "$root\vocal-engine\native\JwooRender.csproj" -c Release -r win-x64 --self-contained true --no-restore "-p:OpenUtauRoot=$work\OpenUtau" -m:1 -o "$stage\engine"; Check
  } finally { Pop-Location }
  $node = (Get-Command node.exe).Source
  if ($env:JWOO_STAGE1_PACKAGE_COMPACT -eq '1') { & $node "$root\vocal-engine\stage1-package-size.mjs" $work; Check }
  Copy-Item $node "$stage\runtime\node.exe"
  $license = Join-Path (Split-Path $node) 'LICENSE'
  if (!(Test-Path $license)) { throw 'Node license missing' }
  Copy-Item $license "$stage\licenses\Node-LICENSE.txt"
  Copy-Item "$work\OpenUtau\LICENSE.txt" "$stage\licenses\OpenUtau-LICENSE.txt"
  Copy-Item "$root\src\vocal-core.js" "$stage\src\"
  Copy-Item "$root\src\vocal-workflow.js","$root\src\vocal-analysis.js","$root\src\vocal-tuning.js","$root\src\vocal-timing.js" "$stage\src\"
  Copy-Item "$root\vocal-engine\analysis-service.mjs","$root\vocal-engine\tuning-service.mjs","$root\vocal-engine\timing-service.mjs" "$stage\vocal-engine\"
  if ($env:JWOO_ANALYZER) {
    Copy-Item $env:JWOO_ANALYZER "$stage\engine\jwoo_world_analysis.exe"
    Copy-Item $env:JWOO_WORLD_LICENSE "$stage\licenses\WORLD-LICENSE.txt"
    Copy-Item $env:JWOO_STRETCH_LICENSE "$stage\licenses\Signalsmith-Stretch-LICENSE.txt"
    Copy-Item $env:JWOO_LINEAR_LICENSE "$stage\licenses\Signalsmith-Linear-LICENSE.txt"
  }
  Copy-Item "$root\vocal-engine\server.mjs","$root\vocal-engine\wav-gate.mjs","$root\vocal-engine\install-manager.mjs","$root\vocal-engine\voice-catalog.mjs","$root\vocal-engine\desktop-entry.mjs","$root\vocal-engine\session-store.mjs","$root\vocal-engine\engine-updater.mjs","$root\vocal-engine\update-policy.mjs","$root\vocal-engine\desktop-bootstrap.mjs","$root\vocal-engine\stage5-installed-e2e.mjs","$root\vocal-engine\review-site.mjs" "$stage\vocal-engine\"
  if ($env:JWOO_STAGE7_RELEASE -eq '1') { if (!(Test-Path "$root\dist\index.html")) { throw 'Review site missing' }; Copy-Item "$root\dist" "$stage\vocal-engine\review-site" -Recurse }
  & "$stage\runtime\node.exe" --check "$stage\vocal-engine\wav-gate.mjs"; Check
  Copy-Item "$root\vocal-engine\windows\setup.mjs","$root\vocal-engine\windows\Install.ps1","$root\vocal-engine\windows\Install.cmd","$root\vocal-engine\windows\Add-Voice.ps1","$root\vocal-engine\windows\Add-Voice.cmd","$root\vocal-engine\voice-import.mjs" "$stage\"
  '{"type":"module"}' | Set-Content "$stage\package.json" -Encoding ascii
  $env:JWOO_ENGINE_DATA = "$work\smoke"
  $result = & "$stage\engine\JwooRender.exe" list; Check
  if (($result | ConvertFrom-Json).Count -ne 0) { throw 'Unexpected singers in fresh profile' }
  if ($env:JWOO_STAGE0_V17_POC -eq '1') {
    & "$stage\runtime\node.exe" "$root\vocal-engine\stage0-chiaki-v17-poc.mjs" "$stage\engine\JwooRender.exe" --ci-stage0-official-chiaki; Check
  }
  # Existing pinned compatibility-only test; never add downloaded assets to stage.
  if ($env:JWOO_STAGE0_MALE_COMPAT_POC -eq '1') {
    throw 'MALE_SOURCE_AUTHORIZATION_REQUIRED: automated MediaFire retrieval disabled'
  }
  if ($env:JWOO_STAGE1_REAL_INSTALL -eq '1') {
    & "$stage\runtime\node.exe" "$root\vocal-engine\stage1-real-install.mjs" "$stage\engine\JwooRender.exe" --ci-stage1-managed-install; Check
  }
  if ($env:JWOO_STAGE0_PACKAGE_POC -eq '1') {
    & "$root\vocal-engine\stage0-package-windows.ps1" -Stage $stage
  }
  if ($env:JWOO_STAGE3_PACKAGE_TEST -eq '1') {
    & "$stage\runtime\node.exe" "$root\vocal-engine\stage4-real-update.mjs" "$stage" --ci-stage4-update; Check
    & "$root\vocal-engine\stage3-package-windows.ps1" -Stage $stage -Out $out
  }
  if ($env:JWOO_DESKTOP_NATIVE_CANDIDATE -eq '1') {
    if ($env:CI -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or $env:JWOO_STAGE7_RELEASE -ne '1') { throw 'Hosted Studio candidate only' }
    Push-Location $root
    try {
      & $node "$root\desktop\verify-native-candidate.mjs" $stage (Join-Path $out 'J-WOO Studio win-x64 candidate'); Check
    } finally { Pop-Location }
  }
  if ($env:JWOO_WIN_PREPARED_STAGE -eq '1') {
    if ($env:CI -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted') { throw 'Hosted prepared fixture only' }
    $preparedOut = Join-Path $env:RUNNER_TEMP 'jwoo-prepared-win'
    python "$root\research\live-audio\stage-windows-prepared-preview.py" --native-stage $stage --electron "$env:RUNNER_TEMP\electron-v45.6.1-win32-x64.zip" --site $env:JWOO_PREPARED_WIN_SITE --packer $env:JWOO_PREPARED_WIN_PACKER --out $preparedOut --revision $env:GITHUB_SHA; Check
    return
  }
  Compress-Archive -Path "$stage\*" -DestinationPath "$out\J-WOO-Vocal-Engine-win-x64-preview.zip" -Force
  (Get-FileHash "$out\J-WOO-Vocal-Engine-win-x64-preview.zip" -Algorithm SHA256).Hash | Set-Content "$out\J-WOO-Vocal-Engine-win-x64-preview.zip.sha256"
} finally { Remove-Item $work -Recurse -Force }
