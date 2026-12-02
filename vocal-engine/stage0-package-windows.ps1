# Disposable Windows installer technical proof only; no live user installation.
param([Parameter(Mandatory=$true)][string]$Stage)
$ErrorActionPreference='Stop'
if($env:CI -ne 'true' -or $env:JWOO_STAGE0_PACKAGE_POC -ne '1'){throw 'CI-only packaging proof'}
$root=Join-Path $env:RUNNER_TEMP ('jwoo-installer-poc-'+[guid]::NewGuid().ToString('N'))
if(Test-Path $root){throw 'Unexpected preexisting probe root'}
New-Item -ItemType Directory $root | Out-Null
$oldData=$env:JWOO_ENGINE_DATA
$oldCache=$env:JWOO_ENGINE_CACHE
try {
  $payload=Join-Path $root 'payload'
  $target=Join-Path $root 'installed'
  $setup=Join-Path $root 'J-WOO-Setup-PoC.exe'
  $nsi=Join-Path $root 'installer.nsi'
  New-Item -ItemType Directory $payload | Out-Null
  foreach($part in 'engine','runtime','src','licenses','vocal-engine','package.json'){
    Copy-Item -LiteralPath (Join-Path $Stage $part) -Destination $payload -Recurse
  }
  $tool=Get-Command makensis.exe -ErrorAction SilentlyContinue
  if($tool){$nsis=$tool.Source}else{$nsis=Join-Path ([Environment]::GetEnvironmentVariable('ProgramFiles(x86)')) 'NSIS\makensis.exe'}
  if(!(Test-Path $nsis)){throw 'NSIS compiler unavailable'}
  & $nsis /VERSION
  if($LASTEXITCODE -ne 0){throw 'NSIS version check failed'}
  $files=@(Get-ChildItem -LiteralPath $payload -File -Recurse -Force)
  $dirs=@(Get-ChildItem -LiteralPath $payload -Directory -Recurse -Force | Sort-Object {$_.FullName.Length} -Descending)
  if($files.Count -lt 10){throw 'Actual engine payload missing'}
  function Relative($p){$p.Substring($payload.Length+1)}
  function Safe($s){if($s -match '["$\r\n]'){throw 'Unsafe NSIS path'};return $s}
  $target=Safe $target; $setup=Safe $setup; $payload=Safe $payload
  $lines=@(
    'Unicode true','Name "J-WOO Engine Packaging PoC"','RequestExecutionLevel user','CRCCheck force','SetCompressor /SOLID lzma',
    ('OutFile "'+$setup+'"'),('InstallDir "'+$target+'"'),'Page instfiles','UninstPage instfiles',
    'Function .onInit',('StrCmp $INSTDIR "'+$target+'" +2'),'Abort','IfFileExists "$INSTDIR\*.*" 0 +2','Abort','FunctionEnd',
    'Section','SetOutPath "$INSTDIR"','SetOverwrite off',('File /r "'+$payload+'\*"'),'WriteUninstaller "$INSTDIR\uninstall.exe"','SectionEnd',
    'Function un.onInit',('StrCmp $INSTDIR "'+$target+'" +2'),'Abort','FunctionEnd',
    'Section "Uninstall"'
  )
  foreach($f in $files){$lines+=('Delete "$INSTDIR\'+(Safe (Relative $f.FullName))+'"')}
  foreach($d in $dirs){$lines+=('RMDir "$INSTDIR\'+(Safe (Relative $d.FullName))+'"')}
  $lines+=@('Delete "$INSTDIR\uninstall.exe"','RMDir "$INSTDIR"','SectionEnd')
  Set-Content -LiteralPath $nsi -Value $lines -Encoding utf8BOM
  & $nsis /V2 $nsi
  if($LASTEXITCODE -ne 0 -or !(Test-Path $setup)){throw 'NSIS compile failed'}
  $p=Start-Process -FilePath $setup -ArgumentList '/S' -Wait -PassThru
  if($p.ExitCode -ne 0){throw 'Installer exit '+$p.ExitCode}
  foreach($f in $files){
    $dst=Join-Path $target (Relative $f.FullName)
    if(!(Test-Path -LiteralPath $dst -PathType Leaf) -or (Get-FileHash -LiteralPath $dst).Hash -ne (Get-FileHash -LiteralPath $f.FullName).Hash){throw 'Installed payload mismatch'}
  }
  $env:JWOO_ENGINE_DATA=Join-Path $root 'profile'
  $env:JWOO_ENGINE_CACHE=Join-Path $root 'cache'
  $native=Join-Path $target 'engine\JwooRender.exe'
  $v=& $native list
  if($LASTEXITCODE -ne 0 -or @($v|ConvertFrom-Json).Count -ne 0){throw 'Installed engine discovery failed'}
  & (Join-Path $target 'runtime\node.exe') --version
  if($LASTEXITCODE -ne 0){throw 'Installed Node runtime failed'}
  $sentinel=Join-Path $target 'user-owned.txt'
  Set-Content -LiteralPath $sentinel -Value 'keep me'
  $before=(Get-FileHash -LiteralPath $sentinel).Hash
  $again=Start-Process -FilePath $setup -ArgumentList '/S' -Wait -PassThru
  if($again.ExitCode -eq 0){throw 'Existing installation not rejected'}
  if((Get-FileHash -LiteralPath $sentinel).Hash -ne $before){throw 'Existing file overwritten'}
  $u=Start-Process -FilePath (Join-Path $target 'uninstall.exe') -ArgumentList '/S' -Wait -PassThru
  if($u.ExitCode -ne 0){throw 'Uninstall failed'}
  foreach($f in $files){if(Test-Path -LiteralPath (Join-Path $target (Relative $f.FullName))){throw 'Installed file remains after uninstall'}}
  if(!(Test-Path -LiteralPath $sentinel) -or (Get-FileHash -LiteralPath $sentinel).Hash -ne $before){throw 'User data lost'}
  if(!(Test-Path $env:JWOO_ENGINE_DATA)){throw 'Isolated profile removed'}
  Write-Output "PASS_STAGE0_WINDOWS_EXE_INSTALL_UNINSTALL actualPayloadFiles=$($files.Count) userFilePreserved=true profilePreserved=true runtimeDiscovered=true releaseAuthorized=false"
}finally{
  $env:JWOO_ENGINE_DATA=$oldData
  $env:JWOO_ENGINE_CACHE=$oldCache
  Remove-Item -LiteralPath $root -Recurse -Force
}
