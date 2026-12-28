param(
    [switch]$SkipBackend,
    [switch]$SkipFrontend,
    [switch]$SkipElectron
)

$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $PSScriptRoot
Set-Location $RepoRoot

Write-Host "== Suzume Phase 4 Windows 11 Packager ==" -ForegroundColor Cyan

# 1. Build React + Express frontend bundle
if (-not $SkipFrontend) {
    Write-Host "[1/3] Building frontend bundle (npm run build)..." -ForegroundColor Yellow
    npm run build
}

# 2. Bundle Python FastAPI backend with PyInstaller
if (-not $SkipBackend) {
    Write-Host "[2/3] Packaging Python backend with PyInstaller..." -ForegroundColor Yellow
    $VenvPy = Join-Path $RepoRoot ".venv\Scripts\python.exe"
    if (-not (Test-Path $VenvPy)) {
        throw "Python virtual environment not found at $VenvPy. Run .\scripts\start_suzume.ps1 -InstallDeps first."
    }

    & $VenvPy -m pip install --upgrade pyinstaller | Out-Null
    & $VenvPy -m PyInstaller `
        --noconfirm `
        --clean `
        --name "suzume-backend" `
        --onedir `
        --distpath "release\backend" `
        --workpath "build\pyinstaller" `
        --specpath "build\pyinstaller" `
        --collect-all fastapi `
        --collect-all uvicorn `
        --collect-all pydantic `
        --add-data "backend;backend" `
        "backend\main.py"

    Write-Host "Backend bundle written to release\backend\suzume-backend" -ForegroundColor Green
}

# 3. Package Electron floating desktop wrapper (requires electron-builder)
if (-not $SkipElectron) {
    Write-Host "[3/3] Checking Electron packaging tooling..." -ForegroundColor Yellow
    if (-not (Test-Path "node_modules\.bin\electron-builder.cmd")) {
        Write-Host "Install packaging dev dependencies once with:" -ForegroundColor DarkYellow
        Write-Host "  npm install -D electron electron-builder" -ForegroundColor White
        Write-Host "Skipping Electron installer build." -ForegroundColor DarkYellow
    } else {
        npx electron-builder --win --x64 --config.appId=com.suzume.desktop --config.productName=Suzume --config.directories.output=release\desktop
        Write-Host "Electron Windows package written to release\desktop" -ForegroundColor Green
    }
}

Write-Host "Packaging finished. Review security checklist in README.md before distribution." -ForegroundColor Cyan
