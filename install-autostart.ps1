# Устанавливает постоянный автозапуск сайта "Amazinh MP Site" (24/7):
#  - задача Windows запускается при включении ПК от имени SYSTEM (без входа в систему);
#  - watchdog сам поднимает сайт и туннель после сбоя/перезагрузки;
#  - компьютер не уходит в сон/гибернацию при работе от сети.
# Запускать от имени администратора.
$ErrorActionPreference = 'Stop'
$projectDir = Split-Path -Parent $PSScriptRoot
$taskName = 'Amazinh MP Site'
$watchdog = Join-Path $PSScriptRoot 'watchdog.ps1'
$dataDir = Join-Path $projectDir 'data'
$toolsDir = Join-Path $projectDir '.tools'
New-Item -ItemType Directory -Force -Path $dataDir, $toolsDir | Out-Null

# 1. cloudflared (один раз скачивается с официального GitHub Cloudflare).
$exe = Join-Path $toolsDir 'cloudflared.exe'
if (-not (Test-Path -LiteralPath $exe)) {
  Write-Host 'Скачиваем cloudflared...'
  & curl.exe -L --fail --silent --show-error -m 240 -o $exe 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe'
  if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $exe)) {
    Write-Host 'Не удалось скачать cloudflared. Проверьте интернет и повторите запуск.'
    exit 1
  }
}

# 2. Энергосбережение: при питании от сети ПК не должен засыпать и отключать диск.
& powercfg /change standby-timeout-ac 0 | Out-Null
& powercfg /change hibernate-timeout-ac 0 | Out-Null
& powercfg /change disk-timeout-ac 0 | Out-Null
& powercfg /change monitor-timeout-ac 10 | Out-Null
# Запрет сна USB-устройств (Wi-Fi адаптер) и максимальная производительность Wi-Fi на AC.
& powercfg /setacvalueindex SCHEME_CURRENT 2a737441-1930-4402-8d77-b2bebba308a3 48e6b7a6-50f5-4782-a5d4-53bb8f07e226 0 | Out-Null
& powercfg /setacvalueindex SCHEME_CURRENT 19cbb8fa-5279-450e-9fac-8a3d5fedd0c1 12bbebe6-58d6-4636-95bb-3217ef867c1a 0 | Out-Null
& powercfg /setactive SCHEME_CURRENT | Out-Null

# 3. Убираем ранее запущенные вручную процессы, чтобы не было дублей.
foreach ($ownerPid in @(Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique)) {
  $proc = Get-CimInstance Win32_Process -Filter "ProcessId = $ownerPid" -ErrorAction SilentlyContinue
  if ($proc -and $proc.Name -match '^node(\.exe)?$') {
    Stop-Process -Id $ownerPid -Force -ErrorAction SilentlyContinue
  }
}
Get-Process cloudflared -ErrorAction SilentlyContinue |
  Where-Object { $_.Path -and $_.Path.StartsWith($toolsDir, [System.StringComparison]::OrdinalIgnoreCase) } |
  Stop-Process -Force -ErrorAction SilentlyContinue
Get-CimInstance Win32_Process -Filter "Name = 'powershell.exe'" -ErrorAction SilentlyContinue |
  Where-Object { $_.CommandLine -and $_.CommandLine -like '*-File*watchdog.ps1*' -and $_.ProcessId -ne $PID } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
Start-Sleep -Milliseconds 800

# 4. Регистрируем задачу планировщика: при старте системы, от SYSTEM, без ограничения времени.
$action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -NonInteractive -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$watchdog`""
$trigger = New-ScheduledTaskTrigger -AtStartup
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1)
$principal = New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest
Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Settings $settings -Principal $principal `
  -Description 'Сайт военной полиции Amazinh RP и публичный Cloudflare Tunnel (watchdog 24/7)' -Force | Out-Null

Start-ScheduledTask -TaskName $taskName
Write-Host 'Автозапуск установлен и запущен (задача "Amazinh MP Site", при старте Windows).'
