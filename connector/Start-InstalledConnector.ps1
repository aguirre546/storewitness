param([switch]$NoBrowser)
. (Join-Path $PSScriptRoot 'Connector.Common.ps1')
Read-ConnectorInstall
$running = Get-ConnectorProcess
if (-not $running) {
    try {
        $response = Invoke-RestMethod -Uri ($ConnectorOrigin+'/health') -TimeoutSec 2
        throw 'The configured local port is already in use. Stop the other connector or reinstall with a different -Port.'
    } catch {
        if ($_.Exception.Message -like '*already in use*') { throw }
    }
    $listener = Get-NetTCPConnection -LocalAddress 127.0.0.1 -LocalPort ([int]$ConnectorInstall.port) -State Listen -ErrorAction SilentlyContinue
    if ($listener) { throw 'The local port is used by another application. Reinstall with a different -Port.' }
    $arguments = '--port '+([int]$ConnectorInstall.port)+' --data-dir "'+$ConnectorInstall.dataDirectory+'"'
    $process = Start-Process -FilePath $ConnectorExe -ArgumentList $arguments -WorkingDirectory $PSScriptRoot -WindowStyle Hidden -PassThru
    [string]$process.Id | Set-Content -LiteralPath $ConnectorPidFile -Encoding ASCII
    $ready = $false
    for ($attempt=0; $attempt -lt 40; $attempt++) {
        Start-Sleep -Milliseconds 250
        if ($process.HasExited) { throw 'The connector stopped before opening. Check Windows security history and package integrity.' }
        try {
            $health = Invoke-RestMethod -Uri ($ConnectorOrigin+'/health') -TimeoutSec 1
            if ($health.app -eq 'StoreWitness CCTV Connector') { $ready=$true; break }
        } catch { }
    }
    if (-not $ready) { throw 'Local dashboard did not become ready. Use Stop-Connector.ps1 and retry.' }
}
if (-not $NoBrowser) { Start-Process $ConnectorOrigin }
Write-Host ('StoreWitness setup: '+$ConnectorOrigin)
Write-Host 'Click Start monitoring in the dashboard only after connecting and testing your camera.'
