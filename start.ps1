$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $Root

$FrontendDir = Join-Path $Root "frontend"
$FrontendDist = Join-Path $FrontendDir "dist"
if (-not (Test-Path $FrontendDist)) {
    Write-Host "首次啟動偵測到尚未建置前端畫面，正在執行前端建置..." -ForegroundColor Yellow
    Push-Location $FrontendDir
    try {
        if (-not (Test-Path (Join-Path $FrontendDir "node_modules"))) {
            npm install
            if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
        }
        npm run build
        if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    } finally {
        Pop-Location
    }
}

# Find LAN IPv4 for phone access on the same Wi-Fi
$lanIp = (Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
    Where-Object { $_.IPAddress -notmatch '^127\.|^169\.254\.' -and $_.InterfaceAlias -notmatch 'vEthernet|Loopback|WSL' } |
    Select-Object -First 1 -ExpandProperty IPAddress)

Write-Host "==================================================" -ForegroundColor Cyan
Write-Host "  00406A 每日持股與選擇權追蹤儀表板" -ForegroundColor Cyan
Write-Host "  電腦網址: http://localhost:8000" -ForegroundColor Green
if ($lanIp) {
    Write-Host "  手機同Wi-Fi網址: http://$($lanIp):8000" -ForegroundColor Yellow
}
Write-Host "  按 Ctrl+C 可停止伺服器" -ForegroundColor DarkGray
Write-Host "==================================================" -ForegroundColor Cyan

Start-Process "http://localhost:8000"
python -m uvicorn backend.main:app --host 0.0.0.0 --port 8000
