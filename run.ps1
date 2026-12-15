$ErrorActionPreference = 'Stop'
$projectRoot = $PSScriptRoot
$hostAddr = if ($env:TM_HOST) { $env:TM_HOST } else { '127.0.0.1' }
$port = if ($env:TM_PORT) { [int]$env:TM_PORT } else { 8000 }
$appUrl = "http://${hostAddr}:${port}"
$healthUrl = "${appUrl}/api/health"

$python = Join-Path $projectRoot '.venv\Scripts\python.exe'
if (-not (Test-Path -LiteralPath $python)) {
    throw "Virtual environment Python not found at '$python'. Create .venv first."
}

Push-Location $projectRoot
try {
    if (-not (Test-Path -LiteralPath 'frontend\dist\index.html')) {
        throw "Built frontend bundle not found at 'frontend\dist\index.html'. Run 'npm run build' in frontend/ first."
    }

    & $python -c "import fastapi, uvicorn, pydantic, joblib, pandas, sklearn"
    if ($LASTEXITCODE -ne 0) {
        throw 'Required Python dependencies are missing from .venv.'
    }

    $tcp = New-Object System.Net.Sockets.TcpClient
    $portBusy = $false
    try {
        $iar = $tcp.BeginConnect($hostAddr, $port, $null, $null)
        if ($iar.AsyncWaitHandle.WaitOne(400)) {
            $tcp.EndConnect($iar)
            $portBusy = $true
        }
    } catch {
        $portBusy = $false
    } finally {
        $tcp.Dispose()
    }

    if ($portBusy) {
        try {
            $res = Invoke-RestMethod -Uri $healthUrl -TimeoutSec 2
            if ($res.status -eq 'ok') {
                Write-Host "Server is already running at $appUrl"
                Start-Process $appUrl
                exit 0
            }
        } catch {}
        throw "Port $port on $hostAddr is already occupied by another process."
    }

    Write-Host "Launching Turing Machine Simulator at $appUrl (Ctrl+C to stop)..."
    & $python -m uvicorn backend.app.main:app --host $hostAddr --port $port
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
} finally {
    Pop-Location
}
