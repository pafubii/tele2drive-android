# Fetches the nodejs-mobile runtime that the app embeds (Windows / PowerShell).
#
#   powershell -ExecutionPolicy Bypass -File scripts\fetch-nodejs-mobile.ps1
#
# Downloads the official nodejs-mobile v18.20.4 Android build and installs
#   bin/<abi>/libnode.so  -> app\src\main\jniLibs\<abi>\libnode.so   (arm64-v8a, armeabi-v7a, x86_64)
#   include/node          -> app\src\main\cpp\libnode\include\node   (headers used to compile native-lib.cpp)
# None of these files are committed to git (they are ~180 MB); run this once after cloning.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

$version = 'v18.20.4'
$url = "https://github.com/nodejs-mobile/nodejs-mobile/releases/download/$version/nodejs-mobile-$version-android.zip"
$root = Split-Path -Parent $PSScriptRoot
$jni = Join-Path $root 'app\src\main\jniLibs'
$headers = Join-Path $root 'app\src\main\cpp\libnode'
$abis = @('arm64-v8a', 'armeabi-v7a', 'x86_64')

$tmp = Join-Path ([System.IO.Path]::GetTempPath()) ('nodejs-mobile-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory $tmp | Out-Null
try {
    $zip = Join-Path $tmp 'nodejs-mobile-android.zip'
    Write-Host "Downloading $url"
    Invoke-WebRequest -Uri $url -OutFile $zip -UseBasicParsing

    $expanded = Join-Path $tmp 'expanded'
    Expand-Archive -Path $zip -DestinationPath $expanded -Force

    foreach ($abi in $abis) {
        $src = Join-Path $expanded "bin\$abi\libnode.so"
        if (-not (Test-Path $src)) { throw "Unexpected archive layout: missing bin/$abi/libnode.so" }
        $destDir = Join-Path $jni $abi
        New-Item -ItemType Directory $destDir -Force | Out-Null
        Copy-Item $src (Join-Path $destDir 'libnode.so') -Force
        Write-Host ('  installed app\src\main\jniLibs\{0}\libnode.so ({1:N1} MB)' -f $abi, ((Get-Item $src).Length / 1MB))
    }

    if (-not (Test-Path (Join-Path $expanded 'include\node\node.h'))) { throw 'Unexpected archive layout: missing include/node/node.h' }
    $incDest = Join-Path $headers 'include'
    if (Test-Path $incDest) { Remove-Item $incDest -Recurse -Force }
    New-Item -ItemType Directory $incDest -Force | Out-Null
    Copy-Item (Join-Path $expanded 'include\node') (Join-Path $incDest 'node') -Recurse -Force
    Write-Host '  installed app\src\main\cpp\libnode\include\node (Node headers)'

    Write-Host 'Done. You can now build with:  .\gradlew.bat assembleRelease'
} finally {
    Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue
}
