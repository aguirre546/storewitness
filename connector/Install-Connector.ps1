param(
    [string]$InstallDirectory = (Join-Path $env:LOCALAPPDATA 'StoreWitness\Connector'),
    [string]$DataDirectory = (Join-Path $env:LOCALAPPDATA 'StoreWitness\ConnectorData'),
    [ValidateRange(1024,65535)][int]$Port = 4332,
    [switch]$NoShortcut
)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'Connector.Common.ps1')
function FullPath([string]$Path) { Resolve-ConnectorPath $Path }
$target = FullPath $InstallDirectory
$data = FullPath $DataDirectory
$payload = Join-Path $PSScriptRoot 'payload'
if (-not [Environment]::Is64BitOperatingSystem) { throw 'This package needs Windows 10/11 x64.' }
if (-not (Test-Path -LiteralPath (Join-Path $payload 'StoreWitness-Connector.exe'))) { throw 'Extract the full Windows ZIP before installing. The runtime payload is missing.' }
Assert-ConnectorDirectory $target
Assert-ConnectorDirectory $data
Assert-ConnectorSeparate $target $data
Assert-ConnectorSeparate $target $PSScriptRoot
Assert-ConnectorSeparate $data $PSScriptRoot
$marker = Join-Path $target 'installation.json'
if ((Test-Path -LiteralPath $target) -and (Get-ChildItem -LiteralPath $target -Force | Select-Object -First 1) -and -not (Test-Path -LiteralPath $marker)) { throw 'That folder contains other files. Choose an empty dedicated folder.' }
if (Test-Path -LiteralPath $marker) {
    $old = Get-Content -LiteralPath $marker -Raw | ConvertFrom-Json
    $parsedId=[guid]::Empty
    if ($old.product -ne 'StoreWitness CCTV Connector' -or (FullPath $old.installDirectory) -ne $target -or -not [guid]::TryParse($old.installId,[ref]$parsedId)) { throw 'Existing installation marker does not match this folder.' }
}
$dataMarker=Join-Path $data 'storewitness-data.json'
$previousData=$null
if ((Test-Path -LiteralPath $data) -and (Get-ChildItem -LiteralPath $data -Force | Select-Object -First 1)) {
    if (-not (Test-Path -LiteralPath $dataMarker)) { throw 'Data folder already contains files without a StoreWitness ownership marker. Choose an empty dedicated data folder.' }
    $previousData=Get-Content -LiteralPath $dataMarker -Raw | ConvertFrom-Json
    $parsedId=[guid]::Empty
    if ($previousData.product -ne 'StoreWitness CCTV Connector data' -or -not $previousData.dataDirectory -or (FullPath $previousData.dataDirectory) -ne $data -or -not [guid]::TryParse($previousData.installId,[ref]$parsedId) -or ($old -and $previousData.installId -ne $old.installId)) { throw 'Data ownership does not match this connector. Existing files were preserved.' }
    Assert-ConnectorDataContents $data
}
$manifest = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'SHA256SUMS.json') -Raw | ConvertFrom-Json
foreach ($item in $manifest) {
    $source = FullPath (Join-Path $PSScriptRoot $item.path)
    if (-not $source.StartsWith((FullPath $PSScriptRoot)+'\',[StringComparison]::OrdinalIgnoreCase)) { throw 'Invalid package manifest path.' }
    if (-not (Test-Path -LiteralPath $source) -or (Get-FileHash -LiteralPath $source -Algorithm SHA256).Hash -ne $item.sha256) { throw ('Package integrity check failed: '+$item.path) }
}
New-Item -ItemType Directory -Path $target -Force | Out-Null
if ($old) { & (Join-Path $target 'Stop-Connector.ps1') }
Copy-Item -LiteralPath (Join-Path $payload 'StoreWitness-Connector.exe') -Destination $target -Force
Copy-Item -LiteralPath (Join-Path $payload '_internal') -Destination $target -Recurse -Force
foreach ($name in @('Start-Connector.ps1','Stop-Connector.ps1','Uninstall-Connector.ps1','Connector.Common.ps1','QUICK_START.txt','THIRD_PARTY_NOTICES.txt','LICENSES','COMPONENTS.json')) {
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot $name) -Destination $target -Recurse -Force
}
$id = if ($old) { $old.installId } elseif ($previousData) { $previousData.installId } else { [guid]::NewGuid().ToString() }
@{product='StoreWitness CCTV Connector';version='2026.12.06';installDirectory=$target;dataDirectory=$data;packageDirectory=(FullPath $PSScriptRoot);port=$Port;installId=$id} | ConvertTo-Json | Set-Content -LiteralPath $marker -Encoding UTF8
New-Item -ItemType Directory -Path $data -Force | Out-Null
@{product='StoreWitness CCTV Connector data';dataDirectory=$data;installId=$id} | ConvertTo-Json | Set-Content -LiteralPath $dataMarker -Encoding UTF8
if (-not $NoShortcut) {
    $desktop = [Environment]::GetFolderPath('Desktop')
    $shell = New-Object -ComObject WScript.Shell
    foreach ($entry in @(@('StoreWitness CCTV','Start-Connector.ps1'),@('Stop StoreWitness CCTV','Stop-Connector.ps1'))) {
        $shortcut = $shell.CreateShortcut((Join-Path $desktop ($entry[0]+'.lnk')))
        $shortcut.TargetPath = (Join-Path $env:WINDIR 'System32\WindowsPowerShell\v1.0\powershell.exe')
        $shortcut.Arguments = '-NoProfile -ExecutionPolicy Bypass -File "'+(Join-Path $target $entry[1])+'"'
        $shortcut.WorkingDirectory = $target
        $shortcut.WindowStyle = 7
        $shortcut.Save()
    }
}
Write-Host ('Installed StoreWitness CCTV Connector in '+$target)
Write-Host 'No administrator rights, Windows service or automatic startup were added.'
Write-Host 'Open the StoreWitness CCTV desktop shortcut, then connect and test your camera.'
Write-Host ('Manual start: & "'+(Join-Path $target 'Start-Connector.ps1')+'"')
