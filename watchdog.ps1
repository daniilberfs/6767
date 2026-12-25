# Сторож (watchdog): постоянно поддерживает сайт и публичный туннель Cloudflare
# запущенными. Запускается задачей Windows "Amazinh MP Site" при включении ПК
# от имени SYSTEM и продолжает работать без входа в систему.
$ErrorActionPreference = 'Continue'
$projectDir = Split-Path -Parent $PSScriptRoot
Set-Location $projectDir
$dataDir = Join-Path $projectDir 'data'
$toolsDir = Join-Path $projectDir '.tools'
$taskName = 'Amazinh MP Site'
New-Item -ItemType Directory -Force -Path $dataDir | Out-Null

$node = (Get-Command node -ErrorAction SilentlyContinue).Source
if (-not $node) { $node = 'C:\Program Files\nodejs\node.exe' }
$cloudflared = Join-Path $toolsDir 'cloudflared.exe'
$watchdogLog = Join-Path $dataDir 'watchdog.log'
$urlFile = Join-Path $dataDir 'public-url.txt'

function Write-Log([string]$message) {
  try {
    if ((Test-Path -LiteralPath $watchdogLog) -and ((Get-Item -LiteralPath $watchdogLog).Length -gt 2MB)) {
      $old = "$watchdogLog.1"
      Remove-Item -LiteralPath $old -Force -ErrorAction SilentlyContinue
      Move-Item -LiteralPath $watchdogLog -Destination $old -Force -ErrorAction SilentlyContinue
    }
    $line = '{0:yyyy-MM-dd HH:mm:ss}  {1}' -f (Get-Date), $message
    Add-Content -LiteralPath $watchdogLog -Value $line -Encoding utf8
  } catch {
  }
}

function Test-SiteHealth {
  try {
    $response = Invoke-WebRequest -Uri 'http://127.0.0.1:3000/api/health' -UseBasicParsing -TimeoutSec 4 -ErrorAction Stop
    return ($response.StatusCode -eq 200)
  } catch {
    return $false
  }
}

function Get-PortOwners {
  try {
    return @(Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue |
      Select-Object -ExpandProperty OwningProcess -Unique)
  } catch {
    return @()
  }
}

function Stop-NodeOnPort {
  foreach ($ownerPid in (Get-PortOwners)) {
    $proc = Get-CimInstance Win32_Process -Filter "ProcessId = $ownerPid" -ErrorAction SilentlyContinue
    if ($proc -and $proc.Name -match '^node(\.exe)?$') {
      Stop-Process -Id $ownerPid -Force -ErrorAction SilentlyContinue
      Write-Log "stopped node process $ownerPid"
    }
  }
}

function Start-NodeServer {
  $owners = @(Get-PortOwners)
  if ($owners.Count -gt 0) {
    $foreign = $false
    foreach ($ownerPid in $owners) {
      $proc = Get-CimInstance Win32_Process -Filter "ProcessId = $ownerPid" -ErrorAction SilentlyContinue
      if ($proc -and $proc.Name -notmatch '^node(\.exe)?$') { $foreign = $true }
    }
    if ($foreign) {
      Write-Log "port 3000 is occupied by another program; cannot start node"
      return
    }
    Stop-NodeOnPort
    Start-Sleep -Milliseconds 500
  }
  $serverOut = Join-Path $dataDir 'server.log'
  $serverErr = Join-Path $dataDir 'server.err.log'
  try {
    Start-Process -FilePath $node -ArgumentList '--env-file-if-exists=.env', 'server/index.js' `
      -WorkingDirectory $projectDir -WindowStyle Hidden `
      -RedirectStandardOutput $serverOut -RedirectStandardError $serverErr | Out-Null
    Write-Log 'node server started'
  } catch {
    Write-Log "failed to start node server: $($_.Exception.Message)"
  }
}

function Get-TunnelProcesses {
  return @(Get-Process cloudflared -ErrorAction SilentlyContinue | Where-Object {
      $_.Path -and $_.Path.StartsWith($toolsDir, [System.StringComparison]::OrdinalIgnoreCase)
    })
}

