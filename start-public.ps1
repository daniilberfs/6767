# Запускает сайт для всех. Использует установленную задачу автозапуска "Amazinh MP Site"
# (watchdog + Cloudflare Tunnel). Если задача ещё не установлена — устанавливает её.
$ErrorActionPreference = 'Stop'
$projectDir = Split-Path -Parent $PSScriptRoot
Set-Location $projectDir
$taskName = 'Amazinh MP Site'
$dataDir = Join-Path $projectDir 'data'
$urlFile = Join-Path $dataDir 'public-url.txt'
New-Item -ItemType Directory -Force -Path $dataDir | Out-Null

$node = (Get-Command node -ErrorAction SilentlyContinue).Source
if (-not $node) {
  Write-Host 'Node.js не найден. Установите Node.js 22.13 или новее с https://nodejs.org и повторите запуск.'
  exit 1
}

$self = $MyInvocation.MyCommand.Path
function Invoke-Elevated([string]$scriptPath) {
  Start-Process powershell.exe -Verb RunAs -Wait -ArgumentList @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$scriptPath`"")
}

$task = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
if (-not $task) {
  Write-Host 'Устанавливаем автозапуск сайта (потребуется подтверждение администратора)...'
  Invoke-Elevated (Join-Path $PSScriptRoot 'install-autostart.ps1')
  $task = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
  if (-not $task) {
    Write-Host 'Не удалось установить автозапуск. Запустите start.bat от имени администратора.'
    exit 1
  }
}

$needElevation = $false
try {
  Start-ScheduledTask -TaskName $taskName -ErrorAction Stop
} catch {
  $needElevation = $true
}
if ($needElevation) {
  try {
    Invoke-Elevated $self
    exit $LASTEXITCODE
  } catch {
    Write-Host 'Не удалось запустить задачу автозапуска. Запустите start.bat от имени администратора.'
    exit 1
  }
}

# Ждём, пока сервер начнёт отвечать, а туннель опубликует ссылку.
$serverReady = $false
for ($i = 0; $i -lt 40; $i++) {
  Start-Sleep -Milliseconds 500
  & curl.exe -s --noproxy '*' -m 2 'http://127.0.0.1:3000/api/health' *> $null
  if ($LASTEXITCODE -eq 0) { $serverReady = $true; break }
}
if (-not $serverReady) {
  Write-Host 'Сервер не запустился. Подробности в файлах data\watchdog.log и data\server.err.log.'
  exit 1
}

$url = $null
for ($i = 0; $i -lt 80; $i++) {
  if (Test-Path -LiteralPath $urlFile) {
    $candidate = (Get-Content -LiteralPath $urlFile -Encoding utf8 -ErrorAction SilentlyContinue | Select-Object -First 1)
    if ($candidate -and $candidate.Trim()) { $url = $candidate.Trim(); break }
  }
  Start-Sleep -Milliseconds 500
}

Write-Host ''
if ($url) {
  try { Set-Clipboard -Value $url } catch {}
  Write-Host '  САЙТ ЗАПУЩЕН (работает 24/7 под присмотром watchdog)'
  Write-Host "  Публичная ссылка:  $url"
  Write-Host "  Админ-панель:      $url/admin"
  Write-Host '  На этом компьютере: http://localhost:3000'
  Write-Host '  Ссылка сохранена в data\public-url.txt.'
  Write-Host ''
  Write-Host '  ВАЖНО: адрес trycloudflare.com может измениться после перезапуска туннеля.'
  Write-Host '  Для постоянного домена используйте свой домен + именованный туннель Cloudflare или VPS.'
} else {
  Write-Host '  Сервер запущен, но публичная ссылка ещё не получена.'
  Write-Host '  Подождите немного и проверьте файл data\public-url.txt или data\watchdog.log.'
}
