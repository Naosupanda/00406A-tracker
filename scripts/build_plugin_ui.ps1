$ErrorActionPreference = "Stop"
$ProjectDir = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$FrontendDir = Join-Path $ProjectDir "frontend"
$PluginDist = "C:\Users\jacky\.gemini\config\plugins\etf-00406a-tracker\dist"

$env:PATH = "C:\Users\jacky\AppData\Local\hermes\node;" + $env:PATH
Set-Location $FrontendDir
npm.cmd run build
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
npm.cmd run build:mcp
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

New-Item -ItemType Directory -Force -Path $PluginDist | Out-Null
Copy-Item -Path (Join-Path $FrontendDir "dist-mcp\index.mcp.html") -Destination (Join-Path $PluginDist "app.html") -Force
Write-Host "Copied single-file MCP UI to $PluginDist\app.html" -ForegroundColor Green
