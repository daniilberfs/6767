# Публикация сайта на бесплатном хостинге alwaysdata (тариф Free, 1 ГБ диска).
#
# Что делает скрипт:
#   1. Собирает архив только с нужными файлами сайта (без локальных данных и .env).
#   2. Загружает его по SSH в ваш аккаунт alwaysdata.
#   3. Создаёт на сервере .env (HTTPS-cookie, доверие прокси, пароль админа)
#      и папку data для базы SQLite и загруженных изображений.
#
# Перед запуском:
#   - зарегистрируйте бесплатный аккаунт: https://www.alwaysdata.com/en/register/
#   - в панели alwaysdata: Remote access > SSH/SFTP создайте SSH-пользователя
#     (или добавьте SSH-ключ). Логин SSH-пользователя обычно совпадает с именем
#     аккаунта; при запросе пароля введите пароль SSH-пользователя.
#   - установите Node.js: Environment > Node.js выберите Node.js 24 (или 22/26).
#
# Использование:
#   powershell -ExecutionPolicy Bypass -File .\scripts\deploy-alwaysdata.ps1 -Account ВАШ_АККАУНТ
#   powershell -ExecutionPolicy Bypass -File .\scripts\deploy-alwaysdata.ps1 -Account ВАШ_АККАУНТ -WithData
#
# -WithData переносит текущую базу и загрузки из локальной папки data
# (остановите локальный сайт через stop.bat перед переносом).
param(
  [Parameter(Mandatory = $true)][string]$Account,
  [string]$SshUser = '',
  [string]$RemoteDir = 'amazinh-mp-site',
  [switch]$WithData
)

$ErrorActionPreference = 'Stop'
$projectDir = Split-Path -Parent $PSScriptRoot
Set-Location $projectDir

if ($Account -notmatch '^[a-z0-9][a-z0-9._-]{1,31}$') {
  throw 'Имя аккаунта alwaysdata указано неверно (латинские буквы, цифры, точки, дефис, подчёркивание).'
}
if (-not $SshUser) { $SshUser = $Account }
if ($SshUser -notmatch '^[a-z0-9][a-z0-9._-]{1,31}$') {
  throw 'Имя SSH-пользователя указано неверно.'
}
if ($RemoteDir -notmatch '^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$') {
  throw 'Имя папки на сервере должно состоять из латинских букв, цифр, точки, дефиса или подчёркивания.'
}

foreach ($tool in @('ssh.exe', 'scp.exe', 'tar.exe')) {
  if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) {
    throw "Не найден $tool. Включите компонент Windows «Клиент OpenSSH» в параметрах системы."
  }
}
$ssh = (Get-Command ssh.exe).Source
$scp = (Get-Command scp.exe).Source
$tar = (Get-Command tar.exe).Source

# Генерируем пароль администратора для нового сайта.
$rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
$bytes = New-Object byte[] 18
$rng.GetBytes($bytes)
$rng.Dispose()
$adminPassword = 'Mp-' + [Convert]::ToBase64String($bytes).Replace('+', 'x').Replace('/', 'y').TrimEnd('=')

$tempRoot = Join-Path ([System.IO.Path]::GetTempPath()) ("amazinh-deploy-" + [Guid]::NewGuid().ToString('N').Substring(0, 10))
$stage = Join-Path $tempRoot 'site'
New-Item -ItemType Directory -Path $stage -Force | Out-Null

