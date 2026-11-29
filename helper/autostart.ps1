param([switch]$Remove)
$lnk = Join-Path ([Environment]::GetFolderPath('Startup')) 'XeneonEdgeHelper.lnk'
$vbs = Join-Path $PSScriptRoot 'run-hidden.vbs'
# stop running helper (only node processes running this folder's server.js)
$server = Join-Path $PSScriptRoot 'server.js'
Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -and $_.CommandLine.Contains($server) } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
if ($Remove) {
  if (Test-Path $lnk) { Remove-Item $lnk }
  Write-Host '[OK] Autostart removed and helper stopped.'
  exit 0
}
$s = (New-Object -ComObject WScript.Shell).CreateShortcut($lnk)
$s.TargetPath = 'wscript.exe'
$s.Arguments = '"' + $vbs + '"'
$s.WorkingDirectory = $PSScriptRoot
$s.Save()
Start-Process wscript.exe -ArgumentList ('"' + $vbs + '"')
Write-Host '[OK] Helper registered to start with Windows and is now running in background.'
