# Cài công cụ thành Windows Service (tự chạy khi bật máy, tự chạy lại khi lỗi). Chạy 1 lần.
# Cần NSSM (https://nssm.cc): giải nén, chép nssm.exe (bản win64) vào C:\nssm\ hoặc vào PATH.
# Chạy trong PowerShell "Run as administrator":
#   powershell -ExecutionPolicy Bypass -File deploy\install-service.ps1
param(
  [string]$Service = 'xep-ho-so',
  [string]$Nssm = ''
)
$ErrorActionPreference = 'Stop'
$App = Split-Path -Parent $PSScriptRoot

$admin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $admin) { Write-Host '!! Cần mở PowerShell bằng "Run as administrator".' -ForegroundColor Red; exit 1 }

if (-not $Nssm) {
  $Nssm = (Get-Command nssm.exe -ErrorAction SilentlyContinue).Source
  if (-not $Nssm -and (Test-Path 'C:\nssm\nssm.exe')) { $Nssm = 'C:\nssm\nssm.exe' }
}
if (-not $Nssm -or -not (Test-Path $Nssm)) { Write-Host '!! Không thấy nssm.exe. Chép vào C:\nssm\nssm.exe hoặc thêm -Nssm <đường dẫn>.' -ForegroundColor Red; exit 1 }
$Node = (Get-Command node.exe -ErrorAction SilentlyContinue).Source
if (-not $Node) { Write-Host '!! Chưa cài Node.js (cần 22.13 trở lên).' -ForegroundColor Red; exit 1 }
if (-not (Test-Path (Join-Path $App '.env'))) { Write-Host '!! Chưa có file .env. Chép .env.example thành .env rồi điền trước.' -ForegroundColor Red; exit 1 }

$Logs = Join-Path $App 'data\logs'
New-Item -ItemType Directory -Force $Logs | Out-Null

if (Get-Service $Service -ErrorAction SilentlyContinue) {
  Write-Host "Service $Service đã có: dừng và cài lại cấu hình."
  & $Nssm stop $Service | Out-Null
  & $Nssm remove $Service confirm | Out-Null
}
& $Nssm install $Service $Node 'server\index.js'
& $Nssm set $Service AppDirectory $App
& $Nssm set $Service DisplayName 'Xep ho so visa'
& $Nssm set $Service Start SERVICE_AUTO_START
& $Nssm set $Service AppEnvironmentExtra NODE_ENV=production
& $Nssm set $Service AppStdout (Join-Path $Logs 'server.out.log')
& $Nssm set $Service AppStderr (Join-Path $Logs 'server.err.log')
& $Nssm set $Service AppRotateFiles 1
& $Nssm set $Service AppRotateOnline 1
& $Nssm set $Service AppRotateBytes 10485760
& $Nssm set $Service AppExit Default Restart
& $Nssm set $Service AppRestartDelay 5000
& $Nssm start $Service
Start-Sleep -Seconds 4
Get-Service $Service | Format-Table -AutoSize Name, Status
Write-Host "Log: $Logs"
