function Get-EaglerWorkspaceLayout {
    [CmdletBinding()]
    param([Parameter(Mandatory)] [string] $ProjectRoot)

    $project = (Resolve-Path -LiteralPath $ProjectRoot).Path
    $resolver = Join-Path $project 'scripts\resolve-workspace-layout.mjs'
    $resolvedJson = & node $resolver $project
    if ($LASTEXITCODE -ne 0) { throw "Workspace layout resolution failed: $project" }
    $resolved = ($resolvedJson -join "`n") | ConvertFrom-Json
    foreach ($required in @('launcher', 'thprac', 'dependencies', 'toolchains')) {
        if (-not $resolved.repositories.PSObject.Properties[$required]) {
            throw "Missing workspace repository '$required'"
        }
    }
    $root = [string]$resolved.root
    [pscustomobject]@{
        ProjectRoot = $project
        ConfigurationRoot = [string]$resolved.projectRoot
        Root = $root
        Repositories = $resolved.repositories
    }
}

function Get-EaglerWorkspacePath {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)] $Layout,
        [Parameter(Mandatory)] [string] $Repository,
        [string] $RelativePath = ''
    )
    if ($Repository -eq 'launcher') {
        $base = $Layout.ProjectRoot
    } else {
        $directory = [string]$Layout.Repositories.$Repository
        if (-not $directory) { throw "Unknown workspace repository: $Repository" }
        $base = Join-Path $Layout.Root $directory
    }
    if ($RelativePath) { return Join-Path $base $RelativePath }
    return $base
}

Export-ModuleMember -Function Get-EaglerWorkspaceLayout, Get-EaglerWorkspacePath
