@echo off
setlocal EnableExtensions

title Turing Machine Simulator ^& Predictor Server

REM 1. Detect script directory reliably (supports paths with spaces)
set "PROJECT_ROOT=%~dp0"
if "%PROJECT_ROOT:~-1%"=="\" set "PROJECT_ROOT=%PROJECT_ROOT:~0,-1%"
cd /d "%PROJECT_ROOT%" || (
    echo [ERROR] Failed to switch to project directory: "%PROJECT_ROOT%"
    call :maybe_pause
    exit /b 1
)

set "HOST=127.0.0.1"
if defined TM_HOST set "HOST=%TM_HOST%"
set "PORT=8000"
if defined TM_PORT set "PORT=%TM_PORT%"
set "OPEN_BROWSER=1"
if /i "%TM_NO_BROWSER%"=="1" set "OPEN_BROWSER=0"
set "APP_URL=http://%HOST%:%PORT%"
set "HEALTH_URL=%APP_URL%/api/health"
set "VENV_PYTHON=%PROJECT_ROOT%\.venv\Scripts\python.exe"
set "VENV_ACTIVATE=%PROJECT_ROOT%\.venv\Scripts\activate.bat"

echo ==============================================================
echo   Turing Machine Simulator ^& Bounded Halting Predictor
echo ==============================================================
echo   Project Root : "%PROJECT_ROOT%"
echo   Local URL    : %APP_URL%
echo ==============================================================
echo.

REM 2. Verify virtual environment exists
if not exist "%VENV_PYTHON%" (
    echo [ERROR] Python virtual environment not found at:
    echo         "%VENV_PYTHON%"
    echo         Create it with: py -3.13 -m venv .venv
    echo         Then install dependencies from backend\requirements*.txt.
    echo.
    call :maybe_pause
    exit /b 1
)

REM 3. Activate local virtual environment (scoped to this batch process via setlocal)
if exist "%VENV_ACTIVATE%" (
    call "%VENV_ACTIVATE%"
    if errorlevel 1 (
        echo [ERROR] Failed to activate virtual environment at "%VENV_ACTIVATE%".
        call :maybe_pause
        exit /b 1
    )
)

REM 4. Verify frontend production bundle exists
if not exist "%PROJECT_ROOT%\frontend\dist\index.html" (
    echo [ERROR] Built frontend bundle not found at:
    echo         "%PROJECT_ROOT%\frontend\dist\index.html"
    echo         Build it first from the frontend directory: npm run build
    echo.
    call :maybe_pause
    exit /b 1
)

REM 5. Verify required Python dependencies
echo [1/4] Verifying Python runtime and ML dependencies...
"%VENV_PYTHON%" -c "import fastapi, uvicorn, pydantic, joblib, pandas, sklearn" 1>nul 2>nul
if errorlevel 1 (
    echo [ERROR] One or more required Python packages are missing or broken in .venv.
    echo         Verify installation: pip install -r backend\requirements-dev.txt -r backend\requirements-ml.txt
    echo.
    "%VENV_PYTHON%" -c "import fastapi, uvicorn, pydantic, joblib, pandas, sklearn"
    call :maybe_pause
    exit /b 1
)

REM 6. Check model artifacts (warn if missing, simulation still works)
if not exist "%PROJECT_ROOT%\models\pilot_v2\manifest.json" (
    echo [WARN] ML model bundle not found at "%PROJECT_ROOT%\models\pilot_v2\manifest.json".
    echo        Exact simulation will work, but /api/predict will return HTTP 503.
    echo.
)

REM 7. Check whether port is already occupied (avoid duplicate server instances)
echo [2/4] Checking port %PORT% on %HOST%...
powershell -NoProfile -Command "$c = New-Object System.Net.Sockets.TcpClient; try { $iar = $c.BeginConnect('%HOST%', %PORT%, $null, $null); if ($iar.AsyncWaitHandle.WaitOne(400)) { $c.EndConnect($iar); exit 10 } else { exit 0 } } catch { exit 0 } finally { $c.Dispose() }"
if %ERRORLEVEL% EQU 10 goto :port_occupied
goto :port_free

:port_occupied
powershell -NoProfile -Command "try { $r = Invoke-RestMethod -Uri '%HEALTH_URL%' -TimeoutSec 2; if ($r.status -eq 'ok') { exit 20 } else { exit 21 } } catch { exit 21 }"
if %ERRORLEVEL% EQU 20 (
    echo [INFO] Turing Machine Simulator server is already running at %APP_URL%.
    if "%OPEN_BROWSER%"=="1" (
        echo        Opening browser without launching a duplicate server instance...
        start "" "%APP_URL%"
    )
    endlocal
    exit /b 0
)
echo [ERROR] Port %PORT% on %HOST% is already in use by another process.
echo         Stop the conflicting service or set TM_PORT to another port.
echo.
call :maybe_pause
endlocal
exit /b 1

:port_free
REM 8. Launch background health waiter to open browser only after server is ready
if "%OPEN_BROWSER%"=="1" (
    echo [3/4] Starting readiness probe for browser launch...
    start "" /b powershell -NoProfile -WindowStyle Hidden -Command "for ($i = 0; $i -lt 40; $i++) { Start-Sleep -Milliseconds 500; try { $r = Invoke-RestMethod -Uri '%HEALTH_URL%' -TimeoutSec 1; if ($r.status -eq 'ok') { Start-Process '%APP_URL%'; exit 0 } } catch {} }"
) else (
    echo [3/4] Browser auto-launch disabled via TM_NO_BROWSER=1.
)

REM 9. Start Uvicorn strictly bound to localhost in foreground (Ctrl+C stops cleanly)
echo [4/4] Launching FastAPI/Uvicorn server on %APP_URL% ...
echo       Press Ctrl+C to stop the server gracefully.
echo.

"%VENV_PYTHON%" -m uvicorn backend.app.main:app --host %HOST% --port %PORT%
set "EXIT_CODE=%ERRORLEVEL%"

echo.
if not "%EXIT_CODE%"=="0" (
    echo [ERROR] Server exited with status code %EXIT_CODE%.
    call :maybe_pause
    endlocal
    exit /b %EXIT_CODE%
)

echo [INFO] Server stopped cleanly.
endlocal
exit /b 0

:maybe_pause
if not "%TM_NON_INTERACTIVE%"=="1" pause
exit /b 0
