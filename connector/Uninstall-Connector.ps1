param([switch]$RemoveData)
. (Join-Path $PSScriptRoot 'Connector.Common.ps1')
Read-ConnectorInstall
$target = Resolve-ConnectorPath $ConnectorInstall.installDirectory
if ($target -ne (Resolve-ConnectorPath $PSScriptRoot) -or $target -eq (Resolve-ConnectorPath ([IO.Path]::GetPathRoot($target)))) { throw 'Unsafe installation path.' }
Assert-ConnectorDirectory $target
$data = Resolve-ConnectorPath $ConnectorInstall.dataDirectory
Assert-ConnectorDirectory $data
Assert-ConnectorSeparate $target $data
if (-not $ConnectorInstall.packageDirectory) { throw 'Missing original package location. Files were preserved.' }
Assert-ConnectorSeparate $target $ConnectorInstall.packageDirectory
Assert-ConnectorSeparate $data $ConnectorInstall.packageDirectory
& (Join-Path $target 'Stop-Connector.ps1')
foreach ($name in @('StoreWitness CCTV.lnk','Stop StoreWitness CCTV.lnk')) {
    $shortcut = Join-Path ([Environment]::GetFolderPath('Desktop')) $name
    if (Test-Path -LiteralPath $shortcut) {
        $shell = New-Object -ComObject WScript.Shell
        if ($shell.CreateShortcut($shortcut).Arguments.Contains($target+'\')) { Remove-Item -LiteralPath $shortcut -Force }
    }
}
if ($RemoveData) {
    $dataMarker = Join-Path $data 'storewitness-data.json'
    if ($data -eq [IO.Path]::GetPathRoot($data).TrimEnd('\') -or -not (Test-Path -LiteralPath $dataMarker)) { throw 'Data directory is not marked as this connector installation.' }
    $record = Get-Content -LiteralPath $dataMarker -Raw | ConvertFrom-Json
    if ($record.product -ne 'StoreWitness CCTV Connector data' -or -not $record.dataDirectory -or (Resolve-ConnectorPath $record.dataDirectory) -ne $data -or $record.installId -ne $ConnectorInstall.installId) { throw 'Data ownership marker does not match. Files were preserved.' }
    Assert-ConnectorDataContents $data
    Remove-Item -LiteralPath $data -Recurse -Force
} else { Write-Host ('Encrypted settings were preserved in '+$ConnectorInstall.dataDirectory) }
# The absolute target was verified above against this installation marker and script folder.
Remove-Item -LiteralPath $target -Recurse -Force
Write-Host 'StoreWitness CCTV Connector uninstalled.'
