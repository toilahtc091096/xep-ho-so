# Cập nhật công cụ trên VPS Windows: dừng service -> sao lưu CSDL -> git pull -> cài thư viện -> chạy lại.
# Chạy trong PowerShell mở bằng "Run as administrator":
#   powershell -ExecutionPolicy Bypass -File deploy\deploy.ps1
# Đổi tên service / nhánh: thêm -Service ten -Branch nhanh
param(
  [string]$Service = 'xep-ho-so',
  [string]$Branch = 'main'
)
$ErrorActionPreference = 'Stop'
$App = Split-Path -Parent $PSScriptRoot
Set-Location $App

function Step($t) { Write-Host "==> $t" -ForegroundColor Cyan }
function Native { param([string]$Exe, [string[]]$A)
  & $Exe @A
  if ($LASTEXITCODE -ne 0) { throw "$Exe $($A -join ' ') lỗi (mã $LASTEXITCODE)" }
}

$admin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $admin) { Write-Host '!! Cần mở PowerShell bằng "Run as administrator".' -ForegroundColor Red; exit 1 }
if (-not (Get-Service $Service -ErrorAction SilentlyContinue)) { Write-Host "!! Chưa có service $Service. Chạy deploy\install-service.ps1 trước." -ForegroundColor Red; exit 1 }

# thư mục dữ liệu theo DATA_DIR trong .env (mặc định data)
$Data = Join-Path $App 'data'
if (Test-Path .env) {
  $line = Get-Content .env | Where-Object { $_ -match '^\s*DATA_DIR\s*=' } | Select-Object -Last 1
  if ($line) {
    $d = ($line -split '=', 2)[1].Trim()
    if ($d) { $Data = if ([IO.Path]::IsPathRooted($d)) { $d } else { Join-Path $App $d } }
  }
}

$stopped = $false
try {
  Step 'Kiểm tra mã trên máy'
  $dirty = git status --porcelain --untracked-files=no
  if ($dirty) {
    Write-Host '!! Có file bị sửa thẳng trên VPS, deploy không ghi đè:' -ForegroundColor Red
    $dirty | ForEach-Object { Write-Host "   $_" }
    Write-Host '   Bỏ thay đổi bằng: git checkout -- <file>, hoặc sửa ở máy dev rồi đẩy lên.'
    exit 1
  }
  $before = git rev-parse --short HEAD

  Step "Dừng service $Service"
  Stop-Service $Service
  $stopped = $true

  $db = Join-Path $Data 'app.db'
  if (Test-Path $db) {
    Step 'Sao lưu cơ sở dữ liệu'
    $bk = Join-Path $Data 'backup'
    New-Item -ItemType Directory -Force $bk | Out-Null
    $stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
    foreach ($s in '', '-wal', '-shm') {
      if (Test-Path "$db$s") { Copy-Item "$db$s" (Join-Path $bk "app-$stamp.db$s") }
    }
    # giữ 10 bản gần nhất
    Get-ChildItem $bk -Filter 'app-*.db' | Sort-Object LastWriteTime -Descending | Select-Object -Skip 10 | ForEach-Object {
      Remove-Item "$($_.FullName)*" -Force
    }
  }

  Step "Lấy mã mới (nhánh $Branch)"
  Native git @('fetch', 'origin', $Branch)
  Native git @('checkout', '-q', $Branch)
  Native git @('pull', '--ff-only', 'origin', $Branch)
  $after = git rev-parse --short HEAD

  Step 'Cài thư viện'
  Native npm.cmd @('ci', '--omit=dev', '--no-audit', '--no-fund')

  Step "Chạy service $Service"
  Start-Service $Service
  $stopped = $false
  Start-Sleep -Seconds 4
  if ((Get-Service $Service).Status -ne 'Running') { throw 'Service không chạy được' }

  Step "Xong: $before -> $after"
  if ($before -ne $after) { git --no-pager log --oneline "$before..$after" | Select-Object -First 20 }
}
catch {
  Write-Host "!! Deploy lỗi: $($_.Exception.Message)" -ForegroundColor Red
  if ($stopped) {
    Write-Host '!! Chạy lại service với mã hiện có...' -ForegroundColor Yellow
    Start-Service $Service -ErrorAction SilentlyContinue
  }
  $log = Join-Path $Data 'logs\server.err.log'
  if (Test-Path $log) { Write-Host "--- 30 dòng cuối $log"; Get-Content $log -Tail 30 }
  exit 1
}
