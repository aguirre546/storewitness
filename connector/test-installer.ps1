param([Parameter(Mandatory=$true)][string]$PackageDirectory,[Parameter(Mandatory=$true)][string]$TestDirectory)
$ErrorActionPreference='Stop'
$package=[IO.Path]::GetFullPath($PackageDirectory).TrimEnd('\')
$suite=[IO.Path]::GetFullPath($TestDirectory).TrimEnd('\')
if ((Test-Path -LiteralPath $suite) -and (Get-ChildItem -LiteralPath $suite -Force | Select-Object -First 1)) { throw 'Use an empty dedicated test directory. Existing test artifacts were preserved.' }
New-Item -ItemType Directory -Path $suite -Force | Out-Null
$checks=New-Object System.Collections.Generic.List[object]
function Assert-Check([string]$Name,[bool]$Condition) { if(-not $Condition) {throw ('Failed: '+$Name)}; $checks.Add(@{name=$Name;passed=$true}); Write-Host ('PASS '+$Name) }
function Expect-Rejected([string]$Name,[scriptblock]$Action) { $rejected=$false;try { & $Action } catch {$rejected=$true};Assert-Check $Name $rejected }
$install=Join-Path $package 'Install-Connector.ps1'
$target=Join-Path $suite 'installed'
$data=Join-Path $suite 'encrypted-data'
$unrelated=Join-Path $suite 'unrelated'
New-Item -ItemType Directory -Path $unrelated | Out-Null
'Preserve this unrelated file.' | Set-Content -LiteralPath (Join-Path $unrelated 'keep.txt')
Expect-Rejected 'reject existing unrelated data before any installation mutation' { & $install -InstallDirectory $target -DataDirectory $unrelated -NoShortcut }
Assert-Check 'unrelated file preserved and no ownership marker stamped' ((Test-Path -LiteralPath (Join-Path $unrelated 'keep.txt')) -and -not (Test-Path -LiteralPath (Join-Path $unrelated 'storewitness-data.json')) -and -not (Test-Path -LiteralPath $target))
Expect-Rejected 'reject data equal to software directory' { & $install -InstallDirectory $target -DataDirectory $target -NoShortcut }
Expect-Rejected 'reject data containing software directory' { & $install -InstallDirectory (Join-Path $data 'nested-software') -DataDirectory $data -NoShortcut }
Expect-Rejected 'reject software containing encrypted data' { & $install -InstallDirectory $target -DataDirectory (Join-Path $target 'nested-data') -NoShortcut }
Expect-Rejected 'reject extracted package as data directory' { & $install -InstallDirectory $target -DataDirectory $package -NoShortcut }
Expect-Rejected 'reject user profile as data directory' { & $install -InstallDirectory $target -DataDirectory $env:USERPROFILE -NoShortcut }
Expect-Rejected 'reject drive root after path normalization' { & $install -InstallDirectory $target -DataDirectory ([IO.Path]::GetPathRoot($target)) -NoShortcut }
Expect-Rejected 'reject drive-relative data directory' { & $install -InstallDirectory $target -DataDirectory 'C:' -NoShortcut }
Expect-Rejected 'reject network share as data directory' { & $install -InstallDirectory $target -DataDirectory '\\localhost\StoreWitness-Not-A-Share\data' -NoShortcut }
& $install -InstallDirectory $target -DataDirectory $data -Port 14332 -NoShortcut
Assert-Check 'isolated per-user package installed with ownership records' ((Test-Path -LiteralPath (Join-Path $target 'StoreWitness-Connector.exe')) -and (Test-Path -LiteralPath (Join-Path $data 'storewitness-data.json')))
$pending=Join-Path $data 'setup.tmp'
[IO.File]::WriteAllBytes($pending,[byte[]]@(1,2,3,4))
& $install -InstallDirectory $target -DataDirectory $data -Port 14332 -NoShortcut
Assert-Check 'upgrade accepts bounded interrupted settings file only inside owned data' ((Test-Path -LiteralPath $pending) -and (Test-Path -LiteralPath (Join-Path $target 'installation.json')))
[IO.File]::WriteAllBytes($pending,(New-Object byte[] 65537))
Expect-Rejected 'upgrade rejects oversized pending settings instead of broadening data deletion' { & $install -InstallDirectory $target -DataDirectory $data -Port 14332 -NoShortcut }
[IO.File]::WriteAllBytes($pending,[byte[]]@(1,2,3,4))
& (Join-Path $target 'Start-Connector.ps1') -NoBrowser
try {
    $health=Invoke-RestMethod -Uri 'http://127.0.0.1:14332/health' -TimeoutSec 3
    Assert-Check 'installed runtime serves expected version and does not auto-monitor' ($health.app -eq 'StoreWitness CCTV Connector' -and $health.version -eq '2026.12.07' -and -not $health.monitoring)
    $previousHttp=$env:HTTP_PROXY; $previousHttps=$env:HTTPS_PROXY
    $env:HTTP_PROXY='http://127.0.0.1:9'; $env:HTTPS_PROXY='http://127.0.0.1:9'
    try {
        foreach ($word in @('OPEN','CLOSE','CLOSED','NONE')) {
            $config=@{kind='demo';roi=@(0,0,100,100);demoSign=$word;schedule=@{open='00:00';close='23:59';days=@(0,1,2,3,4,5,6)}} | ConvertTo-Json -Compress -Depth 4
            $reading=($config | & (Join-Path $target 'StoreWitness-Connector.exe') --scan) | ConvertFrom-Json
            $expected=if($word -eq 'OPEN') {'OPEN'} elseif($word -eq 'NONE') {'UNCERTAIN'} else {'CLOSED'}
            Assert-Check ('bundled CPU OCR reads '+$word+' without downloading models') ($LASTEXITCODE -eq 0 -and $reading.status -eq $expected)
        }
    } finally { $env:HTTP_PROXY=$previousHttp; $env:HTTPS_PROXY=$previousHttps }
} finally { & (Join-Path $target 'Stop-Connector.ps1') }
$closed=$false;try {Invoke-RestMethod -Uri 'http://127.0.0.1:14332/health' -TimeoutSec 2 | Out-Null} catch {$closed=$true}
Assert-Check 'Stop shortcut closes this connector local listener' $closed
& (Join-Path $target 'Uninstall-Connector.ps1')
Assert-Check 'default uninstall preserves encrypted data directory' (-not (Test-Path -LiteralPath $target) -and (Test-Path -LiteralPath (Join-Path $data 'storewitness-data.json')))
Assert-Check 'default uninstall preserves interrupted encrypted settings file' (Test-Path -LiteralPath $pending)
& $install -InstallDirectory $target -DataDirectory $data -Port 14332 -NoShortcut
Assert-Check 'reinstallation recognizes preserved owned settings directory' (Test-Path -LiteralPath (Join-Path $target 'installation.json'))
'Do not delete unrelated files.' | Set-Content -LiteralPath (Join-Path $data 'keep.txt')
Expect-Rejected 'uninstall refuses unexpected data contents even with valid marker' { & (Join-Path $target 'Uninstall-Connector.ps1') -RemoveData }
Assert-Check 'refused removal preserves unrelated data and software' ((Test-Path -LiteralPath (Join-Path $data 'keep.txt')) -and (Test-Path -LiteralPath $target))
Remove-Item -LiteralPath (Join-Path $data 'keep.txt') -Force
& (Join-Path $target 'Uninstall-Connector.ps1') -RemoveData
Assert-Check 'explicit RemoveData removes only verified dedicated software and data' (-not (Test-Path -LiteralPath $target) -and -not (Test-Path -LiteralPath $data))
@{checks=$checks;passed=$checks.Count;physicalCameraTested=$false;tenMetreFieldTested=$false;normalProfileInstalled=$false;automaticStartupAdded=$false} | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath (Join-Path $suite 'installer-smoke-results.json') -Encoding UTF8