function Start-Tunnel {
  if (-not (Test-Path -LiteralPath $cloudflared)) {
    Write-Log 'cloudflared.exe not found; tunnel is not started'
    return
  }
  $tunnelOut = Join-Path $dataDir 'tunnel.out.log'
  $tunnelErr = Join-Path $dataDir 'tunnel.err.log'
  Remove-Item -LiteralPath $tunnelOut, $tunnelErr -Force -ErrorAction SilentlyContinue
  try {
    Start-Process -FilePath $cloudflared -ArgumentList 'tunnel', '--url', 'http://127.0.0.1:3000', '--no-autoupdate' `
      -WorkingDirectory $projectDir -WindowStyle Hidden `
      -RedirectStandardOutput $tunnelOut -RedirectStandardError $tunnelErr | Out-Null
    Write-Log 'cloudflared tunnel starting'
  } catch {
    Write-Log "failed to start cloudflared: $($_.Exception.Message)"
  }
}

function Update-PublicUrl {
  $url = $null
  foreach ($file in @((Join-Path $dataDir 'tunnel.err.log'), (Join-Path $dataDir 'tunnel.out.log'))) {
    if (Test-Path -LiteralPath $file) {
      $match = Select-String -LiteralPath $file -Pattern 'https://[a-z0-9-]+\.trycloudflare\.com' -AllMatches -ErrorAction SilentlyContinue | Select-Object -First 1
      if ($match) {
        $url = $match.Matches[0].Value
        break
      }
    }
  }
  if (-not $url) { return }
  $current = ''
  if (Test-Path -LiteralPath $urlFile) {
    $current = (Get-Content -LiteralPath $urlFile -Encoding utf8 -ErrorAction SilentlyContinue | Select-Object -First 1)
  }
  if ($current -and $current.Trim() -eq $url) { return }
  [System.IO.File]::WriteAllText($urlFile, $url, (New-Object System.Text.UTF8Encoding($false)))
  Write-Log "public URL: $url"
}

Write-Log "watchdog started (PID $PID)"

$healthFailures = 0
$tunnelStartedAt = $null
while ($true) {
  try {
    # 1. Веб-сервер.
    $owners = @(Get-PortOwners)
    if ($owners.Count -eq 0) {
      Start-NodeServer
      Start-Sleep -Seconds 2
    }
    if (Test-SiteHealth) {
      if ($healthFailures -gt 0) { Write-Log 'site is healthy again' }
      $healthFailures = 0
    } else {
      $healthFailures += 1
      if ($healthFailures -ge 3) {
        Write-Log "health check failed $healthFailures times; restarting node server"
        Stop-NodeOnPort
        Start-Sleep -Milliseconds 500
        Start-NodeServer
        $healthFailures = 0
        Start-Sleep -Seconds 2
      }
    }

    # 2. Публичный туннель Cloudflare.
    $tunnels = @(Get-TunnelProcesses)
    if ($tunnels.Count -eq 0) {
      Start-Tunnel
      $tunnelStartedAt = Get-Date
    } else {
      Update-PublicUrl
      # Если процесс жив, но за 3 минуты так и не поднял соединение — перезапускаем.
      if ($tunnelStartedAt -and ((Get-Date) - $tunnelStartedAt).TotalSeconds -gt 180) {
        $registered = $false
        foreach ($file in @((Join-Path $dataDir 'tunnel.err.log'), (Join-Path $dataDir 'tunnel.out.log'))) {
          if ((Test-Path -LiteralPath $file) -and (Select-String -LiteralPath $file -Pattern 'Registered tunnel connection' -Quiet -ErrorAction SilentlyContinue)) {
            $registered = $true
            break
          }
        }
        if (-not $registered) {
          Write-Log 'tunnel did not connect within 3 minutes; restarting cloudflared'
          $tunnels | Stop-Process -Force -ErrorAction SilentlyContinue
          Start-Sleep -Seconds 1
          Start-Tunnel
          $tunnelStartedAt = Get-Date
        } else {
          $tunnelStartedAt = $null
        }
      }
    }
  } catch {
    Write-Log "watchdog loop error: $($_.Exception.Message)"
  }
  Start-Sleep -Seconds 8
}
