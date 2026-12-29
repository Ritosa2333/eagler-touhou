# Check thsss's x87 implementation against the native results on this machine.
#
# The oracle is 32-bit .NET Framework, whose System.Math.Sin/Cos/Atan/Atan2 are
# the processor's FSIN/FCOS/FPATAN.  The checker runs on .NET 10 (strict IEEE
# doubles). A browser capture separately checks the NativeAOT build.
param([int]$Samples = 2000000)

$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework\v4.0.30319\csc.exe'
if (-not (Test-Path $csc)) {
    throw "32-bit .NET Framework csc.exe not found at $csc"
}

$work = Join-Path ([IO.Path]::GetTempPath()) ('thsss-x87-' + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $work | Out-Null
try {
    $oracleExe = Join-Path $work 'oracle.exe'
    $dump = Join-Path $work 'oracle.txt'
    & $csc /nologo /platform:x86 /optimize+ "/out:$oracleExe" (Join-Path $here 'Oracle.cs') (Join-Path $here 'Corpus.cs')
    if ($LASTEXITCODE -ne 0) { throw 'oracle build failed' }
    & $oracleExe $dump $Samples
    if ($LASTEXITCODE -ne 0) { throw 'oracle run failed' }
    & dotnet run --project (Join-Path $here 'Check.csproj') -c Release --artifacts-path $work -- $dump
    $code = $LASTEXITCODE
} finally {
    Remove-Item -LiteralPath $work -Recurse -Force
}
exit $code
