param(
    [switch]$InstallDeps
)

$ErrorActionPreference = "Stop"

if (-not (Test-Path ".venv")) {
    Write-Host "Creating Python virtual environment (.venv)..."
    py -3.12 -m venv .venv
}

$pythonExe = ".\.venv\Scripts\python.exe"
if ($InstallDeps) {
    Write-Host "Installing Phase 1 Python dependencies..."
    & $pythonExe -m pip install --upgrade pip
    & $pythonExe -m pip install -r backend\requirements.txt
}

Write-Host "Starting Suzume FastAPI backend on http://127.0.0.1:8000 ..."
Start-Process -FilePath $pythonExe -ArgumentList "-m uvicorn backend.main:app --host 127.0.0.1 --port 8000" -WindowStyle Minimized

Write-Host "Starting Suzume web interface on http://127.0.0.1:3000 ..."
npm run dev
