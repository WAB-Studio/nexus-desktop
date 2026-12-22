# What studyAid's voices run on (RF-35), into src-tauri/binaries/voice, which tauri.release.json puts beside nexus.exe:
# Microsoft's ONNX Runtime, at a fixed version, and the Visual C++ runtime it needs, from this PC's Visual Studio.
# The release runs it; for a voice in development: powershell -File scripts/onnxruntime.ps1, then
# npm run tauri:dev -- --no-watch --config src-tauri/tauri.release.json

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$Version = '1.32.0'
$Sha256 = 'a9150bc2992cbbb6722070da9910e1ffa989a8bfc67bdd5bb8e745ca755641db'

$out = Join-Path $PSScriptRoot '../src-tauri/binaries/voice'
$temp = Join-Path ([IO.Path]::GetTempPath()) "nexus-onnxruntime-$Version"
New-Item -ItemType Directory -Force $out, $temp | Out-Null
try {
    $package = Join-Path $temp 'package.zip'
    $name = 'microsoft.ml.onnxruntime'
    Invoke-WebRequest "https://api.nuget.org/v3-flatcontainer/$name/$Version/$name.$Version.nupkg" -OutFile $package -UseBasicParsing
    if ((Get-FileHash $package -Algorithm SHA256).Hash -ne $Sha256) { throw 'the ONNX Runtime package failed its integrity check' }
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $zip = [IO.Compression.ZipFile]::OpenRead($package)
    try {
        $files = @{
            'runtimes/win-x64/native/onnxruntime.dll' = 'onnxruntime.dll'
            'LICENSE' = 'LICENSE.txt'
            'ThirdPartyNotices.txt' = 'ThirdPartyNotices.txt'
        }
        foreach ($file in $files.GetEnumerator()) {
            [IO.Compression.ZipFileExtensions]::ExtractToFile($zip.GetEntry($file.Key), (Join-Path $out $file.Value), $true)
        }
    } finally { $zip.Dispose() }
} finally { Remove-Item -Recurse -Force $temp }

$studio = & "${env:ProgramFiles(x86)}\Microsoft Visual Studio\Installer\vswhere.exe" -latest -products * -property installationPath
$runtime = Get-ChildItem "$studio\VC\Redist\MSVC\*\x64\Microsoft.VC*.CRT" -Directory | Sort-Object { [version]$_.Parent.Parent.Name } | Select-Object -Last 1
# All of one version: nexus.exe uses two of them too.
foreach ($file in 'msvcp140.dll', 'msvcp140_1.dll', 'vcruntime140.dll', 'vcruntime140_1.dll') {
    Copy-Item (Join-Path $runtime.FullName $file) $out
}
Get-ChildItem $out | ForEach-Object { "{0} {1:N0}" -f $_.Name, $_.Length }
