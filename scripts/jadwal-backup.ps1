# Mendaftarkan backup harian di Windows Task Scheduler (jam 20.00; bila komputer mati, dijalankan saat menyala lagi).
# Pasang : powershell -ExecutionPolicy Bypass -File scripts\jadwal-backup.ps1
# Hapus  : Unregister-ScheduledTask -TaskName "Backup Pendataan Warga RT"
$ErrorActionPreference = 'Stop'
$akar = Split-Path -Parent $PSScriptRoot
$node = (Get-Command node).Source
$aksi = New-ScheduledTaskAction -Execute $node -Argument 'scripts\backup.js' -WorkingDirectory $akar
$waktu = New-ScheduledTaskTrigger -Daily -At '20:00'
$opsi = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
Register-ScheduledTask -TaskName 'Backup Pendataan Warga RT' -Action $aksi -Trigger $waktu -Settings $opsi -Force | Select-Object TaskName, State
