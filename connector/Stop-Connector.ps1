. (Join-Path $PSScriptRoot 'Connector.Common.ps1')
Read-ConnectorInstall
$running = Get-ConnectorProcess
if ($running) {
    try {
        $page = Invoke-WebRequest -Uri ($ConnectorOrigin+'/') -UseBasicParsing -TimeoutSec 2
        $match = [regex]::Match($page.Content,'name="setup-token" content="([A-Za-z0-9_-]+)"')
        if ($match.Success) {
            Invoke-RestMethod -Uri ($ConnectorOrigin+'/api/shutdown') -Method Post -ContentType 'application/json' -Body '{}' -Headers @{'X-Setup-Token'=$match.Groups[1].Value;Origin=$ConnectorOrigin} -TimeoutSec 3 | Out-Null
        }
    } catch { }
    for ($attempt=0; $attempt -lt 24; $attempt++) {
        if (-not (Get-Process -Id $running.ProcessId -ErrorAction SilentlyContinue)) { break }
        Start-Sleep -Milliseconds 250
    }
    if (Get-ConnectorProcess) {
        # Only this exact installation executable and its own scanner children qualify.
        $children = @()
        try { $children = @(Get-CimInstance Win32_Process -Filter ('ParentProcessId = '+$running.ProcessId) -ErrorAction Stop) } catch { }
        foreach ($child in $children) { if ($child.ExecutablePath -eq $ConnectorExe) { Stop-Process -Id $child.ProcessId -ErrorAction SilentlyContinue } }
        Stop-Process -Id $running.ProcessId -ErrorAction SilentlyContinue
    }
}
if (Test-Path -LiteralPath $ConnectorPidFile) { Remove-Item -LiteralPath $ConnectorPidFile -Force }
Write-Host 'StoreWitness connector stopped. No automatic startup is enabled.'
