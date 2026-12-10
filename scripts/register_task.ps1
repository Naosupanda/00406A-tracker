$ErrorActionPreference = "Stop"
$TaskName = "00406A_Daily_Sync"
$ProjectDir = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$PythonExe = (Get-Command python).Source
$LogFile = Join-Path $ProjectDir "data\sync.log"
$RunnerScript = Join-Path $ProjectDir "scripts\run_sync.ps1"

$RunnerContent = @"
`$ErrorActionPreference = "Continue"
Set-Location "$ProjectDir"
`$ts = Get-Date -Format "yyyy-MM-dd HH:mm:ss"
Add-Content -Path "$LogFile" -Value "=== Sync started at `$ts ==="
& "$PythonExe" -m backend.sync --days 5 *>> "$LogFile"
Add-Content -Path "$LogFile" -Value "=== Sync finished (exit `$LASTEXITCODE) ==="
"@
Set-Content -Path $RunnerScript -Value $RunnerContent -Encoding UTF8

$Action = New-ScheduledTaskAction -Execute "powershell.exe" -Argument "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$RunnerScript`""
$Trigger = New-ScheduledTaskTrigger -Weekly -DaysOfWeek Monday,Tuesday,Wednesday,Thursday,Friday -At 14:00
$Settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries

Register-ScheduledTask -TaskName $TaskName -Action $Action -Trigger $Trigger -Settings $Settings -Description "Daily 14:00 sync for 00406A CTBC portfolio and TAIFEX TXO/TX data" -Force | Out-Null
Get-ScheduledTask -TaskName $TaskName | Select-Object TaskName, State
