param(
    [switch]$Lan,
    [int]$Port = 8000
)

$ErrorActionPreference = "Stop"
$RootDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$VenvPython = Join-Path $RootDir ".venv\Scripts\python.exe"
$BackendDir = Join-Path $RootDir "backend"

if (-not (Test-Path $VenvPython)) {
    Write-Error "No se encontró el entorno virtual en .venv. Ejecuta primero: python -m venv .venv"
    exit 1
}

$BindHost = if ($Lan) { "0.0.0.0" } else { "127.0.0.1" }
Write-Host "Iniciando Repuestos a Tiempo (Ecopetrol S.A.) en http://$BindHost`:$Port ..." -ForegroundColor Green

Push-Location $BackendDir
try {
    & $VenvPython -m uvicorn app.main:app --host $BindHost --port $Port
}
finally {
    Pop-Location
}
