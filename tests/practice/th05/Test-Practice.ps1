param(
 [Parameter(Mandatory=$true)][string]$GameDirectory,
 [ValidateSet('normal','multiplayer')][string]$Variant='normal',
 [switch]$OriginalFeatures
)
$ErrorActionPreference='Stop'
$port=if($Variant -eq 'multiplayer'){'th05-mp'}else{'th05'}
$projectRoot=(Resolve-Path -LiteralPath (Join-Path $PSScriptRoot "..\..\..\ports\$port")).Path
$gamePath=(Resolve-Path -LiteralPath $GameDirectory).Path
$vswhere=Join-Path ${env:ProgramFiles(x86)} 'Microsoft Visual Studio\Installer\vswhere.exe'
$vs=& $vswhere -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath
# Only the tests need private access to the legacy engine. Keep the game's MSVC build intact.
$clang=(Get-Command clang-cl.exe -ErrorAction SilentlyContinue).Source
if(!$clang -and $env:EMSDK){$clang=Join-Path $env:EMSDK 'upstream\bin\clang.exe'}
if(!$clang -or !(Test-Path -LiteralPath $clang)){throw 'Install clang-cl or set EMSDK for the Windows test drivers.'}
& (Join-Path $projectRoot 'scripts\Build-Practice.ps1') -GameDirectory $gamePath
$task=Join-Path $projectRoot 'artifacts\practice'
$sandbox=Join-Path $task 'sandbox'
New-Item -ItemType Directory -Path $sandbox -Force | Out-Null
foreach($name in @('kaiki1.DAT','kaiki2.DAT','ZUN.COM','anex86.bmp','glew32.dll','PMDWin.dll','replay.bmp','practice.bmp')) {
 Copy-Item -LiteralPath (Join-Path $gamePath $name) -Destination $sandbox -Force
}
foreach($musicAsset in @('music.dat','music-font.bmp')) { if(Test-Path -LiteralPath (Join-Path $gamePath $musicAsset)) {Copy-Item -LiteralPath (Join-Path $gamePath $musicAsset) -Destination $sandbox -Force} }
Copy-Item -LiteralPath (Join-Path $gamePath 'SE') -Destination $sandbox -Recurse -Force
New-Item -ItemType Directory -Path (Join-Path $sandbox 'replay') -Force | Out-Null
$objects=Get-ChildItem -LiteralPath (Join-Path $projectRoot 'Release') -Filter '*.obj' | Where-Object {$_.Name -ne 'main.obj'} | ForEach-Object {'"'+$_.FullName+'"'}
$suites=@((Join-Path $PSScriptRoot 'PracticeTests.cpp'))
if($OriginalFeatures){$suites+=Join-Path $PSScriptRoot '..\..\gameplay\th05\OriginalFeaturesTests.cpp'}
foreach($source in $suites){
 $name=[IO.Path]::GetFileNameWithoutExtension($source)
 $driver=Join-Path $task "$name.obj"
 $executable=Join-Path $sandbox "$name.exe"
 $response=Join-Path $task "$name.rsp"
 $build=Join-Path $task "$name.cmd"
 @('/nologo','/MACHINE:X86','/SUBSYSTEM:CONSOLE',('/OUT:"'+$executable+'"'),('"'+$driver+'"'),'lib\glew32.lib','opengl32.lib','glu32.lib','kernel32.lib','user32.lib','gdi32.lib','shell32.lib','ole32.lib','oleaut32.lib','uuid.lib','comdlg32.lib','advapi32.lib')+$objects | Set-Content -LiteralPath $response -Encoding ascii
 @(
  '@echo off',
  ('call "'+(Join-Path $vs 'VC\Auxiliary\Build\vcvars32.bat')+'" >nul'),
  ('"'+$clang+'" --driver-mode=cl --target=i686-pc-windows-msvc /nologo /EHsc /MT /O2 /std:c++17 /DWIN32 /DUNICODE /D_UNICODE /D_CRT_SECURE_NO_WARNINGS /I. /Ithird_party\imgui /clang:-fno-access-control /Fo"'+$driver+'" /c "'+$source+'"'),
  'if errorlevel 1 exit /b 1',
  ('link @"'+$response+'"')
 ) | Set-Content -LiteralPath $build -Encoding ascii
 Push-Location $projectRoot
 try {& cmd.exe /c $build;if($LASTEXITCODE){throw "$name build failed."}} finally {Pop-Location}
 Push-Location $sandbox
 try {& $executable;if($LASTEXITCODE){throw "$name failed."}} finally {Pop-Location}
}
