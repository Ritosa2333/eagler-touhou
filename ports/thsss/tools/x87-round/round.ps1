# Checks X87Math's 24-bit arithmetic against the retail probes and against this
# machine's x87 with precision control set to single.
param([int]$Samples = 4096)

$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework\v4.0.30319\csc.exe'
if (-not (Test-Path $csc)) {
    throw "32-bit .NET Framework csc.exe not found at $csc"
}

$oracleExe = Join-Path $here 'oracle.exe'
$dump = Join-Path $here 'oracle.txt'
& $csc /nologo /platform:x86 /optimize+ "/out:$oracleExe" (Join-Path $here 'RoundOracle.cs')
if ($LASTEXITCODE -ne 0) { throw 'oracle build failed' }
& $oracleExe $dump $Samples
if ($LASTEXITCODE -ne 0) { throw 'oracle run failed' }

Push-Location $here
try {
    & dotnet run --project (Join-Path $here 'RoundCheck.csproj') -c Release -- $dump
    $code = $LASTEXITCODE
} finally {
    Pop-Location
}
exit $code
