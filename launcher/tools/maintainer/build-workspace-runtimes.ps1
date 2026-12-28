[CmdletBinding()]
param(
    [string] $EmsdkDirectory,
    [string] $CMake,
    [string] $Ninja,
    [switch] $EmbedLocalAssets,
    [hashtable] $GameAssetDirectories,
    [string] $Th06AssetDirectory,
    [string] $Th07AssetDirectory,
    [int] $Parallel = 6
)

$ErrorActionPreference = 'Stop'
$project = Split-Path (Split-Path $PSScriptRoot -Parent) -Parent
Import-Module (Join-Path $PSScriptRoot 'lib\workspace-layout.psm1') -Force
$workspaceLayout = Get-EaglerWorkspaceLayout -ProjectRoot $project
$workspace = $workspaceLayout.Root
$runtimeBuildConfigPath = Join-Path $workspaceLayout.ConfigurationRoot 'tools\ports\runtime-builds.json'
$runtimeBuildConfig = Get-Content -LiteralPath $runtimeBuildConfigPath -Raw | ConvertFrom-Json
if ($runtimeBuildConfig.schema -ne 'eagler-touhou/runtime-builds/1' -or -not $runtimeBuildConfig.games) {
    throw "Invalid Runtime build config: $runtimeBuildConfigPath"
}
$cmakeGames = @(
    $runtimeBuildConfig.games.PSObject.Properties |
        Where-Object { $_.Value.builder -eq 'cmake' } |
        ForEach-Object { [string]$_.Name }
)
if ($cmakeGames.Count -eq 0) { throw 'Runtime build config declares no CMake products' }
foreach ($game in $cmakeGames) {
    $entry = $runtimeBuildConfig.games.$game
    if (-not $entry.variants.normal) { throw "$game normal Runtime profile is missing" }
}
if (-not $EmsdkDirectory) { $EmsdkDirectory = Get-EaglerWorkspacePath $workspaceLayout 'toolchains' 'emsdk' }
$emsdk = (Resolve-Path -LiteralPath $EmsdkDirectory).Path
$emcmake = Join-Path $emsdk 'upstream\emscripten\emcmake.exe'
if (-not (Test-Path -LiteralPath $emcmake -PathType Leaf)) { throw "emcmake not found: $emcmake" }
$env:EM_CONFIG = Join-Path $emsdk '.emscripten'

function Find-BuildTool([string] $Value, [string] $Name, [string] $VisualStudioPattern) {
    if ($Value) { return (Get-Command $Value -ErrorAction Stop).Source }
    $command = Get-Command $Name -ErrorAction SilentlyContinue
    if ($command) { return $command.Source }
    $vswhere = Join-Path ${env:ProgramFiles(x86)} 'Microsoft Visual Studio\Installer\vswhere.exe'
    if (Test-Path -LiteralPath $vswhere -PathType Leaf) {
        $match = & $vswhere -latest -products * -find $VisualStudioPattern | Select-Object -First 1
        if ($match) { return $match }
    }
    throw "$Name not found; pass -$Name with its executable path"
}
$CMake = Find-BuildTool $CMake 'CMake' 'Common7\IDE\CommonExtensions\Microsoft\CMake\CMake\bin\cmake.exe'
$Ninja = Find-BuildTool $Ninja 'Ninja' 'Common7\IDE\CommonExtensions\Microsoft\CMake\Ninja\ninja.exe'

if ($EmbedLocalAssets -or $GameAssetDirectories -or $Th06AssetDirectory -or $Th07AssetDirectory) {
    throw 'Game resources are installed by Launcher. Build programs without -EmbedLocalAssets, then pass resources to host.'
}
foreach ($game in $cmakeGames) {
    $source = Get-EaglerWorkspacePath $workspaceLayout ([string]$runtimeBuildConfig.games.$game.workspaceRepository)
    $build = Join-Path $source 'build-web-eagler-external'
    & node (Join-Path $project 'scripts/build-runtime.mjs') "--game=$game" '--variant=normal' `
        "--emsdk=$EmsdkDirectory" "--cmake=$CMake" "--ninja=$Ninja" "--jobs=$Parallel" `
        "--build-directory=$build" '--thprac=off'
    if ($LASTEXITCODE -ne 0) { throw "$game Web build failed: $LASTEXITCODE" }
}
Write-Host 'Web programs are ready. Install original resources through Launcher.'