try {
  Copy-Item -Path (Join-Path $projectDir 'server') -Destination $stage -Recurse
  Copy-Item -Path (Join-Path $projectDir 'public') -Destination $stage -Recurse
  foreach ($file in @('package.json', 'README.md')) {
    $source = Join-Path $projectDir $file
    if (Test-Path -LiteralPath $source) { Copy-Item -LiteralPath $source -Destination $stage }
  }

  $envFile = Join-Path $stage '.env'
  [System.IO.File]::WriteAllText(
    $envFile,
    "COOKIE_SECURE=1`nTRUST_PROXY=1`nADMIN_LOGIN=admin`nADMIN_PASSWORD=$adminPassword`n",
    (New-Object System.Text.UTF8Encoding($false))
  )

  if ($WithData) {
    $localData = Join-Path $projectDir 'data'
    $dbFile = Join-Path $localData 'amazinh-mp.db'
    if (-not (Test-Path -LiteralPath $dbFile)) {
      Write-Host 'Внимание: локальная база data\amazinh-mp.db не найдена — сайт будет создан с демо-данными.'
    } else {
      $stageData = Join-Path $stage 'data'
      New-Item -ItemType Directory -Path $stageData -Force | Out-Null
      Copy-Item -LiteralPath $dbFile -Destination $stageData
      $creds = Join-Path $localData 'ADMIN_CREDENTIALS.txt'
      if (Test-Path -LiteralPath $creds) { Copy-Item -LiteralPath $creds -Destination $stageData }
      $uploads = Join-Path $localData 'uploads'
      if (Test-Path -LiteralPath $uploads) { Copy-Item -LiteralPath $uploads -Destination $stageData -Recurse }
      Write-Host 'В архив добавлены локальная база данных и загрузки (-WithData).'
    }
  }

  $archive = Join-Path $tempRoot 'site.tar.gz'
  & $tar -czf $archive -C $stage .
  if ($LASTEXITCODE -ne 0) { throw 'Не удалось упаковать файлы сайта.' }

  $sshHost = "ssh-$Account.alwaysdata.net"
  $target = "${SshUser}@${sshHost}"
  $remoteArchive = "amazinh-deploy-" + [Guid]::NewGuid().ToString('N').Substring(0, 8) + '.tar.gz'

  Write-Host ''
  Write-Host "Подключаемся к $target ..."
  Write-Host 'Может потребоваться подтвердить отпечаток сервера (yes) и ввести пароль SSH-пользователя.'
  Write-Host ''

  & $scp $archive "${target}:${remoteArchive}"
  if ($LASTEXITCODE -ne 0) { throw 'Не удалось загрузить архив на alwaysdata. Проверьте имя аккаунта/SSH-пользователя и пароль.' }

  $remoteCommand = "set -e; mkdir -p '$RemoteDir'; tar -xzf '$remoteArchive' -C '$RemoteDir'; rm -f '$remoteArchive'; chmod 600 '$RemoteDir/.env'; mkdir -p '$RemoteDir/data'; chmod 700 '$RemoteDir/data'; /usr/bin/node -v"
  $nodeVersion = & $ssh $target $remoteCommand
  if ($LASTEXITCODE -ne 0) { throw 'Файлы загружены, но команда распаковки на сервере завершилась ошибкой.' }

  Write-Host ''
  Write-Host '============================================================'
  Write-Host ' Файлы сайта загружены на alwaysdata.'
  Write-Host " Версия Node.js на сервере: $($nodeVersion | Select-Object -Last 1)"
  Write-Host '============================================================'
  Write-Host ''
  Write-Host 'Осталось создать сайт в панели alwaysdata (2 минуты):'
  Write-Host "  1. https://admin.alwaysdata.com/ -> Web > Sites > Add a site"
  Write-Host '     Тип: Node.js'
  Write-Host "     Адреса: $Account.alwaysdata.net"
  Write-Host "     Команда запуска: /usr/bin/node /home/$Account/$RemoteDir/server/index.js"
  Write-Host "  2. SSL/TLS: включите Let's Encrypt для $Account.alwaysdata.net"
  Write-Host '  3. Откройте сайт и админ-панель:'
  Write-Host "     https://$Account.alwaysdata.net"
  Write-Host "     https://$Account.alwaysdata.net/admin"
  Write-Host '     Логин:  admin'
  if ($WithData) {
    Write-Host '     Пароль: тот же, что и на локальном сайте (база перенесена).'
  } else {
    Write-Host "     Пароль: $adminPassword"
  }
  Write-Host ''
  Write-Host 'Важно: в разделе Environment > Node.js должна быть выбрана версия 22.13+ (лучше 24).'
} finally {
  Remove-Item -LiteralPath $tempRoot -Recurse -Force -ErrorAction SilentlyContinue
}
