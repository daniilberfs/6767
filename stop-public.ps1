# Временно останавливает сайт, туннель и watchdog.
# После перезагрузки компьютера задача автозапуска снова поднимет сайт;
# чтобы запустить сейчас — используйте start.bat.
$projectDir = Split-Path -Parent $PSScriptRoot
$toolsDir = Join-Path $projectDir '.tools'
$taskName = 'Amazinh MP Site'

$task = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
if ($task) {
  try {
    Stop-ScheduledTask -TaskName $taskName -ErrorAction Stop
  } catch {
    try {
      Start-Process powershell.exe -Verb RunAs -Wait -ArgumentList @(
        '-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command',
        "Stop-ScheduledTask -TaskName '$taskName'"
      )
    } catch {
    }
  }
}

Get-CimInstance Win32_Process -Filter "Name = 'powershell.exe'" -ErrorAction SilentlyContinue |
  Where-Object { $_.CommandLine -and $_.CommandLine -like '*-File*watchdog.ps1*' } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }

foreach ($ownerPid in @(Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique)) {
  $proc = Get-CimInstance Win32_Process -Filter "ProcessId = $ownerPid" -ErrorAction SilentlyContinue
  if ($proc -and $proc.Name -match '^node(\.exe)?$') {
    Stop-Process -Id $ownerPid -Force -ErrorAction SilentlyContinue
  }
}

Get-Process cloudflared -ErrorAction SilentlyContinue |
  Where-Object { $_.Path -and $_.Path.StartsWith($toolsDir, [System.StringComparison]::OrdinalIgnoreCase) } |
  Stop-Process -Force -ErrorAction SilentlyContinue

Write-Host 'Сайт, туннель и watchdog остановлены. Для запуска снова откройте start.bat.'
