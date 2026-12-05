# Actual candidate per-user installer, tested only on disposable hosted CI.
param([Parameter(Mandatory=$true)][string]$Stage,[Parameter(Mandatory=$true)][string]$Out)
$ErrorActionPreference='Stop'
if($env:CI -ne 'true' -or $env:JWOO_STAGE3_PACKAGE_TEST -ne '1' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted'){throw 'Hosted CI only'}
$work=Join-Path $env:RUNNER_TEMP ('jwoo-stage3-'+[guid]::NewGuid().ToString('N'))
$payload=Join-Path $work 'payload'
$target=Join-Path $env:LOCALAPPDATA 'Programs\J-WOO Vocal Engine 5.1'
$link=Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\J-WOO Vocal Engine 5.1.lnk'
$reg='HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\J-WOO-Vocal-Engine-51'
$profile=Join-Path $env:LOCALAPPDATA 'J-WOO Vocal Engine 5.1'
if((Test-Path $target) -or (Test-Path $link) -or (Test-Path $reg) -or (Test-Path $profile)){throw 'Existing user state; refusing package test'}
New-Item -ItemType Directory -Path $payload | Out-Null
$setup=Join-Path $Out 'J-WOO-5.3-Setup-win-x64-candidate.exe'
$nsi=Join-Path $work 'installer.nsi';$ownsInstall=$false
try{
 foreach($part in 'engine','runtime','src','licenses','vocal-engine','package.json'){Copy-Item -LiteralPath (Join-Path $Stage $part) -Destination $payload -Recurse}
 dotnet publish (Join-Path $PSScriptRoot 'desktop-windows\JwooLauncher.csproj') -c Release -r win-x64 --self-contained true -p:PublishSingleFile=true -p:IncludeNativeLibrariesForSelfExtract=true -p:DebugType=None -p:DebugSymbols=false -o (Join-Path $work 'launcher')
 if($LASTEXITCODE -ne 0){throw 'Launcher compilation failed'}
 Copy-Item (Join-Path $work 'launcher\JwooLauncher.exe') $payload
 $tool=Get-Command makensis.exe -ErrorAction SilentlyContinue
 if($tool){$nsis=$tool.Source}else{$nsis=Join-Path ([Environment]::GetEnvironmentVariable('ProgramFiles(x86)')) 'NSIS\makensis.exe'}
 if(!(Test-Path $nsis)){throw 'NSIS unavailable'}
 $files=@(Get-ChildItem -LiteralPath $payload -File -Recurse -Force)
 $dirs=@(Get-ChildItem -LiteralPath $payload -Directory -Recurse -Force | Sort-Object {$_.FullName.Length} -Descending)
 function Relative($p){$p.Substring($payload.Length+1)}
 function Safe($s){if($s -match '["$\r\n]'){throw 'Unsafe NSIS path'};return $s}
 $lines=@(
 'Unicode true','!include "MUI2.nsh"','Name "J-WOO Vocal Engine 5.3"','RequestExecutionLevel user','CRCCheck force','SetCompressor /SOLID lzma',
 ('OutFile "'+(Safe $setup)+'"'),'InstallDir "$LOCALAPPDATA\Programs\J-WOO Vocal Engine 5.1"',
 '!define MUI_FINISHPAGE_RUN "$INSTDIR\JwooLauncher.exe"','!define MUI_FINISHPAGE_RUN_TEXT "Start J-WOO Vocal Engine"',
 '!insertmacro MUI_PAGE_WELCOME','!insertmacro MUI_PAGE_INSTFILES','!insertmacro MUI_PAGE_FINISH','!insertmacro MUI_UNPAGE_CONFIRM','!insertmacro MUI_UNPAGE_INSTFILES','!insertmacro MUI_LANGUAGE "English"',
 'Var Pending',
 'Function .onInit','SetShellVarContext current','StrCmp $INSTDIR "$LOCALAPPDATA\Programs\J-WOO Vocal Engine 5.1" +2','Abort',
 'IfFileExists "$INSTDIR\*.*" 0 +2','Abort','IfFileExists "$SMPROGRAMS\J-WOO Vocal Engine 5.1.lnk" 0 +2','Abort',
 'ReadRegStr $0 HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\J-WOO-Vocal-Engine-51" "UninstallString"','StrCmp $0 "" +2','Abort','FunctionEnd',
 'Section','CreateDirectory "$LOCALAPPDATA\Programs"','GetTempFileName $Pending "$LOCALAPPDATA\Programs"','Delete "$Pending"','CreateDirectory "$Pending"','SetOutPath "$Pending"','SetOverwrite off','ClearErrors',
 ('File /r "'+(Safe $payload)+'\*"'),'IfErrors install_failed','WriteUninstaller "$Pending\uninstall.exe"','IfErrors install_failed',
 'SetOutPath "$LOCALAPPDATA\Programs"','Rename "$Pending" "$INSTDIR"','IfErrors install_failed',
 'CreateShortCut "$SMPROGRAMS\J-WOO Vocal Engine 5.1.lnk" "$INSTDIR\JwooLauncher.exe"',
 'WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\J-WOO-Vocal-Engine-51" "DisplayName" "J-WOO Vocal Engine 5.3"',
 'WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\J-WOO-Vocal-Engine-51" "UninstallString" "$\"$INSTDIR\uninstall.exe$\""',
 'WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\J-WOO-Vocal-Engine-51" "DisplayVersion" "5.3"',
 'WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\J-WOO-Vocal-Engine-51" "NoModify" 1','Goto install_done',
 'install_failed:','SetOutPath "$LOCALAPPDATA\Programs"','RMDir /r "$Pending"','SetErrorLevel 2','Abort','install_done:','SectionEnd',
 'Function un.onInit','SetShellVarContext current','StrCmp $INSTDIR "$LOCALAPPDATA\Programs\J-WOO Vocal Engine 5.1" +2','Abort',
 'System::Call ''kernel32::OpenMutexW(i 0x100000, i 0, w "Local\JwooVocalEngine51") p .r0''','IntCmp $0 0 not_running','System::Call ''kernel32::CloseHandle(p r0)''','SetErrorLevel 3','Abort','not_running:','FunctionEnd',
 'Section "Uninstall"','ReadRegStr $0 HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "J-WOO Vocal Engine 5.1"','StrCmp $0 "$\"$INSTDIR\JwooLauncher.exe$\" --login" 0 +2','DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "J-WOO Vocal Engine 5.1"','Delete "$SMPROGRAMS\J-WOO Vocal Engine 5.1.lnk"','DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\J-WOO-Vocal-Engine-51"'
 )
 foreach($f in $files){$lines+=('Delete "$INSTDIR\'+(Safe (Relative $f.FullName))+'"')}
 foreach($dir in $dirs){$lines+=('RMDir "$INSTDIR\'+(Safe (Relative $dir.FullName))+'"')}
 $lines+=@('Delete "$INSTDIR\uninstall.exe"','RMDir "$INSTDIR"','SectionEnd')
 Set-Content -LiteralPath $nsi -Value $lines -Encoding utf8BOM
 & $nsis /V2 $nsi
 if($LASTEXITCODE -ne 0 -or !(Test-Path $setup)){throw 'NSIS compile failed'}
 $p=Start-Process -FilePath $setup -ArgumentList '/S' -Wait -PassThru
 if($p.ExitCode -ne 0){throw 'Installer failed '+$p.ExitCode};$ownsInstall=$true
 foreach($f in $files){$dst=Join-Path $target (Relative $f.FullName);if(!(Test-Path -LiteralPath $dst -PathType Leaf) -or (Get-FileHash -LiteralPath $dst).Hash -ne (Get-FileHash -LiteralPath $f.FullName).Hash){throw 'Installed payload mismatch'}}
 if(!(Test-Path $link) -or !(Test-Path $reg)){throw 'Desktop registration missing'}
 $env:JWOO_STAGE3_TEST_ROOT=$work;$env:JWOO_STAGE5_E2E='1';$exe=Join-Path $target 'JwooLauncher.exe'
 $p=Start-Process -FilePath $exe -ArgumentList '--ci-package-probe' -Wait -PassThru
 if($p.ExitCode -ne 0){if(Test-Path (Join-Path $work 'probe-failure.json')){Write-Output ('JWOO_CI_DIAG '+(Get-Content (Join-Path $work 'probe-failure.json') -Raw))};throw 'Installed launch failed '+$p.ExitCode}
 $proof=Get-Content (Join-Path $work 'probe-result.json') -Raw|ConvertFrom-Json
 if($proof.status -ne 'PASS_STAGE3_INSTALLED_MANAGED_BRIDGE' -or !$proof.auth -or !$proof.native){throw 'Installed bridge proof failed'}
 $key=Get-FileHash (Join-Path $work 'profile\bridge.key')
 $sentinel=Join-Path $work 'profile\user-owned.txt';Set-Content $sentinel 'keep me'
 & (Join-Path $target 'runtime\node.exe') (Join-Path $PSScriptRoot 'stage5-update-fixture.mjs') $target $work --ci-signed-fallback
 if($LASTEXITCODE -ne 0){throw 'Stage 5 signed update fixture failed'}
 $env:JWOO_STAGE5_UPDATE_TEST='1'
 $p=Start-Process -FilePath $exe -ArgumentList '--ci-package-probe' -Wait -PassThru
 if($p.ExitCode -ne 0 -or (Get-FileHash $key.Path).Hash -ne $key.Hash){if(Test-Path (Join-Path $work 'probe-failure.json')){Write-Output ('JWOO_CI_DIAG '+(Get-Content (Join-Path $work 'probe-failure.json') -Raw))};throw 'Relaunch credential not preserved'}
 $e2e=Get-Content (Join-Path $work 'profile\e2e-final.json') -Raw|ConvertFrom-Json
 if($e2e.status -ne 'PASS_STAGE5_INSTALLED_NATIVE_E2E' -or !$e2e.revoked -or !$e2e.registryPreserved){throw 'Stage 5 installed integration failed'}
 $env:JWOO_STAGE5_UPDATE_TEST='0'
 $fallback=Get-Content (Join-Path $work 'profile\e2e-update-fallback.json') -Raw|ConvertFrom-Json
 if($fallback.status -ne 'PASS_STAGE5_SIGNED_BOOT_FALLBACK' -or $fallback.failedVersion -ne 53 -or $fallback.restoredVersion -ne 52 -or $fallback.highest -ne 53 -or !$fallback.actualLaunch){throw 'Signed startup rollback proof failed'}
 Write-Output 'PASS_STAGE5_SIGNED_BOOT_FALLBACK platform=win32 failedVersion=53 restoredVersion=52 actualLaunch=true testKeyOnly=true'
 Write-Output 'PASS_STAGE5_INSTALLED_NATIVE_E2E platform=win32 restart=true actualNative=true revoked=true registryPreserved=true osPrompt=NOT_TESTED'
 $foreign=Join-Path $target 'user-owned.txt';Set-Content $foreign 'keep me'
 $p=Start-Process -FilePath $setup -ArgumentList '/S' -Wait -PassThru
 if($p.ExitCode -eq 0){throw 'Duplicate install not rejected'}
 $p=Start-Process -FilePath (Join-Path $target 'uninstall.exe') -ArgumentList '/S' -Wait -PassThru
 if($p.ExitCode -ne 0){throw 'Uninstall failed'};$ownsInstall=$false
 foreach($f in $files){if(Test-Path -LiteralPath (Join-Path $target (Relative $f.FullName))){throw 'Installed file remains'}}
 if((Test-Path $link) -or (Test-Path $reg) -or !(Test-Path $foreign) -or !(Test-Path $sentinel) -or (Get-FileHash $key.Path).Hash -ne $key.Hash){throw 'Removal/data preservation failure'}
 (Get-FileHash $setup -Algorithm SHA256).Hash | Set-Content "$setup.sha256"
 Write-Output 'PASS_STAGE3_WINDOWS_INSTALLER installedLaunch=true auth=true catalog=true restart=true duplicateRejected=true profilePreserved=true registrationRemoved=true releaseAuthorized=false'
}finally{
 if($ownsInstall -and (Test-Path (Join-Path $target 'uninstall.exe'))){Start-Process -FilePath (Join-Path $target 'uninstall.exe') -ArgumentList '/S' -Wait}
 Remove-Item -LiteralPath $work -Recurse -Force
}
