$ErrorActionPreference = 'Stop'
function Resolve-ConnectorPath([string]$Path) {
    if ($Path -match '^[A-Za-z]:($|[^\\/])') { throw 'Drive-relative paths are not supported. Choose a full local directory path.' }
    $full=[IO.Path]::GetFullPath($Path)
    $root=[IO.Path]::GetPathRoot($full)
    if ($full.TrimEnd('\') -eq $root.TrimEnd('\')) { return $root }
    return $full.TrimEnd('\')
}
function Assert-ConnectorDirectory([string]$Path) {
    $candidate = Resolve-ConnectorPath $Path
    if ($candidate.StartsWith('\\') -or ([IO.DriveInfo]::new([IO.Path]::GetPathRoot($candidate))).DriveType -eq [IO.DriveType]::Network) { throw 'Connector software and encrypted data must be stored on a local drive, not a network share.' }
    if ($candidate -eq (Resolve-ConnectorPath ([IO.Path]::GetPathRoot($candidate)))) { throw 'A drive root cannot be a connector directory.' }
    $roots = @($env:USERPROFILE,$env:LOCALAPPDATA,$env:APPDATA,[Environment]::GetFolderPath('Desktop'),[Environment]::GetFolderPath('MyDocuments'),(Join-Path $env:USERPROFILE 'Downloads'))
    foreach ($root in $roots) { if ($root -and $candidate -eq (Resolve-ConnectorPath $root)) { throw 'Choose a dedicated connector subfolder, not a personal/system folder root.' } }
    foreach ($protected in @($env:WINDIR,$env:ProgramFiles,${env:ProgramFiles(x86)})) {
        if ($protected -and ($candidate -eq (Resolve-ConnectorPath $protected) -or $candidate.StartsWith((Resolve-ConnectorPath $protected)+'\',[StringComparison]::OrdinalIgnoreCase))) { throw 'Use a dedicated folder owned by your Windows user.' }
    }
    $parent = $candidate
    while ($parent) {
        if (Test-Path -LiteralPath $parent) {
            $item = Get-Item -LiteralPath $parent -Force
            if (-not $item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Connector folders must be ordinary local directories without junctions or symbolic links.' }
        }
        $next = [IO.Path]::GetDirectoryName($parent)
        if ($next -eq $parent) { break }
        $parent = $next
    }
}
function Assert-ConnectorSeparate([string]$First,[string]$Second) {
    $a=Resolve-ConnectorPath $First; $b=Resolve-ConnectorPath $Second
    if ($a -eq $b -or $a.StartsWith($b+'\',[StringComparison]::OrdinalIgnoreCase) -or $b.StartsWith($a+'\',[StringComparison]::OrdinalIgnoreCase)) { throw 'Software, encrypted data and extracted installer must use separate dedicated folders.' }
}
function Assert-ConnectorDataContents([string]$Path) {
    if (Test-Path -LiteralPath $Path) {
        foreach ($item in Get-ChildItem -LiteralPath $Path -Force) {
            if ($item.PSIsContainer -or $item.Name -notin @('storewitness-data.json','setup.dpapi','setup.tmp','connector.pid') -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Data folder contains unrelated or unexpected files. Files were preserved; choose a dedicated data folder.' }
            if ($item.Name -eq 'setup.tmp') {
                # A crash can interrupt the encrypted atomic save. Do not load or
                # promote the pending file. Accept only the exact bounded regular
                # file under a matching ownership marker; other contents still
                # block upgrade/removal, including reparse points above.
                $recordPath = Join-Path $Path 'storewitness-data.json'
                if ($item.Length -gt 65536 -or -not (Test-Path -LiteralPath $recordPath -PathType Leaf)) { throw 'Pending settings file has no safe StoreWitness ownership record. Files were preserved.' }
                $recordItem = Get-Item -LiteralPath $recordPath -Force
                if ($recordItem.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Pending settings ownership record cannot be a symbolic link. Files were preserved.' }
                try { $record = Get-Content -LiteralPath $recordPath -Raw | ConvertFrom-Json } catch { throw 'Pending settings ownership record could not be read. Files were preserved.' }
                $pendingOwnerId = [guid]::Empty
                if ($record.product -ne 'StoreWitness CCTV Connector data' -or -not $record.dataDirectory -or (Resolve-ConnectorPath $record.dataDirectory) -ne (Resolve-ConnectorPath $Path) -or -not [guid]::TryParse($record.installId,[ref]$pendingOwnerId)) { throw 'Pending settings ownership record does not match this data directory. Files were preserved.' }
            }
        }
    }
}
function Read-ConnectorInstall {
    $marker = Join-Path $PSScriptRoot 'installation.json'
    if (-not (Test-Path -LiteralPath $marker)) { throw 'Run Install-Connector.ps1 from the extracted Windows package first.' }
    $script:ConnectorInstall = Get-Content -LiteralPath $marker -Raw | ConvertFrom-Json
    $actual = [IO.Path]::GetFullPath($PSScriptRoot).TrimEnd('\')
    if ($ConnectorInstall.product -ne 'StoreWitness CCTV Connector' -or [IO.Path]::GetFullPath($ConnectorInstall.installDirectory).TrimEnd('\') -ne $actual) { throw 'Installation location does not match its marker.' }
    $script:ConnectorExe = Join-Path $actual 'StoreWitness-Connector.exe'
    $script:ConnectorOrigin = 'http://127.0.0.1:'+([int]$ConnectorInstall.port)
    $script:ConnectorPidFile = Join-Path $ConnectorInstall.dataDirectory 'connector.pid'
}
function Get-ConnectorProcess {
    if (-not (Test-Path -LiteralPath $ConnectorPidFile)) { return $null }
    $savedId = 0
    if (-not [int]::TryParse((Get-Content -LiteralPath $ConnectorPidFile -Raw).Trim(),[ref]$savedId)) { return $null }
    # Reading our own process does not require WMI/CIM access or administrator rights.
    try { $found = Get-Process -Id $savedId -ErrorAction Stop; $executable = $found.Path } catch { return $null }
    if ($executable -and [IO.Path]::GetFullPath($executable) -eq [IO.Path]::GetFullPath($ConnectorExe)) {
        return [pscustomobject]@{ProcessId=$found.Id;ExecutablePath=$executable}
    }
    return $null
}
