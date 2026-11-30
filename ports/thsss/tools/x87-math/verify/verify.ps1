# Checks tools/x87-math/X87Math.cs against the native x87 results on this machine.
#
# The oracle is 32-bit .NET Framework, whose System.Math.Sin/Cos/Atan/Atan2 are
# the processor's FSIN/FCOS/FPATAN.  The checker runs on .NET 10 (strict IEEE
# doubles), the same arithmetic the NativeAOT browser build uses, so a pass here
# is a pass in WASM.
param([int]$Samples = 2000000)

$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework\v4.0.30319\csc.exe'
if (-not (Test-Path $csc)) {
    throw "32-bit .NET Framework csc.exe not found at $csc"
}

$oracleExe = Join-Path $here 'oracle.exe'
$dump = Join-Path $here 'oracle.txt'
& $csc /nologo /platform:x86 /optimize+ "/out:$oracleExe" (Join-Path $here 'Oracle.cs') (Join-Path $here 'Corpus.cs')
if ($LASTEXITCODE -ne 0) { throw 'oracle build failed' }
& $oracleExe $dump $Samples
if ($LASTEXITCODE -ne 0) { throw 'oracle run failed' }

Push-Location $here
try {
    & dotnet run --project (Join-Path $here 'Check.csproj') -c Release -- $dump
    $code = $LASTEXITCODE
} finally {
    Pop-Location
}
exit $code
