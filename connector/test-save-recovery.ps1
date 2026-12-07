param([Parameter(Mandatory=$true)][string]$TestDirectory)
$ErrorActionPreference='Stop'
. (Join-Path $PSScriptRoot 'Connector.Common.ps1')
$suite=[IO.Path]::GetFullPath($TestDirectory).TrimEnd('\')
Assert-ConnectorDirectory $suite
if ((Test-Path -LiteralPath $suite) -and (Get-ChildItem -LiteralPath $suite -Force | Select-Object -First 1)) { throw 'Use an empty dedicated test directory. Existing artifacts were preserved.' }
New-Item -ItemType Directory -Path $suite -Force | Out-Null
$checks=New-Object System.Collections.Generic.List[object]
function Assert-Check([string]$Name,[bool]$Condition) { if(-not $Condition) {throw ('Failed: '+$Name)}; $checks.Add(@{name=$Name;passed=$true}); Write-Host ('PASS '+$Name) }
function Expect-Rejected([string]$Name,[scriptblock]$Action) { $rejected=$false;try { & $Action } catch {$rejected=$true};Assert-Check $Name $rejected }
$data=Join-Path $suite 'owned-data'
New-Item -ItemType Directory -Path $data | Out-Null
$marker=Join-Path $data 'storewitness-data.json'
$pending=Join-Path $data 'setup.tmp'
$record=@{product='StoreWitness CCTV Connector data';dataDirectory=$data;installId=[guid]::NewGuid().ToString()}
[IO.File]::WriteAllBytes($pending,[byte[]]@())
Expect-Rejected 'pending file without marker is rejected' { Assert-ConnectorDataContents $data }
$record | ConvertTo-Json | Set-Content -LiteralPath $marker -Encoding UTF8
Assert-ConnectorDataContents $data
Assert-Check 'empty interrupted write is accepted only under owned marker' (Test-Path -LiteralPath $pending)
[IO.File]::WriteAllBytes($pending,(New-Object byte[] 65536))
Assert-ConnectorDataContents $data
Assert-Check 'bounded encrypted pending file remains untouched' ((Get-Item -LiteralPath $pending).Length -eq 65536)
[IO.File]::WriteAllBytes($pending,(New-Object byte[] 65537))
Expect-Rejected 'oversized pending file is rejected' { Assert-ConnectorDataContents $data }
[IO.File]::WriteAllBytes($pending,[byte[]]@(1))
$record.dataDirectory=Join-Path $suite 'other-data'
$record | ConvertTo-Json | Set-Content -LiteralPath $marker -Encoding UTF8
Expect-Rejected 'pending marker for a different directory is rejected' { Assert-ConnectorDataContents $data }
$record.dataDirectory=$data; $record.installId='invalid'
$record | ConvertTo-Json | Set-Content -LiteralPath $marker -Encoding UTF8
Expect-Rejected 'pending marker with invalid ownership ID is rejected' { Assert-ConnectorDataContents $data }
$record.installId=[guid]::NewGuid().ToString(); $record.product='Other software'
$record | ConvertTo-Json | Set-Content -LiteralPath $marker -Encoding UTF8
Expect-Rejected 'pending marker for another product is rejected' { Assert-ConnectorDataContents $data }
$record.product='StoreWitness CCTV Connector data'
$record | ConvertTo-Json | Set-Content -LiteralPath $marker -Encoding UTF8
'Preserve this unrelated file.' | Set-Content -LiteralPath (Join-Path $data 'keep.txt')
Expect-Rejected 'unrelated file is still rejected alongside allowed pending file' { Assert-ConnectorDataContents $data }
Assert-Check 'all rejected paths preserve data' ((Test-Path -LiteralPath (Join-Path $data 'keep.txt')) -and (Test-Path -LiteralPath $pending))
@{checks=$checks;passed=$checks.Count;normalInstallationChanged=$false} | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath (Join-Path $suite 'save-recovery-results.json') -Encoding UTF8
